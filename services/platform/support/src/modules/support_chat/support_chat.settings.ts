// Academorix file contract:
// Purpose: Declares the support.* settings (chat provider, Intercom values, help centre URL, mailbox, operator session bounds) with their validators.
// Boundary: what support_chat.settings declares and nothing the rest of the support_chat module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { defineSettings } from "@academorix/settings";

import { STEP_UP_OPTIONAL_ACTIONS, stepUpActionsProblem } from "../support/actions/step-up-actions";

/*
 * support's settings (spec 049 Definitions File — data and pure validators only, never an Encore
 * primitive; the Settings Service and `pnpm academorix gen settings` import it). Read at runtime through
 * `./settings-read.ts` (the Effective Values for the caller's academy).
 *
 *   support.chat.provider    which support chat the apps load: none, the only choice (operator,
 *                            default none: in-app support only). The outside chat provider was
 *                            declined on 23 Nov 2026 (ACA-2884) and its switches, consent and
 *                            workspace settings left this file; settings migration 5 resets any
 *                            stored value of them to the Registry default
 *   support.helpCentre.url   where help articles live (empty = no Help Centre links)
 *   support.mailbox          where support tickets are e-mailed
 *   support.operator.sessionMaxAgeHours   how long an operator session keeps operator authority
 *   support.operator.idleMinutes          how long it may sit idle before a second factor is asked again
 *                            (identity/operator-session.ts enforces both in the authHandler; the
 *                            bounds here are the safe range, so the policy can't be switched off)
 *   support.operator.stepUpActions        the lower-stakes operator writes that ask for a fresh
 *                            second factor too (R1-108c, ACA-1051; Ops > Step-up policy). Only
 *                            ADDS a step-up: the always-asking writes are fixed in code
 *                            (./step-up-actions.ts, authority.ts)
 */

/** The operator session policy's defaults and safe bounds (one list with identity's reader). */
export const OPERATOR_SESSION_BOUNDS = {
  maxAgeHours: { default: 12, min: 1, max: 24 },
  idleMinutes: { default: 30, min: 5, max: 120 },
} as const;

const within = (v: unknown, b: { min: number; max: number }) =>
  typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max
    ? null
    : `must be a whole number from ${b.min} to ${b.max}`;

const URL_RE = /^https:\/\/[^\s/$.?#].[^\s]*$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default defineSettings("support", {
  "support.chat.provider": {
    type: "enum",
    default: "none",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.support.chat.provider",
      description: "setting.support.chat.provider.description",
    },
    keywords: ["chat", "provider", "support"],
    page: "support",
    group: "chat",
    order: 0,
    ui: {
      options: [{ id: "none", i18n: "setting.option.chatProvider.none" }],
    },
    surfaces: ["console"],
  },
  // Empty by default (ACA-2124): help.academorix.com serves the console until the docs deploy
  // lands, so the apps hide the Help Centre link and article list until ops set an address.
  "support.helpCentre.url": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === "" || URL_RE.test(String(v)) ? null : "must be empty or an https:// address",
    sensitivity: "public",
    i18n: { label: "setting.support.helpCentre.url" },
    keywords: ["help", "articles", "help centre"],
    page: "support",
    group: "help",
    order: 1,
    surfaces: ["console", "mobile"],
  },
  "support.mailbox": {
    type: "string",
    default: "support@academorix.com",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => (EMAIL_RE.test(String(v)) ? null : "must be an e-mail address"),
    sensitivity: "public",
    i18n: { label: "setting.support.mailbox" },
    keywords: ["support", "tickets", "email"],
    page: "support",
    group: "help",
    order: 2,
    surfaces: ["console"],
  },
  "support.operator.sessionMaxAgeHours": {
    type: "integer",
    default: OPERATOR_SESSION_BOUNDS.maxAgeHours.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => within(v, OPERATOR_SESSION_BOUNDS.maxAgeHours),
    sensitivity: "public",
    i18n: {
      label: "setting.support.operator.sessionMaxAgeHours",
      description: "setting.support.operator.sessionMaxAgeHours.description",
    },
    keywords: ["operator", "session", "sign out", "ops"],
    page: "support",
    group: "operators",
    order: 1,
    ui: {
      min: OPERATOR_SESSION_BOUNDS.maxAgeHours.min,
      max: OPERATOR_SESSION_BOUNDS.maxAgeHours.max,
      unit: "setting.unit.hours",
    },
    surfaces: ["console"],
  },
  "support.operator.idleMinutes": {
    type: "integer",
    default: OPERATOR_SESSION_BOUNDS.idleMinutes.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => within(v, OPERATOR_SESSION_BOUNDS.idleMinutes),
    sensitivity: "public",
    i18n: {
      label: "setting.support.operator.idleMinutes",
      description: "setting.support.operator.idleMinutes.description",
    },
    keywords: ["operator", "idle", "lock", "timeout", "ops"],
    page: "support",
    group: "operators",
    order: 2,
    ui: {
      min: OPERATOR_SESSION_BOUNDS.idleMinutes.min,
      max: OPERATOR_SESSION_BOUNDS.idleMinutes.max,
      unit: "setting.unit.minutes",
    },
    surfaces: ["console"],
  },
  "support.operator.stepUpActions": {
    type: "string[]",
    default: [],
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: stepUpActionsProblem,
    sensitivity: "public",
    i18n: {
      label: "setting.support.operator.stepUpActions",
      description: "setting.support.operator.stepUpActions.description",
    },
    keywords: ["operator", "step-up", "second factor", "confirm", "ops"],
    page: "support",
    group: "operators",
    order: 3,
    ui: {
      options: STEP_UP_OPTIONAL_ACTIONS.map((id) => ({
        id,
        i18n: `setting.option.stepUpAction.${id}`,
      })),
    },
    surfaces: ["console"],
  },
});
