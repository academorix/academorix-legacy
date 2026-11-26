import { error, warn } from "encore.dev/log";

import type { ScanProvider, Verdict } from "./scan";

/*
 * Virus scanning on Google Cloud (ACA-2103, piece 1; design approved by the Head of Engineering
 * on 23 Nov 2026).
 *
 * production-gcp and staging-gcp keep uploads in the environment's own GCS bucket and region. The
 * scan service (`academorix-scan`: clamd on Cloud Run, piece 2, deployed through CI) runs in the
 * SAME project and region. The backend never handles the file's bytes: it sends the scanner only
 * which object to scan ({ objectKey, generation }). The scanner's own service account reads that
 * object straight from the bucket (objectViewer on that bucket only), streams it to clamd and
 * answers a verdict. The scanner never writes to any bucket; this service applies the verdict
 * (clean ⇒ downloadable; infected / unscannable ⇒ quarantine) exactly as for every provider.
 *
 * Fail-closed throughout:
 *   - no scanner URL for the environment ⇒ `scan()` throws; the file stays `scanning`, never
 *     downloadable, and the sweeper raises the overdue alert;
 *   - the scanner answering 503 (starting, or signatures older than 24 h), any 5xx, a timeout or
 *     an unknown answer ⇒ no verdict (null): the file stays queued and the sweeper asks again;
 *   - over a clamd limit, encrypted or unreadable ⇒ "unscannable" ⇒ quarantine, never clean.
 * There is no AWS path on Google Cloud: the GuardDuty provider and its ScanAws* secrets are never
 * selected or read here (scan.ts `scanProviderFor`).
 *
 * Calls are authenticated with a Google ID token for the scanner's URL from the metadata server
 * (Encore's Cloud Run service account; the scanner allows run.invoker for that account only). No
 * key or Encore secret exists for it.
 */

/** A scan service endpoint (non-secret). */
export interface GcpScanner {
  /** The scan service's base URL (Cloud Run, IAM required); also the ID token's audience. */
  readonly url: string;
  /** Its region: always the environment's own. */
  readonly region: string;
}

/**
 * Scan services by Encore environment NAME. Exact names only: an unknown name never borrows another
 * environment's scanner or region.
 *
 * Each `url` is the owner's `terraform output -raw scan_url` for that environment, pasted exactly
 * (runbook docs/runbooks/gcp-infra.md §6). Until it is pasted the entry holds a `<…_SCANNER_URL>`
 * placeholder, which is not a scanner URL (`isScannerUrl`): `gcpScannerFor` answers null, so
 * `scanAvailable()` is false and uploads there are refused (`files_scanning_unavailable`,
 * fail-closed). Staging first; production only after the staging EICAR proof passed.
 */
export const GCP_SCANNER_BY_ENV_NAME: Readonly<Record<string, GcpScanner | null>> = {
  "production-gcp": {
    url: "<PRODUCTION_SCANNER_URL>",
    region: "me-central1",
  },
  "staging-gcp": {
    url: "<STAGING_SCANNER_URL>",
    region: "europe-west1",
  },
};

/** The region each GCP environment keeps its uploads in (a scanner must be in the same one). */
export const GCP_REGION_BY_ENV_NAME: Readonly<Record<string, string>> = {
  "production-gcp": "me-central1",
  "staging-gcp": "europe-west1",
};

/**
 * Whether `url` is a scan service URL exactly as Terraform prints it: https, a Cloud Run host of the
 * academorix-scan service (`academorix-scan-<hash>-<region code>.a.run.app` or
 * `academorix-scan-<project number>.<region>.run.app`), and nothing after the host. It is also the
 * ID token's audience, so a trailing slash, path, query, port or credentials are refused rather than
 * fixed up. A placeholder (`<…_SCANNER_URL>`) is not a URL at all.
 */
export function isScannerUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    u.protocol === "https:" &&
    u.port === "" &&
    u.origin === url &&
    u.hostname.startsWith("academorix-scan-") &&
    u.hostname.endsWith(".run.app")
  );
}

/** The scanner for an Encore environment name, or null (not deployed, or not a GCP scan env). */
export function gcpScannerFor(encoreEnvName: string): GcpScanner | null {
  if (!Object.hasOwn(GCP_SCANNER_BY_ENV_NAME, encoreEnvName)) return null;
  const s = GCP_SCANNER_BY_ENV_NAME[encoreEnvName] ?? null;
  // Not filled in yet (a placeholder) or not a scan service URL: no scanner (fail-closed).
  if (s && !isScannerUrl(s.url)) return null;
  // A scanner outside the environment's own region is never used (files never leave the region).
  if (s && s.region !== GCP_REGION_BY_ENV_NAME[encoreEnvName]) return null;
  return s;
}

export const GCP_NOT_CONFIGURED =
  "virus scan not configured on this Google Cloud environment: the scan service (ACA-2103) has no URL here yet; uploads stay scanning (fail-closed)";

/** What the scan service answers on 200. */
export type ScannerResult = "clean" | "infected" | "unscannable";

/**
 * The scan service's answer → a verdict; null = no verdict yet (the file stays queued).
 * Only a 200 with an exact result decides; everything else waits.
 */
export function scannerVerdict(status: number, body: unknown): Verdict | null {
  if (status !== 200) return null;
  const result =
    body && typeof body === "object" ? (body as { result?: unknown }).result : undefined;
  return result === "clean" || result === "infected" || result === "unscannable" ? result : null;
}

/** How long one scan call may take before it counts as "no verdict yet". */
export const GCP_SCAN_TIMEOUT_MS = 90_000;

const METADATA_IDENTITY =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity";

/** A Google ID token for `audience` from the metadata server (Encore's own service account). */
export async function metadataIdToken(
  audience: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${METADATA_IDENTITY}?audience=${encodeURIComponent(audience)}`, {
    headers: { "Metadata-Flavor": "Google" },
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`metadata identity token: HTTP ${res.status}`);
  return (await res.text()).trim();
}

/** What the provider needs (injectable for tests). */
export interface GcpScanDeps {
  fetch: typeof fetch;
  idToken: (audience: string) => Promise<string>;
  /** The object's generation, so the scanner reads exactly the uploaded version; null if unknown. */
  generation: (objectKey: string) => Promise<string | null>;
}

/** clamd on Cloud Run, in the environment's own project and region. */
export function gcpScanProvider(scanner: () => GcpScanner | null, deps: GcpScanDeps): ScanProvider {
  return {
    name: "clamav",
    async scan(objectKey) {
      const s = scanner();
      if (!s) throw new Error(GCP_NOT_CONFIGURED);
      const token = await deps.idToken(s.url);
      const generation = await deps.generation(objectKey);
      let res: Response;
      try {
        res = await deps.fetch(`${s.url.replace(/\/+$/, "")}/scan`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          // Which object only: never the bytes.
          body: JSON.stringify(generation ? { objectKey, generation } : { objectKey }),
          signal: AbortSignal.timeout(GCP_SCAN_TIMEOUT_MS),
        });
      } catch (e) {
        warn("files: scan service did not answer; the file stays queued", {
          error: e instanceof Error ? e.name : "unknown",
        });
        return null;
      }
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      const verdict = scannerVerdict(res.status, body);
      if (!verdict && res.status === 200)
        error("files: scan service answered without a known result; the file stays queued");
      else if (!verdict && res.status !== 503)
        warn("files: scan service answered no verdict; the file stays queued", {
          status: res.status,
        });
      return verdict;
    },
  };
}
