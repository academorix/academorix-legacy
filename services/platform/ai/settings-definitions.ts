import { DEFAULT_AI_MEMBER_CAP, MAX_AI_MEMBER_CAP } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * ai's settings (spec 049 Definitions File: data and pure validators only, never an Encore
 * primitive; the Settings Service's registry and `pnpm settings:gen` import it).
 *
 * `ai.credits.memberCap` (ADR 0038 §6): AI credits each member may use per calendar month in this
 * academy, 0 = no member cap. Read by the engine's credit gate only while
 * `ai.credits.tokenPriced` is on; an owner can set a different cap for one member
 * (`PUT /ai/credits/member-caps/:userId`). Top-ups never lift it.
 */

export const MEMBER_CAP_KEY = "ai.credits.memberCap";

export const memberCapError = (v: unknown): string | null =>
  Number.isInteger(v) && Number(v) >= 0 && Number(v) <= MAX_AI_MEMBER_CAP
    ? null
    : `Choose a whole number from 0 to ${MAX_AI_MEMBER_CAP}`;

export default defineSettings("ai", {
  [MEMBER_CAP_KEY]: {
    type: "integer",
    default: DEFAULT_AI_MEMBER_CAP,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: memberCapError,
    sensitivity: "public",
    i18n: {
      label: "setting.ai.credits.memberCap",
      description: "setting.ai.credits.memberCap.description",
    },
    keywords: ["ai", "credits", "cap", "limit", "member"],
    page: "billing",
    group: "credits",
    order: 4,
    ui: { control: "number", min: 0, max: MAX_AI_MEMBER_CAP, unit: "setting.unit.credits" },
    surfaces: ["console"],
  },
});
