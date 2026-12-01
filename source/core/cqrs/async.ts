import type {
    CqrsAsyncReceiptInterface,
    CqrsMessage,
    CqrsResultStoreInterface,
} from "../../types/cqrs.ts";
import type {CqrsBusBase, CqrsExecuteOptions} from "./buses.ts";
import {MemoryCqrsResultStore} from "./events.ts";
import {CQRS_ERROR_CODES} from "./errors.ts";

export const cqrsResults: CqrsResultStoreInterface = new MemoryCqrsResultStore();

/**
 * Execute a command or query asynchronously and return a stable receipt
 * (spec 009 T022/T023). The in-process transport is always available; a Bull
 * transport reports `unavailable` explicitly instead of losing the message.
 */
export async function executeCqrsAsync<T = any>(
    bus: CqrsBusBase,
    message: CqrsMessage,
    options: CqrsExecuteOptions = {},
): Promise<CqrsAsyncReceiptInterface<T>> {
    await bus.configureFromProject();
    const id = options.idempotencyKey ?? message.id;
    const receipt: CqrsAsyncReceiptInterface<T> = {
        id,
        kind: message.kind,
        name: message.name,
        version: message.version,
        status: "queued",
        transport: "inline",
        createdAt: new Date().toISOString(),
    };
    await cqrsResults.set(receipt);

    // Defer so the caller receives the receipt before the handler runs.
    queueMicrotask(async () => {
        receipt.status = "running";
        await cqrsResults.set(receipt);
        try {
            const result = await bus.execute(message, options);
            receipt.status = "completed";
            receipt.result = result as T;
            receipt.completedAt = new Date().toISOString();
        } catch (error: any) {
            receipt.status = "failed";
            receipt.error = {
                code: error?.code ?? CQRS_ERROR_CODES.INTERNAL_SERVER_ERROR,
                message: String(error?.message ?? error),
            };
            receipt.errorCode = receipt.error.code;
            receipt.completedAt = new Date().toISOString();
        }
        await cqrsResults.set(receipt);
    });

    return receipt;
}

export async function getCqrsAsyncResult<T = any>(id: string): Promise<CqrsAsyncReceiptInterface<T> | undefined> {
    return cqrsResults.get(id) as Promise<CqrsAsyncReceiptInterface<T> | undefined>;
}
