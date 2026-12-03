/**
 * The answer of `GET /platform/residency` (ACA-3137 wave h3, CTO 3 Dec 2026): where academy data is
 * served from NOW, for a page that reads it at request time (the landing's /trust, ISR a few minutes).
 * Pure: the action hands in what the cell knows (the running interim entry, its own region, its
 * Encore environment name and the host's region) and gets back status, headers and body.
 *
 * The body is `residencyStatus` (`@academorix/domain` residency-display.ts) and nothing else:
 * `{ active: { key, labelKey, providerRegion, temporary }, paused: [ { key, labelKey } ] }`. No personal
 * data, no tenant data, no hostname. Public and the same for every caller, so it is cacheable:
 * `Cache-Control: public, max-age=300` (five minutes, the page's revalidation window).
 */
import {
  isSelfhostEnvName,
  residencyStatus,
  type DataRegion,
  type InterimRegion,
  type ResidencyStatus,
} from "@academorix/domain";

/** Five minutes: how long a CDN or the page may keep one answer. */
export const RESIDENCY_MAX_AGE_SECONDS = 300;

/** What the cell knows about where it runs. */
export interface ResidencyCell {
  /** The interim entry the cell runs in (`currentInterimRegion()`); null everywhere else. */
  readonly active: InterimRegion | null;
  /** The cell's own data region as it reports it (`currentRegion()`). */
  readonly region: Pick<DataRegion, "id" | "cloudRegion">;
  /** The Encore environment name (`appMeta().environment.name`). */
  readonly envName: string;
  /** `ACADEMORIX_SELFHOST_REGION` as the host set it; undefined when it says nothing. */
  readonly hostRegion?: string | null;
}

/** One served answer. */
export interface ResidencyServed {
  readonly status: 200 | 503;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/**
 * The cell's public residency status. A self-hosted cell off interim hosting cites the region its host
 * says it runs in (production-selfhost in me-south-1 while me-central-1 is impaired), never a region
 * it is not in; `residencyStatus` drops anything that is not a region code.
 */
export function cellResidencyStatus(cell: ResidencyCell): ResidencyStatus {
  const host = cell.hostRegion?.trim().toLowerCase();
  const cloudRegion =
    !cell.active && host && isSelfhostEnvName(cell.envName) ? host : cell.region.cloudRegion;
  return residencyStatus(cell.active, { id: cell.region.id, cloudRegion });
}

/** 200 with the status, public for five minutes. */
export function residencyResponse(cell: ResidencyCell): ResidencyServed {
  return {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${RESIDENCY_MAX_AGE_SECONDS}`,
    },
    body: JSON.stringify(cellResidencyStatus(cell)),
  };
}

/**
 * 503 when the cell can't say where it runs: never cached, no detail. The page then shows its
 * always-true fallback words (never a Gulf region as active).
 */
export function residencyUnavailable(): ResidencyServed {
  return {
    status: 503,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify({ code: "unavailable" }),
  };
}
