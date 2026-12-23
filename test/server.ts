import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { Communiktor, type CommuniktorOptions } from '../src/index.ts';

export interface Call {
    method: string;
    path: string;
    query: Record<string, string>;
    headers: NodeJS.Dict<string | string[]>;
    body: any;
}

/** A small API, for one test: keeps what it was asked and gives the answers prepared, in order. */
export async function api(t: TestContext, ...answers: { status?: number; headers?: Record<string, string>; body?: unknown; text?: string; wait?: number }[]) {
    const calls: Call[] = [];
    const server: Server = createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const url = new URL(req.url ?? '/', 'http://api');
        const raw = Buffer.concat(chunks).toString();
        calls.push({ method: req.method ?? '', path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body: req.method === 'PUT' ? raw : raw ? JSON.parse(raw) : null });
        const { status = 200, headers, body, text, wait = 0 } = answers.shift() ?? {};
        setTimeout(() => res.writeHead(status, headers).end(text ?? JSON.stringify({ success: status < 400, code: status, message: 'OK', data: null, ...(body as object) })), wait);
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    t.after(async () => {
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
    });

    return {
        calls,
        answers,
        url: baseUrl,
        client: (options: Partial<CommuniktorOptions> = {}) => new Communiktor({ apiKey: 'key', instance: 'SHOP', baseUrl, ...options }),
    };
}
