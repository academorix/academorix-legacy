/*
 * The Bedrock route gate (CTO ruling 28 Nov, ACA-2523): legal v1.0 stays in force until v2.2 takes
 * effect, and live routing must never disagree with the live legal text. Legal v1.0 names the
 * Claude API (Anthropic, United States) as Academorix AI's only processor; v2.2 adds Amazon
 * Bedrock in Ireland. So Amazon Bedrock may be switched on only when BOTH hold:
 *   - the Region it would run in is eu-west-1 (Ireland), and
 *   - the legal version in force is 2.2 or later.
 *
 * The legal version in force is the server's source of truth for the legal text: `LEGAL_VERSION`
 * in @academorix/domain (requirements.ts). It is the version academies accept, its hashes are the
 * approved `docs/legal/v<version>/SHA256SUMS`, and the website serves the same `docs/legal/v1.0`
 * text (apps/web legal-pin.ts). It changes only with a new owner-approved `docs/legal/vX`, never
 * with a setting, so routing and the text can't drift apart. A blank or malformed value reads as
 * 1.0 (fails closed).
 *
 * Where it applies:
 *   - the Ops provider switch refuses to turn Bedrock on (`provider-switch.ts`
 *     `bedrockRouteProblems`), in every environment;
 *   - the operator console's generic flag write can't set the switch's flags at all
 *     (`switchOnlyWrite`), so the switch is the one door;
 *   - every provider decision in production re-checks it per call (`api.ts` `bedrockAllowed`), so
 *     a flag set any other way still never routes production to Bedrock against the legal text.
 * Pure: no I/O.
 */
import { LEGAL_VERSION } from "@academorix/domain";

import { BEDROCK_REGION } from "./bedrock-policy";

/** The only Region Amazon Bedrock may be switched on in (legal v2.2: Ireland). */
export const BEDROCK_ROUTE_REGION = "eu-west-1";
/** The first legal version that names Amazon Bedrock as a processor. */
export const BEDROCK_LEGAL_FROM = "2.2";
/** What a blank or malformed legal version reads as. */
export const LEGAL_VERSION_FALLBACK = "1.0";

const LEGAL = /^(\d{1,4})\.(\d{1,4})$/;

/** The legal version in force ("major.minor"); blank or malformed → 1.0. */
export function liveLegalVersion(source: string | null | undefined = LEGAL_VERSION): string {
  const v = (source ?? "").trim();
  return LEGAL.test(v) ? v : LEGAL_VERSION_FALLBACK;
}

/** `version` is `min` or later ("major.minor", compared as numbers); malformed is not. */
export function legalVersionAtLeast(version: string | null | undefined, min: string): boolean {
  const v = LEGAL.exec((version ?? "").trim());
  const m = LEGAL.exec(min);
  if (!v || !m) return false;
  const part = (s: string | undefined): number => Number(s ?? "0");
  const vMajor = part(v[1]);
  const mMajor = part(m[1]);
  return vMajor === mMajor ? part(v[2]) >= part(m[2]) : vMajor > mMajor;
}

/** The Region a Bedrock call would run in: the flag's value, or the default when it is empty. */
export const bedrockRegionInEffect = (value: string | null | undefined): string =>
  (value ?? "").trim() || BEDROCK_REGION;

/** Why Bedrock may not be switched on (a stable code each). */
export type BedrockRouteRefusal = "bedrock_region_not_ireland" | "bedrock_legal_first";

/** Why Bedrock may not run in `region` under `legalVersion`, or null when it may. */
export function bedrockRouteRefusal(gate: {
  region: string | null | undefined;
  legalVersion: string | null | undefined;
}): BedrockRouteRefusal | null {
  if (bedrockRegionInEffect(gate.region) !== BEDROCK_ROUTE_REGION)
    return "bedrock_region_not_ireland";
  if (!legalVersionAtLeast(liveLegalVersion(gate.legalVersion), BEDROCK_LEGAL_FROM))
    return "bedrock_legal_first";
  return null;
}

/**
 * The per-call re-check applies in production (an Encore environment name containing "prod",
 * matched as `environmentDefaultProvider` does). Staging, dev, previews, local and `encore test`
 * keep today's behaviour; the switch still refuses to turn Bedrock on there.
 */
export function bedrockRouteGateApplies(encoreEnvName: string | null | undefined): boolean {
  return (encoreEnvName ?? "").trim().toLowerCase().includes("prod");
}

/** Whether a Bedrock route that is otherwise allowed may run in this environment right now. */
export function bedrockRouteOpen(
  encoreEnvName: string | null | undefined,
  gate: { region: string | null | undefined; legalVersion: string | null | undefined },
): boolean {
  return !bedrockRouteGateApplies(encoreEnvName) || bedrockRouteRefusal(gate) === null;
}

export const BEDROCK_ROUTE_REGION_REFUSED =
  "Amazon Bedrock can be switched on in eu-west-1 (Ireland) only: the legal text names no other Bedrock Region";

export const BEDROCK_ROUTE_LEGAL_FIRST = `Amazon Bedrock can't be switched on until legal v${BEDROCK_LEGAL_FROM} is in force: the legal text in force names the Claude API (United States) only`;
