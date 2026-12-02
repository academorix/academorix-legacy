import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Ops > AI > Assistant apps (ACA-2746, kill switch level 5): the form's own checks before a block
 * is sent. The server decides (services/academorix/assistant/src/modules/ai_consent/functions/policy/client-blocks.ts normalises and
 * checks the id again, and checks the operator, the capability, the second factor and the reason);
 * this only spares the operator a round trip for an id the list could never hold.
 */

/** Why a typed client id can't be sent, or null when it can. */
export type ClientIdProblem = "empty" | "short" | "long" | "spaces";

/** The words for each problem. */
export const CLIENT_ID_PROBLEM_KEY: Readonly<Record<ClientIdProblem, AcademorixMessageKey>> = {
  empty: "ops.ai.clients.idEmpty",
  short: "ops.ai.clients.idShort",
  long: "ops.ai.clients.idLong",
  spaces: "ops.ai.clients.idSpaces",
};

/** The id as the list holds it: trimmed and lower case (the server does the same). */
export const normaliseClientId = (raw: string): string => raw.trim().toLowerCase();

/** The first problem with a typed client id (2–512 characters, no spaces or control characters). */
export function clientIdProblem(raw: string): ClientIdProblem | null {
  const id = normaliseClientId(raw);
  if (id === "") return "empty";
  if (/[\s\p{Cc}]/u.test(id)) return "spaces";
  if (id.length < 2) return "short";
  if (id.length > 512) return "long";
  return null;
}

/** The five kill switches, top to bottom, and where each one is turned off. */
export const KILL_SWITCH_LEVELS: readonly {
  id: "platform" | "academy" | "channel" | "grant" | "client";
  labelKey: AcademorixMessageKey;
  whereKey: AcademorixMessageKey;
}[] = [
  {
    id: "platform",
    labelKey: "ops.ai.clients.level.platform",
    whereKey: "ops.ai.clients.where.platform",
  },
  {
    id: "academy",
    labelKey: "ops.ai.clients.level.academy",
    whereKey: "ops.ai.clients.where.academy",
  },
  {
    id: "channel",
    labelKey: "ops.ai.clients.level.channel",
    whereKey: "ops.ai.clients.where.channel",
  },
  { id: "grant", labelKey: "ops.ai.clients.level.grant", whereKey: "ops.ai.clients.where.grant" },
  {
    id: "client",
    labelKey: "ops.ai.clients.level.client",
    whereKey: "ops.ai.clients.where.client",
  },
];
