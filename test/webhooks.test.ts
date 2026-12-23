import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { SignatureError, verifyWebhook } from '../src/index.ts';

const secret = 'whsec_test';
const body = JSON.stringify({ event: 'message.incoming', instance: 'SHOP', data: { message: { text: 'Ça va ? 👋' }, metadata: {} } });
const sign = (raw: string, time = Math.floor(Date.now() / 1000), key = secret) => `t=${time},v1=${createHmac('sha256', key).update(`${time}.${raw}`).digest('hex')}`;

test('reads an event that comes from Communiktor', async () => {
    for (const raw of [body, Buffer.from(body), new TextEncoder().encode(body).buffer]) {
        const event = await verifyWebhook(raw, sign(body), secret);
        assert.equal(event.event === 'message.incoming' && event.data.message.text, 'Ça va ? 👋');
    }
});

test('refuses any other', async () => {
    const old = Math.floor(Date.now() / 1000) - 301;
    const cases: [string, string | null | undefined, string][] = [
        [body.replace('SHOP', 'EVIL'), sign(body), secret],
        [body, sign(body, undefined, 'whsec_other'), secret],
        [body, sign(body, old), secret],
        [body, sign(body).toUpperCase(), secret],
        ...[16, 400, 5000].map((digits): [string, string, string] => [body, `t=${'9'.repeat(digits)},v1=${'0'.repeat(64)}`, secret]),
        [body, null, secret],
        [body, undefined, secret],
        [body, sign(body, undefined, ''), ''],
    ];
    for (const [raw, header, key] of cases) await assert.rejects(verifyWebhook(raw, header, key), SignatureError);
    assert.equal((await verifyWebhook(body, sign(body, old), secret, { tolerance: 600 })).instance, 'SHOP');
});

test('the same signature as the other libraries', async () => {
    // Shared by all our libraries: a change here would break them.
    const header = 't=1793181600,v1=' + createHmac('sha256', 'whsec_shared').update('1793181600.{"event":"instance.connected","instance":"SHOP","data":null}').digest('hex');
    const event = await verifyWebhook('{"event":"instance.connected","instance":"SHOP","data":null}', header, 'whsec_shared', { tolerance: Infinity });
    assert.equal(event.data, null);
    assert.equal(header.slice(-64), 'e8c3f758bd2f87426cec60a62b1763754869168a30ab0d940dc79b8a4e6d5694');
});
