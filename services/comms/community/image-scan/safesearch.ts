import { z } from "zod";

import {
  ImageScanUnavailable,
  type ImageModerationProvider,
  type ImageScanVerdict,
  type ImageToScan,
} from "./provider";

/*
 * Google Cloud Vision SafeSearch (CTO decision 26 Nov, ACA-987): the provider while the platform
 * runs on GCP. No new vendor and no key: the service's own GCP identity signs the call (an access
 * token from the instance metadata server, workload identity on Cloud Run / GKE). The photo goes
 * as bytes to the EU endpoint (processing in the EU is disclosed; storage stays in the academy's
 * region), Vision doesn't keep it, and nothing but the verdict comes back.
 *
 * Policy (the CTO decision): hold at LIKELY or VERY_LIKELY adult content, violence or racy. A hold
 * never removes anything; a moderator looks. `spoof` and `medical` are not reasons on their own
 * (memes and first-aid photos are normal in an academy).
 */

export const SAFESEARCH_ENDPOINT = "https://eu-vision.googleapis.com/v1/images:annotate";
const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

/** Vision's documented likelihoods; anything else is no verdict. */
const likelihood = z.enum([
  "UNKNOWN",
  "VERY_UNLIKELY",
  "UNLIKELY",
  "POSSIBLE",
  "LIKELY",
  "VERY_LIKELY",
]);

export type Likelihood = z.infer<typeof likelihood>;

const RANK: Record<Likelihood, number> = {
  UNKNOWN: 0,
  VERY_UNLIKELY: 1,
  UNLIKELY: 2,
  POSSIBLE: 3,
  LIKELY: 4,
  VERY_LIKELY: 5,
};

/** The lowest likelihood that holds, per category (in the order a hold names its code). */
export const SAFESEARCH_HOLD_AT: ReadonlyArray<
  readonly ["adult" | "violence" | "racy", Likelihood]
> = [
  ["adult", "LIKELY"],
  ["violence", "LIKELY"],
  ["racy", "LIKELY"],
];

/**
 * The categories a verdict reads. `spoof` and `medical` are dropped: they never hold, so a value
 * there that Vision doesn't document can't spoil a verdict.
 */
const annotationSchema = z.object({
  adult: likelihood.optional(),
  violence: likelihood.optional(),
  racy: likelihood.optional(),
});

export type SafeSearchAnnotation = z.infer<typeof annotationSchema>;

/**
 * The verdict for one annotation as Vision sent it (pure, tested). An answer without an
 * annotation, or with a value Vision doesn't document, is no verdict: the caller holds.
 */
export function safeSearchVerdict(raw: unknown): ImageScanVerdict {
  if (raw === null || raw === undefined) throw new ImageScanUnavailable("no_annotation");
  const parsed = annotationSchema.safeParse(raw);
  if (!parsed.success) throw new ImageScanUnavailable("bad_annotation");
  const a: SafeSearchAnnotation = parsed.data;
  for (const [category, at] of SAFESEARCH_HOLD_AT) {
    if (RANK[a[category] ?? "UNKNOWN"] >= RANK[at]) return { outcome: "hold", code: category };
  }
  return { outcome: "clear", code: "clear" };
}

/** The metadata server's token answer: only what is read. */
const tokenSchema = z.object({ access_token: z.string(), expires_in: z.unknown() });

/** Vision's annotate answer: the first response's annotation, or its error. */
const annotateSchema = z.object({
  responses: z
    .array(
      z.object({ safeSearchAnnotation: z.unknown().optional(), error: z.unknown().optional() }),
    )
    .optional(),
});

/** A JSON body, or undefined when it isn't JSON. */
async function jsonBody(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SafeSearchOptions {
  fetch?: FetchLike;
  /** An access token for the Vision API; defaults to the instance metadata server. */
  token?: () => Promise<string>;
  timeoutMs?: number;
}

/** A token from the GCP metadata server, kept until a minute before it expires. */
export function metadataToken(fetchImpl: FetchLike = fetch, timeoutMs = 3000) {
  let cached: { token: string; until: number } | null = null;
  return async (): Promise<string> => {
    if (cached && cached.until > Date.now()) return cached.token;
    let res: Response;
    try {
      res = await fetchImpl(METADATA_TOKEN_URL, {
        headers: { "Metadata-Flavor": "Google" },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ImageScanUnavailable("auth");
    }
    if (!res.ok) throw new ImageScanUnavailable("auth");
    const body = tokenSchema.safeParse(await jsonBody(res));
    if (!body.success) throw new ImageScanUnavailable("auth");
    const ttl = typeof body.data.expires_in === "number" ? body.data.expires_in : 300;
    cached = { token: body.data.access_token, until: Date.now() + Math.max(0, ttl - 60) * 1000 };
    return cached.token;
  };
}

export class SafeSearchProvider implements ImageModerationProvider {
  readonly key = "google-safesearch";
  private readonly fetchImpl: FetchLike;
  private readonly token: () => Promise<string>;
  private readonly timeoutMs: number;

  constructor(opts: SafeSearchOptions = {}) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.token = opts.token ?? metadataToken(this.fetchImpl);
    this.timeoutMs = opts.timeoutMs ?? 8000;
  }

  async scan(image: ImageToScan): Promise<ImageScanVerdict> {
    const bytes = await image.load();
    const token = await this.token();
    let res: Response;
    try {
      res = await this.fetchImpl(SAFESEARCH_ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          requests: [
            {
              image: { content: Buffer.from(bytes).toString("base64") },
              features: [{ type: "SAFE_SEARCH_DETECTION" }],
            },
          ],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new ImageScanUnavailable(
        e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network",
      );
    }
    // Only the status travels: Vision's message could quote the request.
    if (!res.ok) throw new ImageScanUnavailable(`http_${res.status}`);
    const body = annotateSchema.safeParse(await jsonBody(res));
    const first = body.success ? body.data.responses?.[0] : undefined;
    if (!first || first.error) throw new ImageScanUnavailable("refused");
    return safeSearchVerdict(first.safeSearchAnnotation);
  }
}
