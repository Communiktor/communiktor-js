import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Communiktor, CommuniktorError } from '../src/index.ts';
import { api } from './server.ts';

const sent = { body: { data: { message: 'm-1' } } };

test('sends a text and gives its identifier', async () => {
    await using server = await api(sent);
    const id = await server.client().messages.text({ receiver: '237690000000', text: 'Hello', sendsAt: new Date('2027-01-05T09:00:00Z'), metadata: { order: 1024 } });

    assert.equal(id, 'm-1');
    const [call] = server.calls;
    assert.equal(`${call?.method} ${call?.path}`, 'POST /messages/text');
    assert.deepEqual(call?.body, { instance: 'SHOP', receiver: '237690000000', text: 'Hello', sendsAt: '2027-01-05T09:00:00.000Z', metadata: { order: 1024 } });
    assert.equal(call?.headers['x-api-key'], 'key');
    assert.match(String(call?.headers['user-agent']), /^communiktor-js\/\d/);
});

test('a call can use another number', async () => {
    await using server = await api(sent, sent);
    await server.client().messages.text({ instance: 'OTHER', receiver: '237690000000', text: 'Hello' });
    await server.client({ instance: undefined }).messages.text({ instance: 'OTHER', receiver: '237690000000', text: 'Hello' });
    assert.deepEqual(server.calls.map((call) => call.body.instance), ['OTHER', 'OTHER']);
});

test('says what is missing before calling', async () => {
    await using server = await api();
    assert.throws(() => new Communiktor({ apiKey: '' }), /API key/);
    await assert.rejects(server.client({ instance: undefined }).messages.text({ receiver: '237690000000', text: 'Hello' }), /which number/);
    assert.equal(server.calls.length, 0);
});

test('puts locations and contacts in the shape of the API', async () => {
    await using server = await api(sent, sent);
    const client = server.client();
    await client.messages.location({ receiver: '1', latitude: 4.05, longitude: 9.7, name: 'Akwa' });
    await client.messages.contact({ receiver: '1', contact: { fullname: 'Awa Ndiaye', phone: '237690000009' } });
    assert.deepEqual(server.calls[0]?.body, { instance: 'SHOP', receiver: '1', location: { latitude: 4.05, longitude: 9.7, name: 'Akwa' } });
    assert.deepEqual(server.calls[1]?.body, { instance: 'SHOP', receiver: '1', name: 'Awa Ndiaye', contact: { fullname: 'Awa Ndiaye', phone: '237690000009' } });
});

test('a refusal is an error with its status', async () => {
    await using server = await api({ status: 402, body: { message: 'Your message credit is too low' } }, { status: 502, text: '<html>Bad gateway' });
    await assert.rejects(server.client().messages.text({ receiver: '1', text: 'Hello' }), (error: CommuniktorError) => error.status === 402 && !error.uncertain && error.message === 'Your message credit is too low');
    await assert.rejects(server.client().account(), (error: CommuniktorError) => error.status === 502 && error.uncertain && error.message === 'Communiktor answered 502.');
});

test('a send without an answer is not repeated', async () => {
    await using server = await api({ wait: 500 });
    await assert.rejects(server.client({ timeout: 60 }).messages.text({ receiver: '1', text: 'Hello' }), (error: CommuniktorError) => error.status === 0 && error.uncertain && /may have been taken/.test(error.message));
    assert.equal(server.calls.length, 1);
});

test('an answer without an identifier is an error that says so', async () => {
    await using server = await api({});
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

test('hands over a file and gives its link', async () => {
    const file = { url: 'https://files.test/a.pdf', expiresAt: '2026-12-30T10:00:00Z' };
    await using server = await api();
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

test('a file that never reaches the storage can be sent again', async () => {
    await using server = await api({ body: { data: { url: 'x', expiresAt: 'y', upload: { url: 'http://127.0.0.1:1/put' } } } });
    await assert.rejects(server.client().files.upload('a.pdf', new Uint8Array(3)), (error: CommuniktorError) => error.status === 0 && !error.uncertain && error.cause instanceof Error);
});

test('tells whether a number is on WhatsApp', async () => {
    await using server = await api({}, { status: 400, body: { message: 'The phone number is not registered on WhatsApp.' } }, { status: 400, body: { message: 'The instance is not connected' } });
    const { contacts } = server.client();
    assert.equal(await contacts.check('237690000000'), true);
    assert.equal(await contacts.check('237690000400'), false);
    await assert.rejects(contacts.check('237690000000'), /not connected/);
});

test('codes leave from the number of Communiktor unless one is named', async () => {
    await using server = await api({}, {}, { body: { data: { otp: 'o', verified: false, status: 'pending', attemptsLeft: 4 } } });
    const { otp } = server.client();
    await otp.send({ receiver: '237690000000', length: 6 });
    await otp.send({ receiver: '237690000000', instance: 'SHOP' });
    assert.deepEqual(server.calls.map((call) => call.body), [{ receiver: '237690000000', length: 6 }, { receiver: '237690000000', instance: 'SHOP' }]);
    assert.equal((await otp.verify('o', '000000')).verified, false);
});

test('reads the received messages page after page', async () => {
    const page = (id: string, next_cursor: string | null) => ({ body: { data: { messages: [{ id }], next_cursor } } });
    await using server = await api(page('b', 'c-1'), page('a', null));
    const ids: string[] = [];
    for await (const message of server.client().messages.allIncoming({ phone: '237690000009', since: new Date('2026-12-01T00:00:00Z') })) ids.push(message.id);
    assert.deepEqual(ids, ['b', 'a']);
    assert.deepEqual(server.calls.map((call) => call.query), [
        { instance: 'SHOP', phone: '237690000009', since: '2026-12-01T00:00:00.000Z' },
        { instance: 'SHOP', phone: '237690000009', since: '2026-12-01T00:00:00.000Z', cursor: 'c-1' },
    ]);
});
