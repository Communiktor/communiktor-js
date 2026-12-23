/** For a request that must not be done twice. */
export interface RepeatOptions {
    /**
     * Yours, 1 to 255 characters: an order number or a UUID for example. For 24
     * hours, the same request with the same key is done once, and gives the first
     * answer again. With another content, it is refused with 422.
     */
    idempotencyKey?: string;
}

/** Options every message takes. */
export interface SendOptions extends RepeatOptions {
    /** Phone number with its country code (237690000000), or the id of a group with `group: true`. */
    receiver: string;
    /** The number that sends. Default: the one of the client. */
    instance?: string;
    /** Sends later. A text is an ISO 8601 date with its time zone. */
    sendsAt?: Date | string;
    /** The message this one answers, shown above it: the id of a received or of a sent message. */
    replyTo?: string;
    /** Yours: never shown to the receiver, given back in the webhooks of this message. */
    metadata?: Record<string, unknown>;
}

interface GroupOption {
    /** The receiver is a group. */
    group?: boolean;
}

export interface TextMessage extends SendOptions, GroupOption {
    text: string;
}

export interface ImageMessage extends SendOptions, GroupOption {
    /** Public link of the file, or the one `files.upload` gives. */
    url: string;
    caption?: string;
    /** The receiver can open it only once. */
    viewOnce?: boolean;
}

export interface VideoMessage extends ImageMessage {
    /** Plays in a loop, without sound. */
    asGif?: boolean;
    /** Round video note. */
    asNote?: boolean;
}

export interface AudioMessage extends SendOptions, GroupOption {
    url: string;
    /** Voice note. */
    asNote?: boolean;
    viewOnce?: boolean;
}

export interface DocumentMessage extends ImageMessage {
    /** Name shown to the receiver. */
    filename?: string;
}

export interface UploadedFile {
    /** The `url` to give to a message, or to the header of a template. */
    url: string;
    /** The link works until then: do not schedule a message later. */
    expiresAt: string;
}

export interface LocationMessage extends SendOptions, GroupOption {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
}

export interface ContactCard {
    fullname: string;
    phone: string;
    waid?: string;
    organization?: string;
    title?: string;
    email?: string;
    url?: string;
    address?: string;
    note?: string;
}

export interface ContactMessage extends SendOptions, GroupOption {
    contact: ContactCard;
    /** Name shown on the message. Default: the full name of the contact. */
    name?: string;
}

/** A template approved by Meta, on an official number. */
export interface TemplateMessage extends SendOptions {
    template: string;
    /** As shown in the dashboard: fr, en_US, pt_BR... */
    language: string;
    /** Values of {{1}}, {{2}}... in the text, in order. */
    variables?: (string | number)[];
    /** For a header that changes: its text, or the link of its file. */
    header?: { text?: string; url?: string; filename?: string };
    /** Values of the buttons that change, by position (the first is 0). */
    buttons?: { index: number; value: string }[];
    /** Instead of the variables, the header and the buttons: a value for each of the `fields` of the template, by its key. */
    values?: Record<string, string | number>;
}

export interface Account {
    team: string;
    credit: { balance: number; currency: string };
    /** Verification codes can leave from the number of Communiktor. */
    otpService: boolean;
    paymentLinks: boolean;
}

export interface Instance {
    /** The identifier to give as `instance`. */
    instance: string;
    name: string;
    phone: string | null;
    /** linked: a WhatsApp app. official: the WhatsApp API of Meta, which needs a template to write first. */
    type: 'linked' | 'official';
    status: string;
    /** False when its subscription ended: it does not send anymore. */
    active: boolean;
}

export interface Template {
    template: string;
    language: string;
    category: string;
    body: string | null;
    /** How many values to give in `variables`. */
    variables: number;
    header: { type: string; text: string | null; takes: 'url' | 'text' | null } | null;
    footer: string | null;
    buttons: { index: number; type: string; text: string | null; url: string | null; takesValue: boolean }[];
    /** What to ask for this template, to build a form. The answers go in `values`, by key. */
    fields: { key: string; label: string; example: string | null; required: boolean }[];
}

export interface Group {
    /** The receiver to give with `group: true`. */
    id: string;
    subject: string;
    size: number;
}

export interface Profile {
    phone: string;
    onWhatsApp: boolean;
    name: string | null;
    picture: string | null;
    about: { text: string; setAt: string | null } | null;
    business: { description?: string | null; category?: string | null; email?: string | null; website?: string[]; address?: string | null } | null;
}

export interface OtpRequest extends RepeatOptions {
    receiver: string;
    /** The number that sends. Without it, the code leaves from the number of Communiktor. */
    instance?: string;
    /** Digits of the code, 4 to 10. Default: 6. */
    length?: number;
    /** Seconds the code is valid, 60 to 3600. Default: 600. */
    expiresIn?: number;
    /** Tries allowed, 1 to 10. Default: 5. */
    maxAttempts?: number;
    language?: string;
    /** Name shown in the message (linked numbers). */
    brand?: string;
    /** Your own text, with {code} (linked numbers). */
    message?: string;
    /** Authentication template to use (official numbers). */
    template?: string;
    metadata?: Record<string, unknown>;
}

export interface Otp {
    /** Give it to `verify` with the code typed. */
    otp: string;
    receiver: string;
    expiresAt: string;
    maxAttempts: number;
    sender: 'shared' | 'instance';
    message: string;
    cost: number | null;
}

export interface OtpResult {
    otp: string;
    verified: boolean;
    /** Why a code was refused: `pending` means wrong, with tries left. */
    status: 'verified' | 'pending' | 'expired' | 'too_many_attempts' | 'replaced' | 'failed' | (string & {});
    attemptsLeft: number;
}

export interface PaymentLinkRequest extends RepeatOptions {
    /** In CFA francs (XAF), 100 to 5,000,000. */
    amount: number;
    description: string;
    /** Phone number the link is sent to. Without it, the link is only created. */
    receiver?: string;
    instance?: string;
    /** 1 to 30. Default: 7. */
    expiresInDays?: number;
    /** Sent to the customer once paid. */
    confirmationMessage?: string;
    /** false: creates the link without sending it. */
    send?: boolean;
    metadata?: Record<string, unknown>;
}

export interface PaymentLink {
    link: string;
    code: string;
    url: string;
    status: 'open' | 'paid' | 'expired' | 'cancelled' | (string & {});
    amount: number;
    currency: string;
    description: string;
    receiver: string | null;
    expiresAt: string;
    paidAt: string | null;
    metadata: Record<string, unknown> | null;
}

export interface CreatedPaymentLink extends Omit<PaymentLink, 'paidAt' | 'metadata'> {
    /** Whether the link left on WhatsApp. */
    sent: boolean;
    /** Identifier of the message that holds the link. */
    message: string | null;
    /** Why it did not leave. */
    reason: string | null;
}

export interface IncomingMessage {
    id: string;
    type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'location' | 'vcard';
    text: string;
    mime: string | null;
    sender: string | null;
    name: string | null;
    timestamp: string;
    reply_to: string | null;
    media: { url: string | null; expires_at: string | null; mime: string | null; size: number | null; file_name: string | null } | null;
    location: { latitude: number; longitude: number; name?: string | null; address?: string | null } | null;
    contact: { name: string | null; vcard: string } | null;
}

export interface IncomingQuery {
    instance?: string;
    /** Only the messages of this number. */
    phone?: string;
    since?: Date | string;
    until?: Date | string;
    /** Messages per page, 1 to 100. Default: 50. */
    limit?: number;
    /** `next_cursor` of the page before. */
    cursor?: string;
}

export interface IncomingPage {
    messages: IncomingMessage[];
    /** null on the last page. */
    next_cursor: string | null;
}

export interface SentMessage {
    instanceId: string;
    /** The identifier you got when you sent it. */
    message: string;
    receiver: string;
    group: boolean;
    text?: string;
    url?: string;
    caption?: string;
    filename?: string;
    [key: string]: unknown;
}

type Metadata = Record<string, unknown>;

/** What each event brings in `data`. */
export interface WebhookData {
    'message.incoming': { message: IncomingMessage & { group: boolean; group_id: string | null; participant: string | null }; metadata: Metadata };
    'message.sent': { message: SentMessage; metadata: Metadata };
    'message.sent.failed': { message: SentMessage; reason: string; metadata: Metadata };
    'message.received': { message: SentMessage; metadata: Metadata };
    'message.read': { message: SentMessage; metadata: Metadata };
    'call.received': { from: string; group: string | null };
    'instance.connected': null;
    'instance.disconnected': null;
    'instance.stopped': null;
    'instance.qr.generated': { qrCode: string };
    'instance.pair.code.generated': { code: string };
    'payment.completed': PaymentLink;
    'ai.handoff': { contact: string; reason: string; summary: string; conversation: string; pausedUntil: string };
}

export type WebhookEventName = keyof WebhookData;

export type WebhookEvent = { [Name in WebhookEventName]: { event: Name; instance: string; data: WebhookData[Name] } }[WebhookEventName];

export interface WebhookAddress {
    webhook: string;
    url: string;
    events: WebhookEventName[];
    source: string;
    /** Events it did not take since it last answered. */
    lost: number;
    createdAt: string;
}

export interface CreatedWebhookAddress {
    webhook: string;
    url: string;
    events: WebhookEventName[];
    /** Signs the events of this address: keep it for `verifyWebhook`. */
    secret: string;
}
