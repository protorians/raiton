/** Byte, base64url and length-prefixed key-part helpers. */

export function asBytes(value: string | Uint8Array): Uint8Array {
    return typeof value === "string" ? new TextEncoder().encode(value) : value;
}

export function utf8(value: string): Uint8Array {
    return new TextEncoder().encode(value);
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
    const length = parts.reduce((total, part) => total + part.length, 0);
    const output = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
        output.set(part, offset);
        offset += part.length;
    }
    return output;
}

export function encodeBase64Url(value: Uint8Array): string {
    return Buffer.from(value).toString("base64url");
}

export function decodeBase64Url(value: string): Uint8Array {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]*$/.test(value)) {
        throw new Error("Invalid base64url value");
    }
    return new Uint8Array(Buffer.from(value, "base64url"));
}

export function isBase64Url(value: unknown): value is string {
    return typeof value === "string" && /^[A-Za-z0-9_-]*$/.test(value);
}

/** Wipe a buffer as a best-effort mitigation. JS copies and the GC limit this. */
export function wipe(value?: Uint8Array | null): void {
    if (value) value.fill(0);
}

export function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
    if (left.length !== right.length) return false;
    let difference = 0;
    for (let index = 0; index < left.length; index++) {
        difference |= left[index] ^ right[index];
    }
    return difference === 0;
}

/** 4-byte big-endian length prefix used for composite key material. */
export function encodeParts(parts: Uint8Array[]): Uint8Array {
    const chunks: Uint8Array[] = [];
    for (const part of parts) {
        const length = new Uint8Array(4);
        new DataView(length.buffer).setUint32(0, part.length, false);
        chunks.push(length, part);
    }
    return concatBytes(chunks);
}

export function decodeParts(value: Uint8Array, count: number): Uint8Array[] {
    const parts: Uint8Array[] = [];
    let offset = 0;
    for (let index = 0; index < count; index++) {
        if (offset + 4 > value.length) throw new Error("Truncated key part header");
        const length = new DataView(value.buffer, value.byteOffset + offset, 4).getUint32(0, false);
        offset += 4;
        if (offset + length > value.length) throw new Error("Truncated key part body");
        parts.push(value.slice(offset, offset + length));
        offset += length;
    }
    if (offset !== value.length) throw new Error("Unexpected trailing key material");
    return parts;
}
