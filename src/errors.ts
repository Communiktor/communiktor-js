/** What the API refused, or no answer at all. */
export class CommuniktorError extends Error {
    override name = 'CommuniktorError';
    /**
     * HTTP status of the answer, 0 when there was none:
     * 400 refused (the message says why), 401 wrong key or number, 402 not
     * enough credit, 404 not found, 409 the first request with this key is still
     * running, 422 a value is missing or wrong, 429 too many requests.
     */
    readonly status: number;
    /**
     * True when the request may have been taken all the same: check before you
     * send it again, or send it again with the same `idempotencyKey`. When false,
     * nothing was done.
     */
    readonly uncertain: boolean;

    constructor(message: string, status = 0, { uncertain, ...options }: ErrorOptions & { uncertain?: boolean } = {}) {
        super(message, options);
        this.status = status;
        // A 503 comes before anything is done; the other failures of a server can come after.
        this.uncertain = uncertain ?? (status > 0 && (status < 400 || status === 408 || status === 409 || (status >= 500 && status !== 503)));
    }
}

/** An event that does not come from Communiktor, or is too old. */
export class SignatureError extends Error {
    override name = 'SignatureError';
}
