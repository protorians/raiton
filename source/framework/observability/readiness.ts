/**
 * Startup is not ready until the server is actually listening. Keeping the
 * initial state at `false` prevents `/health` from reporting ready during
 * boot, bridge loading, scanning, or a failed listen.
 */
let ready = false;
let reason: string | undefined = "starting";

export class Readiness {
    static markReady(): void {
        ready = true;
        reason = undefined;
    }

    static markNotReady(nextReason = "shutting down"): void {
        ready = false;
        reason = nextReason;
    }

    static get isReady(): boolean {
        return ready;
    }

    static snapshot(): { ready: boolean; reason?: string } {
        return { ready, reason };
    }
}
