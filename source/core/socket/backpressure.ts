/**
 * Bounded per-socket WebSocket message queue (spec 012 FR-018..FR-020).
 *
 * Messages are processed strictly sequentially per socket. When the pending
 * queue exceeds the configured high-water mark, `pause()` is called on the
 * socket so no additional message is read until the queue drains below the
 * threshold, at which point `resume()` is called. State is removed on close
 * and on error so a disconnected socket never leaks its queue.
 */

export interface SocketBackpressurePolicy {
    enabled?: boolean;
    /** Maximum pending messages before `pause()`. */
    highWaterMark?: number;
    /** Optional byte budget before `pause()`. */
    maxBytes?: number;
}

export interface SocketLike {
    pause?(): void;
    resume?(): void;
    close?(code?: number, reason?: string): void;
    send?(data: any): any;
}

interface QueueItem {
    payload: any;
    size: number;
    handler: (payload: any, ws: SocketLike) => Promise<any> | any;
    resolve: () => void;
    reject: (error: any) => void;
}

interface QueueState {
    enabled: boolean;
    highWaterMark: number;
    maxBytes: number;
    queue: QueueItem[];
    pendingBytes: number;
    processing: boolean;
    paused: boolean;
    closed: boolean;
    drainWaiters: Array<() => void>;
}

export interface SocketQueueError {
    error: unknown;
    ws: SocketLike;
}

export class SocketBackpressureManager {
    private readonly states = new WeakMap<object, QueueState>();
    private readonly errors = new WeakMap<object, Array<SocketQueueError>>();
    private readonly errorHandlers = new Set<(error: unknown, ws: any) => void>();
    private processed = 0;
    private pausedCount = 0;
    private resumedCount = 0;
    private dropped = 0;

    constructor(private readonly defaultPolicy: SocketBackpressurePolicy = {}) {}

    get metrics(): {
        processed: number;
        paused: number;
        resumed: number;
        dropped: number;
        size: number;
    } {
        return {
            processed: this.processed,
            paused: this.pausedCount,
            resumed: this.resumedCount,
            dropped: this.dropped,
            size: this.size(),
        };
    }

    onError(handler: (error: unknown, ws: any) => void): () => void {
        this.errorHandlers.add(handler);
        return () => this.errorHandlers.delete(handler);
    }

    private normalize(policy?: SocketBackpressurePolicy): {
        enabled: boolean;
        highWaterMark: number;
        maxBytes: number;
    } {
        const merged = { ...this.defaultPolicy, ...(policy ?? {}) };
        return {
            enabled: merged.enabled !== false,
            highWaterMark: Math.max(1, Math.trunc(merged.highWaterMark ?? 64)),
            maxBytes: Math.max(0, Math.trunc(merged.maxBytes ?? 0)),
        };
    }

    /** Number of sockets currently tracked (waiting or active). */
    size(): number {
        // WeakMap is not iterable; callers that need exact size can track via
        // active counter. We expose a best-effort value for diagnostics.
        return (this as any)._active ?? 0;
    }

    private state(ws: SocketLike, policy?: SocketBackpressurePolicy): QueueState {
        let state = this.states.get(ws as object);
        if (!state) {
            const normalized = this.normalize(policy);
            state = {
                enabled: normalized.enabled,
                highWaterMark: normalized.highWaterMark,
                maxBytes: normalized.maxBytes,
                queue: [],
                pendingBytes: 0,
                processing: false,
                paused: false,
                closed: false,
                drainWaiters: [],
            };
            this.states.set(ws as object, state);
            (this as any)._active = ((this as any)._active ?? 0) + 1;
        }
        return state;
    }

    private sizeOf(payload: any): number {
        if (typeof payload === "string") return payload.length;
        if (payload instanceof ArrayBuffer) return payload.byteLength;
        if (ArrayBuffer.isView(payload)) return payload.byteLength;
        if (typeof payload === "object" && payload !== null) {
            try {
                return JSON.stringify(payload).length;
            } catch {
                return 0;
            }
        }
        return 0;
    }

    /**
     * Enqueue a message for sequential processing. The returned promise settles
     * when the handler finishes. Rejections are reported through the socket
     * error handler and never become unhandled.
     */
    enqueue(
        ws: SocketLike,
        payload: any,
        handler: (payload: any, ws: SocketLike) => Promise<any> | any,
        policy?: SocketBackpressurePolicy,
    ): Promise<void> {
        const state = this.state(ws, policy);
        if (state.closed) {
            return Promise.resolve();
        }

        const size = this.sizeOf(payload);
        return new Promise<void>((resolve, reject) => {
            state.queue.push({ payload, size, handler, resolve, reject });
            state.pendingBytes += size;

            if (
                state.enabled &&
                (state.queue.length >= state.highWaterMark ||
                    (state.maxBytes > 0 && state.pendingBytes >= state.maxBytes))
            ) {
                this.pause(ws, state);
            }

            void this.drain(ws, state);
        });
    }

    private pause(ws: SocketLike, state: QueueState): void {
        if (state.paused || state.closed) return;
        state.paused = true;
        this.pausedCount += 1;
        try {
            ws.pause?.();
        } catch {
            // A socket that cannot pause still benefits from the queue.
        }
    }

    private resume(ws: SocketLike, state: QueueState): void {
        if (!state.paused || state.closed) return;
        state.paused = false;
        this.resumedCount += 1;
        try {
            ws.resume?.();
        } catch {
            // Ignore sockets that are already closing.
        }
    }

    private async drain(ws: SocketLike, state: QueueState): Promise<void> {
        if (state.processing) return;
        state.processing = true;

        while (state.queue.length && !state.closed) {
            const item = state.queue.shift()!;
            state.pendingBytes = Math.max(0, state.pendingBytes - item.size);

            if (
                state.paused &&
                state.queue.length < Math.floor(state.highWaterMark / 2) &&
                (state.maxBytes <= 0 || state.pendingBytes < Math.floor(state.maxBytes / 2))
            ) {
                this.resume(ws, state);
            }

            try {
                await item.handler(item.payload, ws);
                this.processed += 1;
                item.resolve();
            } catch (error) {
                this.reportError(error, ws);
                item.reject(error);
                // Keep draining: one failing message must not lose the next.
            }
        }

        if (state.paused && !state.closed) this.resume(ws, state);
        state.processing = false;
        if (!state.queue.length) {
            const waiters = state.drainWaiters.splice(0);
            for (const waiter of waiters) waiter();
        }
    }

    /** Wait until all queued messages for a socket have been processed. */
    drained(ws: SocketLike): Promise<void> {
        const state = this.states.get(ws as object);
        if (!state || (!state.queue.length && !state.processing)) return Promise.resolve();
        return new Promise((resolve) => state.drainWaiters.push(resolve));
    }

    reportError(error: unknown, ws: SocketLike): void {
        if (!this.errors.has(ws as object)) this.errors.set(ws as object, []);
        this.errors.get(ws as object)!.push({ error, ws });
        for (const handler of this.errorHandlers) {
            try {
                handler(error, ws);
            } catch {
                // Error observers must never break the socket loop.
            }
        }
    }

    errorsFor(ws: SocketLike): SocketQueueError[] {
        return [...(this.errors.get(ws as object) ?? [])];
    }

    /** Close/error cleanup. Pending items are rejected so callers can settle. */
    cleanup(ws: SocketLike, error?: unknown): void {
        const state = this.states.get(ws as object);
        if (!state || state.closed) {
            if (state) this.states.delete(ws as object);
            return;
        }
        state.closed = true;
        const reason = error ?? new Error("WebSocket closed before the message was processed");
        if (error !== undefined) this.reportError(error, ws);
        const pending = state.queue.splice(0);
        state.pendingBytes = 0;
        for (const item of pending) {
            this.dropped += 1;
            item.reject(reason);
        }
        for (const waiter of state.drainWaiters.splice(0)) waiter();
        state.processing = false;
        this.states.delete(ws as object);
        (this as any)._active = Math.max(0, ((this as any)._active ?? 1) - 1);
    }

    isPaused(ws: SocketLike): boolean {
        return this.states.get(ws as object)?.paused === true;
    }

    pending(ws: SocketLike): number {
        return this.states.get(ws as object)?.queue.length ?? 0;
    }

    reset(): void {
        this.processed = 0;
        this.pausedCount = 0;
        this.resumedCount = 0;
        this.dropped = 0;
        (this as any)._active = 0;
    }
}

export const socketBackpressure = new SocketBackpressureManager();

export function resolveBackpressurePolicy(value: any): SocketBackpressurePolicy {
    if (value === false) return { enabled: false };
    if (value === true || value === undefined) return { enabled: true, highWaterMark: 64 };
    if (typeof value === "object" && value !== null) return value;
    return { enabled: true, highWaterMark: 64 };
}
