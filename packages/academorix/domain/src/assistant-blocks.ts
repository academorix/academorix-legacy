import { z } from "zod";

/*
 * The assistant's answer blocks (docs/plans/ai-assistant-phases-2026-11-11.md §2.6), shared by the
 * backend and the apps. The model never writes HTML or JSX: it may call `show_blocks` once, at the
 * end of its answer, with blocks from this fixed catalogue. Numbers are never typed by the model:
 * a `Ref` points into one of this question's tool results (`call` = the tool name, `path` = where
 * in its result), and the SERVER reads the value from what the tool returned (money in integer
 * minor units). Records are named by their per-question handle (`r1`, `r2`, …), never by an id;
 * the server resolves and re-checks every handle. A block whose reference does not resolve is
 * dropped.
 */

export const BLOCK_KINDS = ["kpi", "trend", "record_list", "timeline", "action"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** The kinds a resolved block can have on the wire (`source` is built by the server only). */
/** What the server sends: the model's kinds, plus `source` and `guide` (an AI guide, guide-plan.ts). */
export const BLOCK_WIRE_KINDS = [...BLOCK_KINDS, "source", "guide"] as const;

export const BLOCK_ACTIONS = ["pay_invoice", "open_record", "studio_proposal"] as const;
export type BlockAction = (typeof BLOCK_ACTIONS)[number];

export const BLOCK_UNITS = ["count", "percent", "minutes", "money"] as const;
export const BLOCK_CHARTS = ["line", "area", "bar"] as const;

export const MAX_BLOCKS = 6;
export const MAX_BLOCK_ITEMS = 8;
export const MAX_SERIES_POINTS = 24;

/** A value in one of this question's tool results: the tool's name and a path into its result. */
export const BlockRef = z
  .object({
    call: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
    path: z.string().regex(/^[A-Za-z0-9_.[\]]{1,120}$/),
  })
  .strict();
export type BlockRef = z.infer<typeof BlockRef>;

/** A record handle given to the model in this question (`r1` … `r999`). */
export const RecordHandle = z.string().regex(/^r\d{1,3}$/);

export const BlockInput = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("kpi"),
      label: z.string().trim().min(1).max(40),
      value: BlockRef,
      unit: z.enum(BLOCK_UNITS).optional(),
      delta: BlockRef.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("trend"),
      label: z.string().trim().min(1).max(40),
      series: BlockRef,
      chart: z.enum(BLOCK_CHARTS),
    })
    .strict(),
  z
    .object({
      kind: z.literal("record_list"),
      title: z.string().trim().min(1).max(60),
      items: z.array(RecordHandle).min(1).max(MAX_BLOCK_ITEMS),
    })
    .strict(),
  z
    .object({
      kind: z.literal("timeline"),
      title: z.string().trim().min(1).max(60),
      items: BlockRef,
    })
    .strict(),
  z
    .object({
      kind: z.literal("action"),
      action: z.enum(BLOCK_ACTIONS),
      record: RecordHandle,
      instruction: z.string().trim().min(1).max(500).optional(),
    })
    .strict(),
]);
export type BlockInput = z.infer<typeof BlockInput>;

/** What the model passes to `show_blocks`. */
export const ShowBlocksInput = z
  .object({ blocks: z.array(BlockInput).min(1).max(MAX_BLOCKS) })
  .strict();
export type ShowBlocksInput = z.infer<typeof ShowBlocksInput>;
