import { ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { RuntimeReplyInterface } from "../../../types/index.ts";

export class NodeReply implements RuntimeReplyInterface {
    constructor(public res: ServerResponse) {}

    status(code: number): void {
        this.res.statusCode = code;
    }

    header(name: string, value: string): void {
        this.res.setHeader(name, value);
    }

    send(body: any): void {
        if (body instanceof Response) {
            this.res.statusCode = body.status;
            body.headers.forEach((value, name) => this.res.setHeader(name, value));
            if (body.body) {
                Readable.fromWeb(body.body as any).pipe(this.res);
            } else {
                this.res.end();
            }
            return;
        }
        if (body === undefined) {
            this.res.end();
        } else if (typeof body === "string" || Buffer.isBuffer(body)) {
            this.res.end(body);
        } else if (body instanceof Uint8Array) {
            this.res.end(Buffer.from(body.buffer, body.byteOffset, body.byteLength));
        } else if (body instanceof ArrayBuffer) {
            this.res.end(Buffer.from(body));
        } else {
            this.res.setHeader("content-type", "application/json");
            this.res.end(JSON.stringify(body));
        }
    }

    text(text: string | Buffer): void {
        this.res.end(text);
    }

    json(json: any): void {
        this.res.end(JSON.stringify(json));
    }

    type(contentType: string): void {
        this.res.setHeader("content-type", contentType);
    }
}
