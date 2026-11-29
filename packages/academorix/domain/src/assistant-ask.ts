import { z } from "zod";

/*
 * The assistant's question picker (`ask_user`, cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.4),
 * shared by the backend and the apps. The model may ask the person ONE question at a time:
 * pick one, pick several, yes / no, or a short text. Choices are 2 to 6 options the model writes,
 * or records the SERVER lists from what the caller can see (`records`: teams, children, sessions,
 * athletes); the model never writes a record id. An answer is never an approval: writes run only
 * through the server-built approval card.
 */

export const ASK_MODES = ["single", "multiple", "yes_no", "text"] as const;
export type AskMode = (typeof ASK_MODES)[number];

export const ASK_RECORD_KINDS = ["team", "child", "session", "athlete"] as const;
export type AskRecordKind = (typeof ASK_RECORD_KINDS)[number];

/** At most this many asks in one question; a third is a tool error. */
export const ASK_LIMIT_PER_TURN = 2;
/** The longest free-text answer (characters). */
export const ASK_TEXT_MAX = 300;
export const ASK_MIN_OPTIONS = 2;
export const ASK_MAX_OPTIONS = 6;

export const AskOption = z
  .object({
    id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    label: z.string().trim().min(1).max(80),
  })
  .strict();

export const AskUserInput = z
  .object({
    question: z.string().trim().min(3).max(200),
    mode: z.enum(ASK_MODES),
    options: z.array(AskOption).min(ASK_MIN_OPTIONS).max(ASK_MAX_OPTIONS).optional(),
    /** Options are records the server lists from what the caller can see. */
    records: z.enum(ASK_RECORD_KINDS).optional(),
    default: z.union([z.string(), z.array(z.string()).max(ASK_MAX_OPTIONS)]).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const choice = v.mode === "single" || v.mode === "multiple";
    if (choice && !v.options === !v.records)
      ctx.addIssue({
        code: "custom",
        message: "single and multiple need exactly one of options or records",
        path: ["options"],
      });
    if (!choice && (v.options || v.records))
      ctx.addIssue({
        code: "custom",
        message: "yes_no and text take no options or records",
        path: ["options"],
      });
    if (v.options) {
      const ids = v.options.map((o) => o.id);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({ code: "custom", message: "option ids must be unique", path: ["options"] });
    }
    if (v.default !== undefined) {
      const defaults = Array.isArray(v.default) ? v.default : [v.default];
      if (v.mode === "single" && Array.isArray(v.default))
        ctx.addIssue({ code: "custom", message: "single takes one default", path: ["default"] });
      if (v.mode === "yes_no" && !defaults.every((d) => d === "yes" || d === "no"))
        ctx.addIssue({
          code: "custom",
          message: "yes_no defaults are yes or no",
          path: ["default"],
        });
      if (v.mode === "text")
        ctx.addIssue({ code: "custom", message: "text takes no default", path: ["default"] });
      if (v.options && !defaults.every((d) => v.options!.some((o) => o.id === d)))
        ctx.addIssue({
          code: "custom",
          message: "defaults must be option ids",
          path: ["default"],
        });
      if (v.records)
        ctx.addIssue({
          code: "custom",
          message: "record options take no default",
          path: ["default"],
        });
    }
  });
export type AskUserInput = z.infer<typeof AskUserInput>;

/** The option ids of a yes / no question. */
export const YES_NO_OPTIONS = ["yes", "no"] as const;
