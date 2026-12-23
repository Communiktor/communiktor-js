import { SignatureError } from './errors.ts';
import type { WebhookEvent } from './types.ts';

/**
 * Checks that an event comes from Communiktor, and reads it.
 *
 * Give the body as it was received, before any JSON parsing, the
 * `X-Communiktor-Signature` header, and the secret of the address (whsec_...).
 * Throws a `SignatureError` otherwise: answer 401.
 */
export async function verifyWebhook(
    body: string | Uint8Array | ArrayBuffer,
    signature: string | null | undefined,
    secret: string,
    { tolerance = 300 }: { tolerance?: number } = {},
): Promise<WebhookEvent> {
    if (!secret) throw new SignatureError('The secret of the webhook is missing.');
    const [, time, hash] = /^t=(\d{1,15}),v1=([0-9a-f]{64})$/.exec(signature ?? '') ?? [];
    if (!time || !hash) throw new SignatureError('The signature is missing or cannot be read.');
    if (Math.abs(Date.now() / 1000 - Number(time)) > tolerance) throw new SignatureError('The event is too old.');

    const encoder = new TextEncoder();
    const bytes = typeof body === 'string' ? encoder.encode(body) : new Uint8Array(body);
    const start = encoder.encode(`${time}.`);
    const signed = new Uint8Array(start.length + bytes.length);
    signed.set(start);
    signed.set(bytes, start.length);

    // Web Crypto, so that it runs in Node.js, Deno, Bun and on the edge. Its comparison takes a constant time.
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const given = Uint8Array.from(hash.match(/../g) ?? [], (pair) => parseInt(pair, 16));
    if (!(await crypto.subtle.verify('HMAC', key, given, signed))) throw new SignatureError('The signature does not match.');

    return JSON.parse(new TextDecoder().decode(bytes)) as WebhookEvent;
}
