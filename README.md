# Communiktor for JavaScript

Send and receive WhatsApp messages, verification codes and mobile money payment links with the [Communiktor](https://communiktor.com) API.

It works in Node.js 20.19 or later, Deno, Bun and edge functions, has no dependency, and comes with its TypeScript types. Keep it on your server: your API key must never reach a browser.

```sh
npm install communiktor
```

## Send a message

Create an API key in your dashboard, and copy the identifier of the number that sends (such as `BUV3WTC`).

```ts
import { Communiktor } from 'communiktor';

const wa = new Communiktor({ apiKey: process.env.COMMUNIKTOR_API_KEY!, instance: 'BUV3WTC' });

const id = await wa.messages.text({ receiver: '237690000000', text: 'Your order is ready.' });
```

The receiver is a phone number with its country code. You get the identifier of the message, found again in the webhooks.

Every kind of message takes the same options:

```ts
const reminder = await wa.messages.text({
    receiver: '237690000000',
    text: 'See you tomorrow at 9.',
    sendsAt: new Date('2027-01-05T09:00:00+01:00'), // sends later
    metadata: { booking: 42 }, // given back in the webhooks
});

await wa.messages.cancel(reminder); // as long as it has not left
```

## Files, places and contacts

```ts
const receiver = '237690000000';

await wa.messages.image({ receiver, url: 'https://example.com/dress.jpg', caption: 'The blue one' });
await wa.messages.document({ receiver, url: 'https://example.com/invoice.pdf', filename: 'invoice.pdf' });
await wa.messages.audio({ receiver, url: 'https://example.com/voice.ogg', asNote: true });
await wa.messages.location({ receiver, latitude: 4.05, longitude: 9.7, name: 'Our shop' });
await wa.messages.contact({ receiver, contact: { fullname: 'Awa Ndiaye', phone: '237690000009' } });
```

There is also `video`. The link of a file must be public. If yours has none, because your program makes it or keeps it in a private folder, hand it over first:

```ts
import { readFile } from 'node:fs/promises';

const file = await wa.files.upload('invoice.pdf', await readFile('/private/invoice.pdf'));

await wa.messages.document({ receiver: '237690000000', url: file.url, filename: 'invoice.pdf' });
```

It takes 60 MB at most, and its link works for 7 days, also in the header of a template.

## The official WhatsApp API

A number of yours is either linked to a WhatsApp app, or on Meta's [official WhatsApp API](https://docs.communiktor.com/docs/official-api). You use the same calls with both, and `wa.instances.list()` tells which is which: its type is `linked` or `official`.

With an official number:

- **You write freely for 24 hours after the last message of a customer.** To write first, or later than that, send a template approved by Meta. Any other message is accepted, then fails: the reason comes in the `message.sent.failed` event.
- **Messages are paid from your message credit.** When it is too low, the API answers 402.
- **Contacts, groups, QR and pairing codes are for linked numbers only.** The API refuses them with a 400.

`wa.templates.list()` gives the approved templates and what each one takes. This one has two variables, a document in its header and a button that changes:

```ts
await wa.messages.template({
    receiver: '237690000000',
    template: 'invoice_ready',
    language: 'en',
    variables: ['Awa', 1024],
    header: { url: 'https://example.com/invoice.pdf', filename: 'invoice.pdf' }, // or { text: '…' }
    buttons: [{ index: 0, value: 'A-1024' }], // the end of its link
});
```

When your users choose the template, show one input for each of its `fields`, then send the answers in `values` by key, instead of the variables, the header and the buttons: `values: { body_1: 'Awa', body_2: 1024 }`.

## Verification codes

```ts
const { otp } = await wa.otp.send({ receiver: '237690000000', length: 6 });
// Keep `otp` in the session of the visitor, with the number.

const { verified, attemptsLeft } = await wa.otp.verify(otp, '482913');
```

The code leaves from Communiktor's number. Add `instance` to send it from yours. A wrong code is not an error: look at `verified`.

Keep the identifier of the code on your server with the number it was sent to, in the session for example, and never take them from the browser: someone could confirm their own number and claim another.

## Payment links

```ts
const link = await wa.paymentLinks.create({
    amount: 15000, // XAF
    description: '2 chargers',
    receiver: '237690000000', // leave it out to share link.url yourself
});

const { status } = await wa.paymentLinks.get(link.link); // open, paid, expired or cancelled
```

## Receive messages and events

Add the address of your server on the page of your number, or with `wa.webhooks.create()`, and keep its secret. `verifyWebhook` checks that an event comes from Communiktor. It needs the body exactly as it was received:

```ts
import express from 'express';
import { verifyWebhook } from 'communiktor';

const app = express();

app.post('/communiktor', express.raw({ type: 'application/json' }), async (request, response) => {
    let event;
    try {
        event = await verifyWebhook(request.body, request.get('X-Communiktor-Signature'), process.env.COMMUNIKTOR_WEBHOOK_SECRET!);
    } catch {
        return response.sendStatus(401);
    }
    response.sendStatus(200); // answer first, work after

    if (event.event === 'message.incoming') {
        console.log(event.data.message.sender, event.data.message.text);
    }
});
```

In Next.js, Hono or a Cloudflare Worker, give it `await request.text()` and `request.headers.get('X-Communiktor-Signature')`.

No server? Read what you received in the last 30 days:

```ts
for await (const message of wa.messages.allIncoming({ since: new Date('2027-01-01') })) {
    console.log(message.sender, message.text);
}
```

## Errors

```ts
import { CommuniktorError } from 'communiktor';

try {
    await wa.messages.text({ receiver: '237690000000', text: 'Hello' });
} catch (error) {
    if (error instanceof CommuniktorError) console.error(error.status, error.message);
}
```

| Status | Meaning |
|---|---|
| 0 | No answer from Communiktor. |
| 400 | Refused, and the message says why. |
| 401 | Wrong key or number, or no active subscription. |
| 402 | Not enough message credit. |
| 404 | Not found, or already sent. |
| 409 | The first request with the same key is still running: wait, then send it again. |
| 422 | A value is missing or wrong, or the key was used for something else. |
| 429, 503 | Too many requests, or too busy: wait, then send it again. |

The library never sends a request again by itself. When the answer is lost, look at `error.uncertain`: when it is true, the message may have left without us knowing; when it is false, nothing left.

### Send it again without sending it twice

Give the message a key of yours, 1 to 255 characters. For 24 hours, the same message with the same key leaves once, so you can send it again after a lost answer:

```ts
const send = () => wa.messages.text({ receiver: '237690000000', text: 'Order 1024 is ready.', idempotencyKey: 'order-1024-ready' });

try {
    await send();
} catch (error) {
    if (!(error instanceof CommuniktorError && error.uncertain)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await send(); // if the first one left, nothing more leaves
}
```

`wa.otp.send` and `wa.paymentLinks.create` take one too. Take a new key for each new message: the same one with another content is refused with 422.

## Also

`wa.contacts` checks whether a number is on WhatsApp and reads its profile, `wa.instances` links and restarts your numbers, `wa.groups` lists the groups, and `wa.account()` gives your credit. Any call takes another number with `instance`. For what has no method here yet, use `wa.request('POST', '/path', { … })`.

Full documentation: [docs.communiktor.com](https://docs.communiktor.com)

## License

MIT
