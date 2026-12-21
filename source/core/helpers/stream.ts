import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type StreamTarget = string | URL | fs.PathLike;

function toPath(target: StreamTarget): string {
    if (target instanceof URL) return fileURLToPath(target);
    return String(target);
}

/**
 * Stream a Response or ReadableStream directly to disk.
 *
 * Bun >= 1.5 exposes `Bun.write(path, Response | ReadableStream)` which writes
 * without buffering the whole payload in memory. Node.js and Deno fall back to
 * a web-stream -> Node Readable pipeline. The destination directory is created
 * when missing so callers do not need to pre-flight it.
 */
export async function writeStream(
    target: StreamTarget,
    source: Response | ReadableStream | Blob | ArrayBuffer | Uint8Array | string,
): Promise<void> {
    const filename = toPath(target);
    await fs.promises.mkdir(path.dirname(filename), { recursive: true });

    const Bun = (globalThis as any).Bun;
    if (
        typeof Bun?.write === "function" &&
        (source instanceof Response || (typeof ReadableStream !== "undefined" && source instanceof ReadableStream))
    ) {
        await Bun.write(filename, source);
        return;
    }

    if (typeof source === "string" || source instanceof Uint8Array || source instanceof ArrayBuffer) {
        await fs.promises.writeFile(filename, source as any);
        return;
    }

    if (source instanceof Blob) {
        await writeStream(filename, source.stream());
        return;
    }

    const body = source instanceof Response ? source.body : source;
    if (!body) {
        await fs.promises.writeFile(filename, new Uint8Array(0));
        return;
    }

    const stream = Readable.fromWeb(body as any);
    await pipeline(stream, fs.createWriteStream(filename));
}

/** Alias mirroring Bun.write naming for Response/stream file writes. */
export async function writeFileFromResponse(pathOrUrl: StreamTarget, response: Response): Promise<void> {
    return writeStream(pathOrUrl, response);
}

export async function writeFileFromStream(pathOrUrl: StreamTarget, stream: ReadableStream): Promise<void> {
    return writeStream(pathOrUrl, stream);
}

export function supportsStreamingWrite(): boolean {
    const Bun = (globalThis as any).Bun;
    return typeof Bun?.write === "function";
}
