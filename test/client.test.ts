import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { Communiktor, CommuniktorError } from '../src/index.ts';
import { api } from './server.ts';

const sent = { body: { data: { message: 'm-1' } } };

test('sends a text and gives its identifier', async (t) => {
    const server = await api(t, sent);
    const id = await server.client().messages.text({ receiver: '237690000000', text: 'Hello', sendsAt: new Date('2027-01-05T09:00:00Z'), metadata: { order: 1024 } });

    assert.equal(id, 'm-1');
    const [call] = server.calls;
    assert.equal(`${call?.method} ${call?.path}`, 'POST /messages/text');
    assert.deepEqual(call?.body, { instance: 'SHOP', receiver: '237690000000', text: 'Hello', sendsAt: '2027-01-05T09:00:00.000Z', metadata: { order: 1024 } });
    assert.equal(call?.headers['x-api-key'], 'key');
    assert.match(String(call?.headers['user-agent']), /^communiktor-js\/\d/);
});

test('a call can use another number', async (t) => {
    const server = await api(t, sent, sent);
    await server.client().messages.text({ instance: 'OTHER', receiver: '237690000000', text: 'Hello' });
    await server.client({ instance: undefined }).messages.text({ instance: 'OTHER', receiver: '237690000000', text: 'Hello' });
    assert.deepEqual(server.calls.map((call) => call.body.instance), ['OTHER', 'OTHER']);
});

test('says what is missing before calling', async (t) => {
    const server = await api(t);
    assert.throws(() => new Communiktor({ apiKey: '' }), /API key/);
    await assert.rejects(server.client({ instance: undefined }).messages.text({ receiver: '237690000000', text: 'Hello' }), /which number/);
    assert.equal(server.calls.length, 0);
});

test('a redirect is not followed: the key, the message and the file stay here', async (t) => {
    const other = await api(t);
    const elsewhere = { status: 307, headers: { Location: `${other.url}/taken` } };
    const server = await api(t, elsewhere, elsewhere);
    server.answers.push({ body: { data: { url: 'x', expiresAt: 'y', upload: { url: `${server.url}/put` } } } }, elsewhere);
    const client = server.client();
    await assert.rejects(client.messages.text({ receiver: '1', text: 'Hello' }), (error: CommuniktorError) => error.status === 307);
    await assert.rejects(client.account(), (error: CommuniktorError) => error.status === 307);
    await assert.rejects(client.files.upload('a.pdf', new Uint8Array(3)), /could not be sent \(307\)/);
    assert.deepEqual([server.calls.length, other.calls.length], [4, 0]);
});

test('a path cannot name another host', async (t) => {
    const server = await api(t);
    for (const path of ['@other.test/x', '.other.test/x', ':1@other.test/x', 'account', '']) {
        await assert.rejects(server.client().request('GET', path), (error: CommuniktorError) => error.status === 0 && !error.uncertain && /starts with "\/"/.test(error.message));
    }
    assert.equal(server.calls.length, 0);
});

test('the key is never shown', async () => {
    for (const apiKey of ['secret-key\nX-Other: 1', 'secret-key\r\n', 'secret-kéy']) {
        assert.throws(() => new Communiktor({ apiKey }), (error: CommuniktorError) => /API key holds/.test(error.message) && !inspect(error).includes('secret-k'));
    }
    const client = new Communiktor({ apiKey: 'secret-key', baseUrl: 'http://127.0.0.1:1' });
    const error = await client.account().catch((error) => error);
    for (const shown of [client, client.files, error]) assert.ok(!inspect(shown, { depth: 9, showHidden: true }).includes('secret-key'));
});

test('puts locations and contacts in the shape of the API', async (t) => {
    const server = await api(t, sent, sent);
    const client = server.client();
    await client.messages.location({ receiver: '1', latitude: 4.05, longitude: 9.7, name: 'Akwa' });
    await client.messages.contact({ receiver: '1', contact: { fullname: 'Awa Ndiaye', phone: '237690000009' } });
    assert.deepEqual(server.calls[0]?.body, { instance: 'SHOP', receiver: '1', location: { latitude: 4.05, longitude: 9.7, name: 'Akwa' } });
    assert.deepEqual(server.calls[1]?.body, { instance: 'SHOP', receiver: '1', name: 'Awa Ndiaye', contact: { fullname: 'Awa Ndiaye', phone: '237690000009' } });
});

test('a key goes in a header, for all that is sent', async (t) => {
    const link = { body: { data: { link: 'l-1' } } };
    const server = await api(t, ...Array(8).fill(sent), { body: { data: { otp: 'o-1' } } }, link, sent, sent);
    const { messages, otp, paymentLinks } = server.client();
    const to = { receiver: '1', idempotencyKey: 'order 1024' };
    await messages.text({ ...to, text: 'Hello' });
    await messages.template({ ...to, template: 'a', language: 'fr' });
    await messages.image({ ...to, url: 'u' });
    await messages.video({ ...to, url: 'u' });
    await messages.audio({ ...to, url: 'u' });
    await messages.document({ ...to, url: 'u' });
    await messages.location({ ...to, latitude: 1, longitude: 2 });
    await messages.contact({ ...to, contact: { fullname: 'Awa', phone: '2' } });
    await otp.send(to);
    await paymentLinks.create({ ...to, amount: 500, description: 'a' });
    await server.client().request('POST', '/messages/text', { receiver: '1' }, { idempotencyKey: 'order 1024' });
    assert.deepEqual(server.calls.map(({ headers }) => headers['idempotency-key']), Array(11).fill('order 1024'));
    assert.ok(server.calls.every(({ body }) => !('idempotencyKey' in body)));

    await messages.text({ receiver: '1', text: 'Hello' });
    assert.ok(!('idempotency-key' in server.calls[11]!.headers));
});

test('a key that cannot be sent is refused before calling', async (t) => {
    const server = await api(t);
    for (const idempotencyKey of ['', 'commandé', 'a\r\nX-Other: 1', 'a\n', 'a'.repeat(256)]) {
        await assert.rejects(server.client().messages.text({ receiver: '1', text: 'Hello', idempotencyKey }), (error: CommuniktorError) => error.status === 0 && !error.uncertain && /1 to 255/.test(error.message));
    }
    assert.equal(server.calls.length, 0);
});

test('the first request with a key can still be running', async (t) => {
    const server = await api(t, { status: 409, body: { message: 'Still running' } });
    await assert.rejects(server.client().messages.text({ receiver: '1', text: 'Hello', idempotencyKey: 'a' }), (error: CommuniktorError) => error.status === 409 && error.uncertain);
});

test('a refusal is an error with its status', async (t) => {
    const server = await api(t, { status: 402, body: { message: 'Your message credit is too low' } }, { status: 502, text: '<html>Bad gateway' });
    await assert.rejects(server.client().messages.text({ receiver: '1', text: 'Hello' }), (error: CommuniktorError) => error.status === 402 && !error.uncertain && error.message === 'Your message credit is too low');
    await assert.rejects(server.client().account(), (error: CommuniktorError) => error.status === 502 && error.uncertain && error.message === 'Communiktor answered 502.');
});

test('a send without an answer is not repeated', async (t) => {
    const server = await api(t, { wait: 500 });
    await assert.rejects(server.client({ timeout: 60 }).messages.text({ receiver: '1', text: 'Hello' }), (error: CommuniktorError) => error.status === 0 && error.uncertain && /may have been taken/.test(error.message));
    assert.equal(server.calls.length, 1);
});

test('an answer without an identifier is an error that says so', async (t) => {
    const server = await api(t, {});
    await assert.rejects(server.client().messages.text({ receiver: '1', text: 'Hello' }), (error: CommuniktorError) => error.uncertain && /could not be read/.test(error.message));
});

test('a connection cut on the way is not a server that was never reached', async () => {
    const server = createServer((req) => req.socket.destroy()).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await assert.rejects(new Communiktor({ apiKey: 'key', baseUrl }).account(), (error: CommuniktorError) => error.uncertain);
    server.close();
    for (const nobody of [baseUrl, 'http://nowhere.invalid']) {
        await assert.rejects(new Communiktor({ apiKey: 'key', baseUrl: nobody }).account(), (error: CommuniktorError) => error.status === 0 && !error.uncertain && /could not be reached/.test(error.message));
    }
});

test('hands over a file and gives its link', async (t) => {
    const file = { url: 'https://files.test/a.pdf', expiresAt: '2026-12-30T10:00:00Z' };
    const server = await api(t);
    const prepared = (status?: number) => [{ body: { data: { ...file, upload: { method: 'PUT', url: `${server.url}/put?signature=1` } } } }, { status }];
    server.answers.push(...prepared(), ...prepared(), ...prepared(403));
    const { files } = server.client();

    assert.deepEqual(await files.upload('été.pdf', Buffer.from('%PDF é')), file);
    const [asked, put] = server.calls;
    assert.deepEqual([asked?.path, asked?.body], ['/files', { instance: 'SHOP', filename: 'été.pdf', size: 7 }]);
    assert.deepEqual([put?.method, put?.path, put?.query, put?.body], ['PUT', '/put', { signature: '1' }, '%PDF é']);
    assert.deepEqual([put?.headers['content-length'], put?.headers['content-type'], put?.headers['x-api-key']], ['7', 'application/octet-stream', undefined]);

    await files.upload('a.txt', new Blob(['hello']), { instance: 'OTHER' });
    assert.deepEqual([server.calls[2]?.body, server.calls[3]?.body], [{ instance: 'OTHER', filename: 'a.txt', size: 5 }, 'hello']);
    await assert.rejects(files.upload('a.pdf', new Uint8Array(3)), (error: CommuniktorError) => error.status === 403 && !error.uncertain && /could not be sent \(403\)/.test(error.message));
});

test('a file that never reaches the storage can be sent again', async (t) => {
    const server = await api(t, { body: { data: { url: 'x', expiresAt: 'y', upload: { url: 'http://127.0.0.1:1/put' } } } });
    await assert.rejects(server.client().files.upload('a.pdf', new Uint8Array(3)), (error: CommuniktorError) => error.status === 0 && !error.uncertain && error.cause instanceof Error);
});

test('tells whether a number is on WhatsApp', async (t) => {
    const server = await api(t, {}, { status: 400, body: { message: 'The phone number is not registered on WhatsApp.' } }, { status: 400, body: { message: 'The instance is not connected' } });
    const { contacts } = server.client();
    assert.equal(await contacts.check('237690000000'), true);
    assert.equal(await contacts.check('237690000400'), false);
    await assert.rejects(contacts.check('237690000000'), /not connected/);
});

test('codes leave from the number of Communiktor unless one is named', async (t) => {
    const server = await api(t, {}, {}, { body: { data: { otp: 'o', verified: false, status: 'pending', attemptsLeft: 4 } } });
    const { otp } = server.client();
    await otp.send({ receiver: '237690000000', length: 6 });
    await otp.send({ receiver: '237690000000', instance: 'SHOP' });
    assert.deepEqual(server.calls.map((call) => call.body), [{ receiver: '237690000000', length: 6 }, { receiver: '237690000000', instance: 'SHOP' }]);
    assert.equal((await otp.verify('o', '000000')).verified, false);
});

test('reads the received messages page after page', async (t) => {
    const page = (id: string, next_cursor: string | null) => ({ body: { data: { messages: [{ id }], next_cursor } } });
    const server = await api(t, page('b', 'c-1'), page('a', null));
    const ids: string[] = [];
    for await (const message of server.client().messages.allIncoming({ phone: '237690000009', since: new Date('2026-12-01T00:00:00Z') })) ids.push(message.id);
    assert.deepEqual(ids, ['b', 'a']);
    assert.deepEqual(server.calls.map((call) => call.query), [
        { instance: 'SHOP', phone: '237690000009', since: '2026-12-01T00:00:00.000Z' },
        { instance: 'SHOP', phone: '237690000009', since: '2026-12-01T00:00:00.000Z', cursor: 'c-1' },
    ]);
});
