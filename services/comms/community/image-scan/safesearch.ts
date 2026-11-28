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
 * Policy: hold at POSSIBLE adult content, LIKELY violence, LIKELY racy. Children use this, so the
 * line errs towards a human look; a hold never removes anything. `spoof` and `medical` are not
 * reasons on their own (memes and first-aid photos are normal in an academy).
 */

export const SAFESEARCH_ENDPOINT = "https://eu-vision.googleapis.com/v1/images:annotate";
const METADATA_TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

export type Likelihood =
  | "UNKNOWN"
  | "VERY_UNLIKELY"
  | "UNLIKELY"
  | "POSSIBLE"
  | "LIKELY"
  | "VERY_LIKELY";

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
  ["adult", "POSSIBLE"],
  ["violence", "LIKELY"],
  ["racy", "LIKELY"],
];

export interface SafeSearchAnnotation {
  adult?: Likelihood;
  spoof?: Likelihood;
  medical?: Likelihood;
  violence?: Likelihood;
  racy?: Likelihood;
}

/**
 * The verdict for one annotation (pure, tested). An answer without an annotation, or with a value
 * Vision doesn't document, is no verdict: the caller holds.
 */
export function safeSearchVerdict(a: SafeSearchAnnotation | null | undefined): ImageScanVerdict {
  if (!a) throw new ImageScanUnavailable("no_annotation");
  for (const [category, at] of SAFESEARCH_HOLD_AT) {
    const v = a[category] ?? "UNKNOWN";
    if (!(v in RANK)) throw new ImageScanUnavailable("bad_annotation");
    if (RANK[v] >= RANK[at]) return { outcome: "hold", code: category };
  }
  return { outcome: "clear", code: "clear" };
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
    const body = (await res.json().catch(() => null)) as {
      access_token?: unknown;
      expires_in?: unknown;
    } | null;
    if (!body || typeof body.access_token !== "string") throw new ImageScanUnavailable("auth");
    const ttl = typeof body.expires_in === "number" ? body.expires_in : 300;
    cached = { token: body.access_token, until: Date.now() + Math.max(0, ttl - 60) * 1000 };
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
    const body = (await res.json().catch(() => null)) as {
      responses?: { safeSearchAnnotation?: SafeSearchAnnotation; error?: unknown }[];
    } | null;
    const first = body?.responses?.[0];
    if (!first || first.error) throw new ImageScanUnavailable("refused");
    return safeSearchVerdict(first.safeSearchAnnotation);
  }
}
