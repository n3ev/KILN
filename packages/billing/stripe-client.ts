import { z } from "zod";

/** Pinned: request and response shapes here were checked against this version. */
const STRIPE_VERSION = "2026-12-16.endive";

const Failure = z.object({ error: z.object({ message: z.string(), code: z.string().optional() }) });

export class StripeRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "StripeRequestError";
  }
}

/** Form-encoded requests with validated answers; enough of Stripe's API not to need its SDK. */
export class StripeClient {
  readonly #secretKey: string;
  readonly #fetch: typeof globalThis.fetch;

  constructor(secretKey: string, fetch: typeof globalThis.fetch = globalThis.fetch) {
    this.#secretKey = secretKey;
    this.#fetch = fetch;
  }

  get<T>(path: string, answer: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
    return this.#request("GET", path, answer);
  }

  post<T>(path: string, body: URLSearchParams, answer: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
    return this.#request("POST", path, answer, body);
  }

  async #request<T>(method: string, path: string, answer: z.ZodType<T, z.ZodTypeDef, unknown>, body?: URLSearchParams): Promise<T> {
    const response = await this.#fetch(`https://api.stripe.com/v1/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.#secretKey}`,
        "stripe-version": STRIPE_VERSION,
        ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      ...(body ? { body } : {}),
    });
    const payload: unknown = await response.json();
    if (!response.ok) {
      const failure = Failure.safeParse(payload);
      throw new StripeRequestError(
        failure.success ? failure.data.error.message : `Stripe request failed (${response.status})`,
        response.status,
        failure.success ? failure.data.error.code : undefined,
      );
    }
    return answer.parse(payload);
  }
}
