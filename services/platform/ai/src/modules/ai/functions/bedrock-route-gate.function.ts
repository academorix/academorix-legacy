/*
 * The AI route gate (CTO ruling ACA-2523; reshaped by ACA-2616 r3, Idris's rulings of 28 Nov):
 * where each AI provider may process follows the legal text in force, never a setting, so live
 * routing can never disagree with what academies and guardians were told.
 *
 * `LEGAL_AI_ROUTES` is the allow-list, as DATA: legal version → the providers and places that
 * version's approved text names. Legal v1.0 (apps/academorix/docs/src/internal/policies/legal/v1.0, privacy §8 and DPA annex: "Anthropic
 * … Processed in the United States" and "Amazon Bedrock … Processed in the EU (Sweden)") names:
 *   - the Claude API (Anthropic) in the United States: `inference_geo` "us" only, and
 *   - Amazon Bedrock in eu-north-1 (Stockholm) only.
 * Owner scope (28 Nov) gives v1.0.1 the same list, and v1.0.2 (29 Nov, ACA-2753: only the Terms'
 * trial clause and the pilot agreement naming changed; its privacy notice and DPA are the v1.0.1 files
 * byte for byte) the same again. v1.0.3 (2 Dec 2026, ACA-3058: the AI route; the Claude API is the
 * default and Amazon Bedrock the fallback and the only route for athlete data) names the same two
 * places in the same words ("Processed in the United States", "Processed in the EU (Sweden)"), so it
 * gets the same list. v1.0.4 (3 Dec 2026, ACA-3058: only the brand written in Arabic script in the
 * Arabic privacy notice and DPA; every AI line is the v1.0.3 line) gets the same list again, and
 * v1.0.5 (3 Dec 2026, ACA-3137: the owner-signed interim EU hosting; every AI line is the v1.0.3
 * line) gets it too. Nothing
 * else runs under any of them. A later version
 * gets its own entry here only when its approved text is in the repository, and with exactly what
 * that text names (for example a text with "the EU or the US" wording lists those Regions then);
 * until then that version has no entry and every AI call fails closed.
 *
 * The "1.0.5" entry is the version in force (ACA-3137): the owner signed the AI texts on 2 Dec 2026
 * (FIG-88, "I sign the AI texts"; counsel reviews after launch), and v1.0.4 and v1.0.5 keep v1.0.3's
 * AI words (v1.0.5 changes only where academy data is hosted).
 * It moves with LEGAL_VERSION in the same commit (legal-route-order.test.ts).
 *
 * Status of the "1.0.2" entry (CTO ruling 2 Dec, ACA-3034): counsel has not signed the v1.0.2 text
 * yet, so the entry stays INACTIVE. It is there so LEGAL_VERSION has a row (legal-route-order.test.ts)
 * and nothing more: no provider switch, flag or residency rule is changed on the strength of it
 * until counsel signs, and support triage under residency stays refused (fail closed, tested in
 * residency-gate.test.ts). Counsel's sign-off is recorded in the commit that activates it.
 *
 * The legal version in force is the server's one source of truth for the legal text: `LEGAL_VERSION`
 * in @academorix/domain (requirements.ts). It is the version academies accept, its hashes are the
 * approved `apps/academorix/docs/src/internal/policies/legal/v<version>/SHA256SUMS`, and the website serves the same text (today
 * `apps/academorix/docs/src/internal/policies/legal/v1.0.5`, v1.0.4 with the interim EU hosting; apps/academorix/landing
 * legal-pin.ts, packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs). It changes only with a new owner-approved
 * `apps/academorix/docs/src/internal/policies/legal/vX`, never with a flag. Versions are compared IN FULL (major.minor.patch; "1.0" is
 * 1.0.0), never by major.minor: 1.0.1 and 1.0.2 are different versions, and a version with no entry
 * (unknown, future, blank or malformed) has no approved route at all.
 *
 * Where it applies:
 *   - every provider engine is built through it (engine.ts `engineFor`, `assertRouteApproved`), in
 *     every environment, and every provider pick checks it before anything is spent
 *     (api.ts `pickFor`), the cross-provider fallback included (fallback.ts `fallbackProvider`);
 *   - the Ops provider switch refuses to turn Bedrock on in a Region the text does not name
 *     (`provider-switch.ts` `bedrockRouteProblems`), in every environment, and the operator
 *     console's generic flag write can't set the switch's flags at all (`switchOnlyWrite`);
 *   - in production the provider DECISION also reads it (api.ts `bedrockAllowed`), so a Bedrock
 *     flag set on against the text routes to the Claude API instead of failing every call.
 * Pure: no I/O.
 */
import { LEGAL_VERSION, type ErrorCode } from "@academorix/domain";

import { BEDROCK_REGION } from "./bedrock-policy.function";
import type { AiProviderId } from "../../provider/functions/provider-policy.function";

/** One place a provider may process in, as an approved legal text names it. */
export interface ApprovedRoute {
  provider: AiProviderId;
  /** Amazon Bedrock: the AWS Region requests are sent to. The Claude API: its `inference_geo`. */
  location: string;
  /** Where the text says the processing happens, in its own words (the Ops refusal names it). */
  place: string;
}

/** Legal v1.0's AI processors (apps/academorix/docs/src/internal/policies/legal/v1.0 privacy.en.md §8, dpa.en.md annex); v1.0.1 to v1.0.6 name the same places. */
const V1_0_ROUTES: readonly ApprovedRoute[] = [
  { provider: "anthropic", location: "us", place: "the United States" },
  { provider: "bedrock", location: "eu-north-1", place: "the EU (Sweden)" },
];

/**
 * Legal version (full, "major.minor.patch") → the AI routes its approved text names. The ONE
 * allow-list of where Academorix AI may process; a version with no entry runs nothing.
 */
export const LEGAL_AI_ROUTES: Readonly<Record<string, readonly ApprovedRoute[]>> = {
  "1.0.0": V1_0_ROUTES,
  "1.0.1": V1_0_ROUTES,
  "1.0.2": V1_0_ROUTES,
  "1.0.3": V1_0_ROUTES,
  "1.0.4": V1_0_ROUTES,
  "1.0.5": V1_0_ROUTES,
  // v1.0.6 (9 Dec 2026, ACA-4070: the owner-signed Hetzner hosting; P3 keeps every AI line).
  "1.0.6": V1_0_ROUTES,
};

/** A legal version: major.minor or major.minor.patch, digits only. */
const LEGAL = /^(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?$/;

/** The full version "major.minor.patch" ("1.0" is "1.0.0"); null when blank or malformed. */
export function fullLegalVersion(version: string | null | undefined): string | null {
  const m = LEGAL.exec((version ?? "").trim());
  if (!m) return null;
  return [m[1], m[2], m[3]].map((part) => String(Number(part ?? "0"))).join(".");
}

/** The legal version in force, in full; null when the source is blank or malformed. */
export function liveLegalVersion(source: string | null | undefined = LEGAL_VERSION): string | null {
  return fullLegalVersion(source);
}

/** The routes `legalVersion` approves (full compare); none for an unknown or malformed one. */
export function approvedRoutes(
  legalVersion: string | null | undefined,
  table: Readonly<Record<string, readonly ApprovedRoute[]>> = LEGAL_AI_ROUTES,
): readonly ApprovedRoute[] {
  const v = fullLegalVersion(legalVersion);
  return v === null ? [] : (table[v] ?? []);
}

/** Whether `legalVersion` has an entry in the table at all (full compare). */
export function legalVersionKnown(
  legalVersion: string | null | undefined,
  table: Readonly<Record<string, readonly ApprovedRoute[]>> = LEGAL_AI_ROUTES,
): boolean {
  const v = fullLegalVersion(legalVersion);
  return v !== null && table[v] !== undefined;
}

/** The Region a Bedrock call would run in: the flag's value, or the default when it is empty. */
export const bedrockRegionInEffect = (value: string | null | undefined): string =>
  (value ?? "").trim() || BEDROCK_REGION;

/** Where one call would process: a provider and its location (Region or `inference_geo`). */
export interface AiRoute {
  provider: AiProviderId;
  location: string;
}

/** The route of a call: Bedrock's Region in effect, or the Claude API's inference location. */
export const routeOf = (
  provider: AiProviderId,
  bedrockRegion: string | null | undefined,
  inferenceGeo: string,
): AiRoute =>
  provider === "bedrock"
    ? { provider, location: bedrockRegionInEffect(bedrockRegion) }
    : { provider, location: inferenceGeo.trim() };

/** Why a route may not run (a stable code each). */
export type RouteRefusal = "legal_version_unknown" | "route_not_approved";

/** Why `route` may not run under `legalVersion`, or null when its text names it. */
export function routeRefusal(
  route: AiRoute,
  legalVersion: string | null | undefined,
  table: Readonly<Record<string, readonly ApprovedRoute[]>> = LEGAL_AI_ROUTES,
): RouteRefusal | null {
  if (!legalVersionKnown(legalVersion, table)) return "legal_version_unknown";
  const ok = approvedRoutes(legalVersion, table).some(
    (r) => r.provider === route.provider && r.location === route.location,
  );
  return ok ? null : "route_not_approved";
}

const PROVIDER_NAME: Readonly<Record<AiProviderId, string>> = {
  anthropic: "the Claude API",
  bedrock: "Amazon Bedrock",
};

const shownVersion = (legalVersion: string | null | undefined): string =>
  fullLegalVersion(legalVersion) ?? ((legalVersion ?? "").trim().slice(0, 20) || "(none)");

/**
 * The legal switch-order check (CTO ruling 28 Nov, ACA-2623): what is wrong when `legalVersion`
 * (by default `LEGAL_VERSION`, the same source `liveLegalVersion()` reads) names a version with no
 * `LEGAL_AI_ROUTES` row, compared in full ("1.0" is "1.0.0"); null when the row exists. The plain
 * unit test legal-route-order.test.ts fails on it, so moving `LEGAL_VERSION` before adding the
 * row can't pass box-green. It only reports: the gate itself stays fail-closed (`routeRefusal`).
 */
export function legalVersionRouteProblem(
  legalVersion: string | null | undefined = LEGAL_VERSION,
  table: Readonly<Record<string, readonly ApprovedRoute[]>> = LEGAL_AI_ROUTES,
): string | null {
  if (legalVersionKnown(legalVersion, table)) return null;
  const v = shownVersion(legalVersion);
  return `LEGAL_VERSION ${v} has no LEGAL_AI_ROUTES row: add the approved provider/region row for ${v} to LEGAL_AI_ROUTES in the same commit that moves LEGAL_VERSION (ACA-2623 switch-on step)`;
}

/**
 * The places the text names for one provider: "eu-north-1, the EU (Sweden)" for a Bedrock Region,
 * "the United States (inference location us)" for the Claude API.
 */
function placesFor(provider: AiProviderId, routes: readonly ApprovedRoute[]): string {
  const mine = routes.filter((r) => r.provider === provider);
  return mine
    .map((r) =>
      provider === "bedrock"
        ? `${r.location}, ${r.place}`
        : `${r.place} (inference location ${r.location})`,
    )
    .join("; ");
}

/**
 * The refusal of `route` as Ops and the caller see it: a stable code and one clear English
 * sentence naming the legal version and what its text allows. Null when the route may run.
 */
export function routeRefusalOf(
  route: AiRoute,
  legalVersion: string | null | undefined,
  table: Readonly<Record<string, readonly ApprovedRoute[]>> = LEGAL_AI_ROUTES,
): { code: ErrorCode; message: string } | null {
  const refusal = routeRefusal(route, legalVersion, table);
  if (refusal === null) return null;
  const v = shownVersion(legalVersion);
  if (refusal === "legal_version_unknown")
    return {
      code: "ai_route_legal_version_unknown",
      message: `Academorix AI is stopped: legal version ${v} has no approved list of AI providers and Regions (bedrock-route-gate.ts LEGAL_AI_ROUTES), so nothing runs until its list is added`,
    };
  const places = placesFor(route.provider, approvedRoutes(legalVersion, table));
  const allowed = places ? `in ${places} only` : "nowhere";
  const where = route.location.slice(0, 40) || "(none)";
  return route.provider === "bedrock"
    ? {
        code: "ai_bedrock_route_region_refused",
        message: `Amazon Bedrock can't run in ${where}: legal v${v} names ${PROVIDER_NAME.bedrock} ${allowed}`,
      }
    : {
        code: "ai_claude_route_refused",
        message: `The Claude API can't run with inference location ${where}: legal v${v} names ${PROVIDER_NAME.anthropic} ${allowed}`,
      };
}

/**
 * The Bedrock half for the provider DECISION in production (api.ts `bedrockAllowed`): an Encore
 * environment name containing "prod" (case-insensitive, trimmed). Elsewhere the
 * decision keeps Bedrock as chosen and the hard gate (`assertRouteApproved`) refuses the call with
 * the Ops sentence instead, in every environment.
 */
export function bedrockRouteGateApplies(encoreEnvName: string | null | undefined): boolean {
  return (encoreEnvName ?? "").trim().toLowerCase().includes("prod");
}

/** Whether the provider decision may pick Bedrock in this environment right now. */
export function bedrockRouteOpen(
  encoreEnvName: string | null | undefined,
  gate: { region: string | null | undefined; legalVersion: string | null | undefined },
): boolean {
  return (
    !bedrockRouteGateApplies(encoreEnvName) ||
    routeRefusal(routeOf("bedrock", gate.region, ""), gate.legalVersion) === null
  );
}
