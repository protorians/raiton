/**
 * Portable archive utility (spec 012 FR-070).
 *
 * Builds and extracts tar/tar.gz archives with `Bun.Archive` when available,
 * plus a small dependency-free ZIP reader/writer used by `raiton build --archive zip`.
 * Bun-only APIs are resolved lazily from `globalThis.Bun`, never imported at
 * module load, so Node.js and Deno can import this module safely.
 */
import fs from "node:fs";
import path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";

export type ArchiveFormat = "tar" | "tar.gz" | "zip";
export type ArchiveEntryValue = string | Uint8Array | ArrayBuffer | Blob;

export interface ArchiveEntry {
    /** Path inside the archive, relative and forward-slash separated. */
    path: string;
    /** File content. */
    data: ArchiveEntryValue;
    /** Modification time (defaults to now). */
    mtime?: Date;
}

export interface CreateArchiveOptions {
    /** Output format. Defaults to `tar.gz`. */
    format?: ArchiveFormat;
    /** Compression level for gzip/zip (1-12 or 1-9). */
    level?: number;
    /** Optional password (Bun.Archive does not support encrypted tar). */
    password?: string;
    /** Preserve executable bits in the archive. @default true */
    preserveMode?: boolean;
}

export interface ExtractArchiveOptions {
    /** Format override; inferred from the path in auto mode. */
    format?: ArchiveFormat;
    /** Glob filter passed to Bun.Archive for tar archives. */
    glob?: string | readonly string[];
    /** Optional password (not supported by Bun.Archive; throws explicitly). */
    password?: string;
}

export class ArchiveError extends Error {
    public readonly code: string;
    public readonly cause?: unknown;

    constructor(code: string, message: string, cause?: unknown) {
        super(message);
        this.name = "ArchiveError";
        this.code = code;
        if (cause !== undefined) this.cause = cause;
    }
}

function bunArchive(): any {
    const Bun = (globalThis as any).Bun;
    return Bun?.Archive;
}

/** True when the Bun archive API is available (Bun >= 1.5). */
export function isArchiveAvailable(): boolean {
    return typeof bunArchive() === "function";
}

function requireBunArchive(): any {
    const Archive = bunArchive();
    if (typeof Archive !== "function") {
        throw new ArchiveError(
            "ARCHIVE_UNSUPPORTED_RUNTIME",
            "Archive creation/extraction requires Bun.Archive (Bun >= 1.5). Run the build with Bun or use the Node.js build output.",
        );
    }
    return Archive;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function normalizeEntryPath(input: string): string {
    let value = String(input ?? "").replace(/\\/g, "/");
    while (value.startsWith("./")) value = value.slice(2);
    value = value.replace(/^\/+/, "");
    const parts: string[] = [];
    for (const part of value.split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") {
            throw new ArchiveError(
                "ARCHIVE_PATH_TRAVERSAL",
                `Archive entry escapes the destination directory: ${input}`,
            );
        }
        parts.push(part);
    }
    if (!parts.length) {
        throw new ArchiveError("ARCHIVE_INVALID_ENTRY", `Archive entry has an empty path: ${input}`);
    }
    return parts.join("/");
}

async function entryBytes(value: ArchiveEntryValue): Promise<Uint8Array> {
    if (typeof value === "string") return textEncoder.encode(value);
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value && typeof (value as any).arrayBuffer === "function") {
        return new Uint8Array(await (value as Blob).arrayBuffer());
    }
    throw new ArchiveError("ARCHIVE_INVALID_ENTRY", "Archive entry value must be a string, Uint8Array or Blob");
}

function normalizeEntries(
    input: Record<string, ArchiveEntryValue> | ArchiveEntry[],
): Array<{ path: string; data: ArchiveEntryValue; mtime?: Date }> {
    const entries: Array<{ path: string; data: ArchiveEntryValue; mtime?: Date }> = Array.isArray(input)
        ? input
        : Object.entries(input).map(([entryPath, data]) => ({ path: entryPath, data }));
    const seen = new Set<string>();
    const output: Array<{ path: string; data: ArchiveEntryValue; mtime?: Date }> = [];
    for (const entry of entries) {
        const normalized = normalizeEntryPath(entry.path);
        const key = normalized.toLowerCase();
        if (seen.has(key)) {
            throw new ArchiveError("ARCHIVE_DUPLICATE_ENTRY", `Duplicate archive entry: ${normalized}`);
        }
        seen.add(key);
        output.push({ path: normalized, data: entry.data, mtime: entry.mtime });
    }
    return output.sort((left, right) => left.path.localeCompare(right.path));
}

function inferFormat(filename: string, fallback?: ArchiveFormat): ArchiveFormat {
    if (fallback) return fallback;
    const lower = filename.toLowerCase();
    if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) return "tar.gz";
    if (lower.endsWith(".tar")) return "tar";
    if (lower.endsWith(".zip")) return "zip";
    return "tar.gz";
}

function dosDateTime(date: Date): { time: number; date: number } {
    const year = Math.max(1980, date.getFullYear());
    const time =
        ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | Math.floor(date.getSeconds() / 2);
    const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return { time, date: day };
}

function fromDosDateTime(time: number, date: number): Date {
    const year = ((date >> 9) & 0x7f) + 1980;
    const month = ((date >> 5) & 0x0f) - 1;
    const day = date & 0x1f;
    const hours = (time >> 11) & 0x1f;
    const minutes = (time >> 5) & 0x3f;
    const seconds = (time & 0x1f) * 2;
    return new Date(year, Math.max(0, month), Math.max(1, day), hours, minutes, seconds);
}

function crc32(bytes: Uint8Array): number {
    const table = crc32Table;
    let crc = 0xffffffff;
    for (let index = 0; index < bytes.length; index++) {
        crc = table[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

const crc32Table = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c >>> 0;
    }
    return table;
})();

async function createZip(
    entries: Array<{ path: string; data: Uint8Array; mtime?: Date }>,
    level = 6,
): Promise<Uint8Array> {
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;
    const timestamp = new Date();
    const safeLevel = Math.min(9, Math.max(0, Math.trunc(level)));
    const flags = 0x0800; // UTF-8 filenames

    for (const entry of entries) {
        const name = textEncoder.encode(entry.path);
        const raw = entry.data;
        const checksum = crc32(raw);
        let method = 0;
        let payload = raw;
        if (safeLevel > 0 && raw.length > 0) {
            try {
                payload = new Uint8Array(deflateRawSync(raw, { level: safeLevel as any }));
                method = 8;
            } catch {
                method = 0;
                payload = raw;
            }
        }
        const { time, date } = dosDateTime(entry.mtime ?? timestamp);

        const local = new Uint8Array(30 + name.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, flags, true);
        lv.setUint16(8, method, true);
        lv.setUint16(10, time, true);
        lv.setUint16(12, date, true);
        lv.setUint32(14, checksum, true);
        lv.setUint32(18, payload.length, true);
        lv.setUint32(22, raw.length, true);
        lv.setUint16(26, name.length, true);
        lv.setUint16(28, 0, true);
        local.set(name, 30);
        localParts.push(local, payload);

        const central = new Uint8Array(46 + name.length);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, flags, true);
        cv.setUint16(10, method, true);
        cv.setUint16(12, time, true);
        cv.setUint16(14, date, true);
        cv.setUint32(16, checksum, true);
        cv.setUint32(20, payload.length, true);
        cv.setUint32(24, raw.length, true);
        cv.setUint16(28, name.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        central.set(name, 46);
        centralParts.push(central);

        offset += local.length + payload.length;
    }

    const centralOffset = offset;
    const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const all = [...localParts, ...centralParts, eocd];
    const total = all.reduce((sum, part) => sum + part.length, 0);
    const output = new Uint8Array(total);
    let cursor = 0;
    for (const part of all) {
        output.set(part, cursor);
        cursor += part.length;
    }
    return output;
}

function readZip(bytes: Uint8Array): Array<{ path: string; data: Uint8Array; mtime?: Date }> {
    if (!bytes || bytes.length < 22) {
        throw new ArchiveError("ARCHIVE_INVALID", "Archive is not a valid ZIP file");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 22 - 0xffff); index--) {
        if (view.getUint32(index, true) === 0x06054b50) {
            eocd = index;
            break;
        }
    }
    if (eocd < 0) throw new ArchiveError("ARCHIVE_INVALID", "ZIP end-of-central-directory record not found");
    const entryCount = view.getUint16(eocd + 10, true);
    const centralOffset = view.getUint32(eocd + 16, true);
    let cursor = centralOffset;
    const output: Array<{ path: string; data: Uint8Array; mtime?: Date }> = [];

    for (let index = 0; index < entryCount; index++) {
        if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
            throw new ArchiveError("ARCHIVE_INVALID", "Invalid ZIP central directory entry");
        }
        const flags = view.getUint16(cursor + 8, true);
        if (flags & 0x1) {
            throw new ArchiveError(
                "ARCHIVE_PASSWORD_UNSUPPORTED",
                "Encrypted ZIP entries are not supported. Provide an unencrypted archive or extract it externally.",
            );
        }
        const method = view.getUint16(cursor + 10, true);
        const time = view.getUint16(cursor + 12, true);
        const date = view.getUint16(cursor + 14, true);
        const expectedCrc = view.getUint32(cursor + 16, true);
        const compressedSize = view.getUint32(cursor + 20, true);
        const uncompressedSize = view.getUint32(cursor + 24, true);
        const nameLength = view.getUint16(cursor + 28, true);
        const extraLength = view.getUint16(cursor + 30, true);
        const commentLength = view.getUint16(cursor + 32, true);
        const localOffset = view.getUint32(cursor + 42, true);
        const name = textDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
        cursor += 46 + nameLength + extraLength + commentLength;

        if (name.endsWith("/")) continue;
        if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
            throw new ArchiveError("ARCHIVE_INVALID", `Invalid ZIP local header for ${name}`);
        }
        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const payload = bytes.subarray(dataStart, dataStart + compressedSize);
        let data: Uint8Array;
        if (method === 0) data = payload;
        else if (method === 8) {
            try {
                data = new Uint8Array(inflateRawSync(payload));
            } catch (error) {
                throw new ArchiveError("ARCHIVE_INVALID", `Failed to inflate ${name}`, error);
            }
        } else {
            throw new ArchiveError(
                "ARCHIVE_FORMAT_UNSUPPORTED",
                `Unsupported ZIP compression method ${method} for ${name}`,
            );
        }
        if (data.length !== uncompressedSize || crc32(data) !== expectedCrc) {
            throw new ArchiveError("ARCHIVE_CORRUPT", `CRC or size mismatch for ${name}`);
        }
        output.push({
            path: normalizeEntryPath(name),
            data,
            mtime: fromDosDateTime(time, date),
        });
    }
    return output.sort((left, right) => left.path.localeCompare(right.path));
}

function isZip(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/** Create archive bytes from entries. */
export async function createArchive(
    input: Record<string, ArchiveEntryValue> | ArchiveEntry[],
    options: CreateArchiveOptions = {},
): Promise<Uint8Array> {
    const format = options.format ?? "tar.gz";
    if (options.password !== undefined) {
        throw new ArchiveError(
            "ARCHIVE_PASSWORD_UNSUPPORTED",
            "Password-protected archives are not supported by Bun.Archive. Encrypt the archive with an explicit crypto layer.",
        );
    }
    const entries = normalizeEntries(input);
    if (format === "zip") {
        const resolved = await Promise.all(
            entries.map(async (entry) => ({
                path: entry.path,
                data: await entryBytes(entry.data),
                mtime: entry.mtime,
            })),
        );
        return createZip(resolved, options.level ?? 6);
    }

    const Archive = requireBunArchive();
    const object: Record<string, string | Uint8Array | Blob> = {};
    for (const entry of entries) {
        object[entry.path] = entry.data instanceof ArrayBuffer ? new Uint8Array(entry.data) : entry.data;
    }
    const archiveOptions: Record<string, any> = {};
    if (format === "tar.gz") archiveOptions.compress = "gzip";
    if (options.level !== undefined && format === "tar.gz") archiveOptions.level = options.level;
    try {
        const archive = new Archive(object, archiveOptions);
        const bytes = await archive.bytes();
        return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    } catch (error: any) {
        if (error instanceof ArchiveError) throw error;
        throw new ArchiveError(
            "ARCHIVE_CREATE_FAILED",
            `Failed to create ${format} archive: ${error?.message ?? error}`,
            error,
        );
    }
}

/** Write an archive directly to disk. */
export async function writeArchive(
    destination: string,
    input: Record<string, ArchiveEntryValue> | ArchiveEntry[],
    options: CreateArchiveOptions = {},
): Promise<{ path: string; format: ArchiveFormat; bytes: number }> {
    const format = options.format ?? inferFormat(destination);
    const bytes = await createArchive(input, { ...options, format });
    fs.mkdirSync(path.dirname(path.resolve(destination)), { recursive: true });
    fs.writeFileSync(destination, bytes);
    return { path: destination, format, bytes: bytes.length };
}

async function readTarEntries(
    data: Uint8Array,
    glob?: string | readonly string[],
): Promise<Array<{ path: string; data: Uint8Array; mtime?: Date }>> {
    const Archive = requireBunArchive();
    try {
        const archive = new Archive(new Blob([data as any]));
        const files = await archive.files(glob as any);
        const output: Array<{ path: string; data: Uint8Array; mtime?: Date }> = [];
        for (const [entryPath, file] of files as Map<string, File>) {
            output.push({
                path: normalizeEntryPath(entryPath),
                data: new Uint8Array(await file.arrayBuffer()),
                mtime: typeof file.lastModified === "number" ? new Date(file.lastModified) : undefined,
            });
        }
        return output.sort((left, right) => left.path.localeCompare(right.path));
    } catch (error: any) {
        if (error instanceof ArchiveError) throw error;
        throw new ArchiveError("ARCHIVE_INVALID", `Failed to read archive: ${error?.message ?? error}`, error);
    }
}

/** Read every regular file of an archive into memory. */
export async function readArchive(
    source: string | Uint8Array | ArrayBuffer,
    options: ExtractArchiveOptions = {},
): Promise<Array<{ path: string; data: Uint8Array; mtime?: Date }>> {
    const bytes =
        typeof source === "string"
            ? new Uint8Array(fs.readFileSync(source))
            : source instanceof Uint8Array
              ? source
              : new Uint8Array(source);
    const format =
        options.format ?? (typeof source === "string" ? inferFormat(source) : isZip(bytes) ? "zip" : "tar.gz");
    if (options.password !== undefined) {
        throw new ArchiveError(
            "ARCHIVE_PASSWORD_UNSUPPORTED",
            "Password-protected archives are not supported by Bun.Archive.",
        );
    }
    if (format === "zip" || (format !== "tar" && format !== "tar.gz" && isZip(bytes))) {
        if (format !== "zip")
            throw new ArchiveError("ARCHIVE_FORMAT_UNSUPPORTED", `Unsupported archive format: ${format}`);
        const entries = readZip(bytes);
        if (!options.glob) return entries;
        // Reuse the same filtering semantics as the runtime glob helper.
        return filterEntriesByGlob(entries, options.glob);
    }
    return readTarEntries(bytes, options.glob);
}

function filterEntriesByGlob<T extends { path: string }>(entries: T[], glob: string | readonly string[]): T[] {
    const patterns = (Array.isArray(glob) ? glob : [glob]).filter(Boolean);
    const positives = patterns.filter((pattern) => !String(pattern).startsWith("!"));
    const negatives = patterns
        .filter((pattern) => String(pattern).startsWith("!"))
        .map((pattern) => String(pattern).slice(1));
    const match = (pattern: string, value: string): boolean => {
        if (pattern === "**" || pattern === "*") return true;
        const escaped = pattern
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*\*/g, "§§")
            .replace(/\*/g, "[^/]*")
            .replace(/§§/g, ".*")
            .replace(/\?/g, "[^/]");
        return new RegExp(`^${escaped}$`).test(value);
    };
    return entries.filter(
        (entry) =>
            (!positives.length || positives.some((pattern) => match(String(pattern), entry.path))) &&
            !negatives.some((pattern) => match(pattern, entry.path)),
    );
}

/** Extract archive contents to a directory, rejecting path traversal. */
export async function extractArchive(
    source: string | Uint8Array | ArrayBuffer,
    destination: string,
    options: ExtractArchiveOptions = {},
): Promise<{ directory: string; entries: number; files: string[] }> {
    const bytes =
        typeof source === "string"
            ? new Uint8Array(fs.readFileSync(source))
            : source instanceof Uint8Array
              ? source
              : new Uint8Array(source);
    const format =
        options.format ?? (typeof source === "string" ? inferFormat(source) : isZip(bytes) ? "zip" : "tar.gz");
    const root = path.resolve(destination);
    fs.mkdirSync(root, { recursive: true });

    if (format === "zip") {
        const entries = filterEntriesByGlob(readZip(bytes), options.glob ?? []);
        const files: string[] = [];
        for (const entry of entries) {
            const target = path.resolve(root, entry.path);
            if (target !== root && !target.startsWith(root + path.sep)) {
                throw new ArchiveError("ARCHIVE_PATH_TRAVERSAL", `Archive entry escapes destination: ${entry.path}`);
            }
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, entry.data);
            files.push(entry.path);
        }
        return { directory: root, entries: entries.length, files };
    }

    const Archive = requireBunArchive();
    try {
        const archive = new Archive(new Blob([bytes as any]));
        const count = await archive.extract(root, options.glob ? { glob: options.glob } : undefined);
        // Re-read names for diagnostics without relying on a private API.
        const files = (await readTarEntries(bytes, options.glob)).map((entry) => entry.path);
        return { directory: root, entries: Number(count), files };
    } catch (error: any) {
        if (error instanceof ArchiveError) throw error;
        throw new ArchiveError(
            "ARCHIVE_EXTRACT_FAILED",
            `Failed to extract archive: ${error?.message ?? error}`,
            error,
        );
    }
}

export async function createZipArchive(
    input: Record<string, ArchiveEntryValue> | ArchiveEntry[],
    options: Omit<CreateArchiveOptions, "format"> = {},
): Promise<Uint8Array> {
    return createArchive(input, { ...options, format: "zip" });
}

export async function createTarArchive(
    input: Record<string, ArchiveEntryValue> | ArchiveEntry[],
    options: Omit<CreateArchiveOptions, "format"> & { compress?: boolean } = {},
): Promise<Uint8Array> {
    const { compress, ...rest } = options;
    return createArchive(input, { ...rest, format: compress === false ? "tar" : "tar.gz" });
}
