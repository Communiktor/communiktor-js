import { CommuniktorError } from './errors.ts';
import type {
    Account,
    AudioMessage,
    ContactMessage,
    CreatedPaymentLink,
    CreatedWebhookAddress,
    DocumentMessage,
    Group,
    ImageMessage,
    IncomingMessage,
    IncomingPage,
    IncomingQuery,
    Instance,
    LocationMessage,
    Otp,
    OtpRequest,
    OtpResult,
    PaymentLink,
    PaymentLinkRequest,
    Profile,
    RepeatOptions,
    Template,
    TemplateMessage,
    TextMessage,
    UploadedFile,
    VideoMessage,
    WebhookAddress,
    WebhookEventName,
} from './types.ts';

export const VERSION = '1.1.0';

export interface CommuniktorOptions {
    apiKey: string;
    /** The number used when a call names none. */
    instance?: string;
    /** Milliseconds to wait for an answer. Default: 30,000. */
    timeout?: number;
    baseUrl?: string;
    fetch?: typeof globalThis.fetch;
}

type Values = Record<string, unknown>;

/** The Communiktor API. Keep it on your server: the API key must not reach a browser. */
export class Communiktor {
    readonly messages: Messages;
    readonly files: Files;
    readonly otp: OtpCodes;
    readonly paymentLinks: PaymentLinks;
    readonly contacts: Contacts;
    readonly instances: Instances;
    readonly templates: Templates;
    readonly groups: Groups;
    readonly webhooks: Webhooks;
    readonly #options: CommuniktorOptions;

    constructor(options: CommuniktorOptions) {
        if (!options?.apiKey) throw new CommuniktorError('Give your API key: new Communiktor({ apiKey }).');
        // It goes in a header: what cannot be there would be shown in the error of fetch.
        if (!/^[\x20-\x7e]+$/.test(options.apiKey)) throw new CommuniktorError('This API key holds a line break or another character that no key has.');
        this.#options = options;
        this.messages = new Messages(this);
        this.files = new Files(this, options);
        this.otp = new OtpCodes(this);
        this.paymentLinks = new PaymentLinks(this);
        this.contacts = new Contacts(this);
        this.instances = new Instances(this);
        this.templates = new Templates(this);
        this.groups = new Groups(this);
        this.webhooks = new Webhooks(this);
    }

    /** Your team and its credit. The simplest way to check a key. */
    account(): Promise<Account> {
        return this.request('GET', '/account');
    }

    /** The number to use: the one given, or the one of the client. */
    instanceOr(instance?: string): string {
        const used = instance ?? this.#options.instance;
        if (!used) throw new CommuniktorError('Say which number to use: give `instance` to this call or to the client.');
        return used;
    }

    /**
     * Any call of the API, for what has no method here yet. Gives the `data` of the answer.
     * A call is never repeated by itself: a message could leave twice.
     */
    async request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, values: Values = {}, { idempotencyKey }: RepeatOptions = {}): Promise<T> {
        // Anything else could name another host, and give it the key: "@other.com".
        if (!path.startsWith('/')) throw new CommuniktorError('A path starts with "/", such as /account.');
        const { apiKey, baseUrl = 'https://api.communiktor.com', timeout = 30_000, fetch = globalThis.fetch } = this.#options;
        const url = new URL(baseUrl.replace(/\/+$/, '') + path);
        const headers: Record<string, string> = { Accept: 'application/json', 'X-API-KEY': apiKey, 'User-Agent': `communiktor-js/${VERSION}` };
        if (idempotencyKey !== undefined) {
            if (!/^[\x20-\x7e]{1,255}$/.test(idempotencyKey)) throw new CommuniktorError('An idempotency key has 1 to 255 characters, without accents: an order number or a UUID for example.');
            headers['Idempotency-Key'] = idempotencyKey;
        }
        // A redirect is not followed: the key and the message would go to another host.
        const init: RequestInit = { method, headers, redirect: 'manual', signal: AbortSignal.timeout(timeout) };
        if (method === 'POST') {
            headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(values);
        } else {
            for (const [name, value] of Object.entries(values)) {
                if (value !== undefined && value !== null) url.searchParams.set(name, value instanceof Date ? value.toISOString() : String(value));
            }
        }

        let status: number;
        let text: string;
        try {
            const response = await fetch(url, init);
            status = response.status;
            text = await response.text();
        } catch (cause) {
            const uncertain = !neverLeft(cause);
            throw new CommuniktorError(uncertain ? 'No answer from Communiktor. The request may have been taken: check before you send it again.' : 'Communiktor could not be reached.', 0, { cause, uncertain });
        }
        let answer: { success?: boolean; message?: string; data?: T } | null = null;
        try {
            answer = JSON.parse(text);
        } catch {
            // Not from the API: a proxy on the way.
        }
        if (status < 200 || status > 299 || answer?.success !== true) {
            throw new CommuniktorError(answer?.message || `Communiktor answered ${status}.`, status);
        }
        return answer.data as T;
    }
}

/** Failures that come before the request leaves: address not found, connection refused... */
const BEFORE_SENDING = new Set(['ECONNREFUSED', 'ConnectionRefused', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

function neverLeft(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    const { code, cause, errors } = error as Error & { code?: string; errors?: unknown[] };
    return (code !== undefined && BEFORE_SENDING.has(code)) || neverLeft(cause) || (!!errors?.length && errors.every(neverLeft));
}

abstract class Resource {
    protected readonly client: Communiktor;

    constructor(client: Communiktor) {
        this.client = client;
    }

    /** A POST about one number. */
    protected write<T>(path: string, { instance, idempotencyKey, ...values }: { instance?: string } & RepeatOptions): Promise<T> {
        return this.client.request('POST', path, { instance: this.client.instanceOr(instance), ...values }, { idempotencyKey });
    }

    protected read<T>(path: string, { instance, ...values }: { instance?: string }): Promise<T> {
        return this.client.request('GET', path, { instance: this.client.instanceOr(instance), ...values });
    }
}

/** Each send gives the identifier of the message, found again in the webhooks. */
class Messages extends Resource {
    async #send(type: string, message: { instance?: string }): Promise<string> {
        const data = await this.write<{ message: string } | null>(`/messages/${type}`, message);
        if (!data?.message) throw new CommuniktorError('The answer could not be read. The message may have left: check before you send it again.', 200);
        return data.message;
    }

    text(message: TextMessage): Promise<string> {
        return this.#send('text', message);
    }

    /** Official numbers only: the way to write first to someone. */
    template(message: TemplateMessage): Promise<string> {
        // The API takes texts only: an amount or an order number is often a number.
        return this.#send('template', { ...message, variables: message.variables?.map(String) } as object);
    }

    image(message: ImageMessage): Promise<string> {
        return this.#send('image', message);
    }

    video(message: VideoMessage): Promise<string> {
        return this.#send('video', message);
    }

    audio(message: AudioMessage): Promise<string> {
        return this.#send('audio', message);
    }

    document(message: DocumentMessage): Promise<string> {
        return this.#send('document', message);
    }

    location({ latitude, longitude, name, address, ...message }: LocationMessage): Promise<string> {
        return this.#send('location', { ...message, location: { latitude, longitude, name, address } } as object);
    }

    contact({ name, contact, ...message }: ContactMessage): Promise<string> {
        return this.#send('vcard', { ...message, name: name ?? contact.fullname, contact } as object);
    }

    /** Cancels a scheduled message. Refused with 404 once it left. */
    async cancel(message: string, options: { instance?: string } = {}): Promise<void> {
        await this.write('/messages/cancel', { ...options, message } as object);
    }

    /** One page of the messages received in the last 30 days, the newest first. */
    incoming(query: IncomingQuery = {}): Promise<IncomingPage> {
        return this.read('/messages/incoming', query);
    }

    /** All of them, page after page: `for await (const message of client.messages.allIncoming())`. */
    async *allIncoming(query: Omit<IncomingQuery, 'cursor'> = {}): AsyncGenerator<IncomingMessage, void, undefined> {
        let cursor: string | undefined;
        do {
            const page: IncomingPage = await this.incoming({ ...query, cursor });
            yield* page.messages;
            cursor = page.next_cursor ?? undefined;
        } while (cursor);
    }
}

/** Files that have no public link: made by your program, or kept in a private folder. */
class Files extends Resource {
    readonly #options: CommuniktorOptions;

    constructor(client: Communiktor, options: CommuniktorOptions) {
        super(client);
        this.#options = options;
    }

    /**
     * Hands over a file, 60 MB at most, and gives its link: the `url` of a
     * message or of the header of a template. The link works for 7 days.
     * The extension of the name says what the file is.
     */
    async upload(filename: string, content: Blob | ArrayBuffer | Uint8Array, options: { instance?: string } = {}): Promise<UploadedFile> {
        const size = content instanceof Blob ? content.size : content.byteLength;
        const { upload, url, expiresAt } = await this.write<UploadedFile & { upload: { url: string } }>('/files', { ...options, filename, size } as object);

        const { timeout = 30_000, fetch = globalThis.fetch } = this.#options;
        let status = 0;
        let cause: unknown;
        try {
            // Straight to the storage, without the API key. A slow line has time: one more second for each 50 KB.
            const signal = AbortSignal.timeout(Math.ceil(timeout + size / 50));
            const response = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, redirect: 'manual', body: content as BodyInit, signal });
            status = response.status;
            await response.body?.cancel();
        } catch (error) {
            cause = error;
        }
        if (status < 200 || status >= 300) {
            throw new CommuniktorError(`The file could not be sent${status ? ` (${status})` : ''}. No message left: you can try again.`, status, { cause, uncertain: false });
        }
        return { url, expiresAt };
    }
}

/**
 * Verification codes. They leave from the number of Communiktor, unless you
 * name one of yours: the number of the client is not used here.
 */
class OtpCodes extends Resource {
    send({ idempotencyKey, ...code }: OtpRequest): Promise<Otp> {
        return this.client.request('POST', '/otp/send', code, { idempotencyKey });
    }

    /** A wrong code is not an error: look at `verified`. */
    verify(otp: string, code: string): Promise<OtpResult> {
        return this.client.request('POST', '/otp/verify', { otp, code });
    }
}

class PaymentLinks extends Resource {
    /** Creates a mobile money link and, when it has a receiver, sends it. */
    create(link: PaymentLinkRequest): Promise<CreatedPaymentLink> {
        return this.write('/payment-links', link);
    }

    /** By its identifier or its code. */
    get(link: string, options: { instance?: string } = {}): Promise<PaymentLink> {
        return this.read('/payment-links', { ...options, link } as object);
    }
}

class Contacts extends Resource {
    /** Whether a number is on WhatsApp. */
    async check(phone: string, options: { instance?: string } = {}): Promise<boolean> {
        try {
            await this.write('/contacts/check', { ...options, phone } as object);
            return true;
        } catch (error) {
            if (error instanceof CommuniktorError && error.status === 400 && /not registered on WhatsApp/i.test(error.message)) return false;
            throw error;
        }
    }

    /** What WhatsApp shows of a number: picture, about text, business. */
    info(phone: string, options: { instance?: string } = {}): Promise<Profile> {
        return this.write('/contacts/info', { ...options, phone } as object);
    }

    /** Adds a contact to the address book of the number, or changes its name. */
    async save(contact: { phone: string; firstname: string; lastname: string; instance?: string }): Promise<void> {
        await this.write('/contacts/push', contact);
    }

    async delete(phone: string, options: { instance?: string } = {}): Promise<void> {
        await this.write('/contacts/delete', { ...options, phone } as object);
    }
}

class Instances extends Resource {
    /** The numbers of your team. */
    async list(): Promise<Instance[]> {
        return (await this.client.request<{ instances: Instance[] }>('GET', '/instances')).instances;
    }

    async start(instance?: string): Promise<void> {
        await this.write('/instances/start', { instance });
    }

    async restart(instance?: string): Promise<void> {
        await this.write('/instances/restart', { instance });
    }

    /** Stops it. Its link with WhatsApp is kept. */
    async stop(instance?: string): Promise<void> {
        await this.write('/instances/stop', { instance });
    }

    /** Logs it out of WhatsApp: it must be linked again. */
    async disconnect(instance?: string): Promise<void> {
        await this.write('/instances/disconnect', { instance });
    }

    /** The content of the QR code to scan. It changes about every 20 seconds. */
    async qr(instance?: string): Promise<string> {
        return (await this.read<{ qrCode: string }>('/instances/qr', { instance })).qrCode;
    }

    /** The code to type in WhatsApp instead of scanning. */
    async pairingCode(phone: string, instance?: string): Promise<string> {
        return (await this.write<{ code: string }>('/instances/code', { instance, phone } as object)).code;
    }
}

class Templates extends Resource {
    /** The approved templates of an official number, with what each one takes. */
    async list(instance?: string): Promise<Template[]> {
        return (await this.read<{ templates: Template[] }>('/templates', { instance })).templates;
    }
}

class Groups extends Resource {
    list(instance?: string): Promise<Group[]> {
        return this.read('/groups', { instance });
    }
}

class Webhooks extends Resource {
    /** Adds an address. The same `url` again changes its events and keeps its secret. */
    create(webhook: { url: string; events: WebhookEventName[]; source?: string; instance?: string }): Promise<CreatedWebhookAddress> {
        return this.write('/webhooks', webhook);
    }

    /** The addresses added with the API. */
    async list(instance?: string): Promise<WebhookAddress[]> {
        return (await this.read<{ webhooks: WebhookAddress[] }>('/webhooks', { instance })).webhooks;
    }

    async delete(webhook: string, options: { instance?: string } = {}): Promise<void> {
        await this.client.request('DELETE', '/webhooks', { instance: this.client.instanceOr(options.instance), webhook });
    }
}

export type { Contacts, Files, Groups, Instances, Messages, OtpCodes, PaymentLinks, Templates, Webhooks };
