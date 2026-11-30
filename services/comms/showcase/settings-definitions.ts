import { defineSettings } from "@academorix/settings";

/*
 * Showcase's settings (spec 049; spec 059 requirement 5.7): the render allowance and how many
 * renders run at once for one academy are settings, never constants in code. Platform scope only
 * (Ops) until the plans price Showcase (SC-1): rendering never stops at the allowance; owners and
 * admins are told at 80% and at 100%, and a failed render is never counted.
 */

export const DEFAULT_MONTHLY_RENDERS = 60;
export const MONTHLY_RENDERS_RANGE = { min: 0, max: 10_000 } as const;
export const DEFAULT_RENDER_CONCURRENCY = 2;
export const RENDER_CONCURRENCY_RANGE = { min: 1, max: 8 } as const;

export default defineSettings("showcase", {
  "showcase.render.monthlyAllowance": {
    type: "integer",
    default: DEFAULT_MONTHLY_RENDERS,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= MONTHLY_RENDERS_RANGE.min &&
      Number(v) <= MONTHLY_RENDERS_RANGE.max
        ? null
        : "Choose 0 to 10,000 renders",
    sensitivity: "public",
    i18n: {
      label: "setting.showcase.render.monthlyAllowance",
      description: "setting.showcase.render.monthlyAllowance.description",
    },
    keywords: ["showcase", "render", "allowance", "month", "limit"],
    page: "platform",
    group: "showcase",
    order: 1,
    ui: { min: MONTHLY_RENDERS_RANGE.min, max: MONTHLY_RENDERS_RANGE.max },
    surfaces: ["console"],
  },
  "showcase.render.concurrency": {
    type: "integer",
    default: DEFAULT_RENDER_CONCURRENCY,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= RENDER_CONCURRENCY_RANGE.min &&
      Number(v) <= RENDER_CONCURRENCY_RANGE.max
        ? null
        : "Choose 1 to 8 renders at a time",
    sensitivity: "public",
    i18n: {
      label: "setting.showcase.render.concurrency",
      description: "setting.showcase.render.concurrency.description",
    },
    keywords: ["showcase", "render", "queue", "at a time"],
    page: "platform",
    group: "showcase",
    order: 2,
    ui: { min: RENDER_CONCURRENCY_RANGE.min, max: RENDER_CONCURRENCY_RANGE.max },
    surfaces: ["console"],
  },
});
