import { notify } from "@/components/platform/notify";
import type { useT } from "@/components/i18n/i18n";

import type { ConfirmSpec } from "./types";

type Translate = ReturnType<typeof useT>;

/** What a bulk run did: rows changed, rows the server refused, rows the action does not apply to. */
export interface BulkOutcome {
  done: number;
  failed: number;
  skipped: number;
}

/**
 * Run a per-row write over a selection, one row at a time (each call goes through its `use*`
 * mutation hook, so it carries its own idempotency key and invalidates its queries), then show one
 * summary toast: how many changed, the first refusal (an `ApiError` worded as usual) and how many
 * were skipped because the action does not apply to them. `applies` mirrors the row action's own
 * availability (the server's `can.*` answer, a status), never a permission recomputed here.
 */
export async function runBulk<T>(
  t: Translate,
  rows: readonly T[],
  write: (row: T) => Promise<unknown>,
  opts: { applies?: (row: T) => boolean; done?: (count: number) => string } = {},
): Promise<BulkOutcome> {
  const eligible = opts.applies ? rows.filter(opts.applies) : rows;
  const skipped = rows.length - eligible.length;
  if (eligible.length === 0) {
    notify.warning(t("console.bulk.result.none"));
    return { done: 0, failed: 0, skipped };
  }
  let done = 0;
  let failed = 0;
  let first: unknown = null;
  for (const row of eligible) {
    try {
      await write(row);
      done += 1;
    } catch (e) {
      failed += 1;
      first ??= e;
    }
  }
  if (done > 0)
    notify.success(
      opts.done ? opts.done(done) : t("console.bulk.result.done", { count: done }),
      skipped > 0 ? { description: t("console.bulk.result.skipped", { count: skipped }) } : {},
    );
  if (failed > 0)
    notify.apiError(first, {
      description: t("console.bulk.result.failed", { count: failed }),
    });
  return { done, failed, skipped };
}

/**
 * The confirm dialog for a bulk action: "<action> — N selected", a body saying rows the action
 * does not apply to are skipped, and (for a destructive action) that it can't be undone.
 * Title and label stay plain text (ConfirmSpec takes nodes since ACA-3020), so the same spec is
 * also an action's `confirm` (ActionConfirmText) for the bulk actions that use it.
 */
export function bulkConfirm(
  t: Translate,
  action: string,
  count: number,
  tone: "danger" | "default" = "default",
): ConfirmSpec & { title: string; confirmLabel: string } {
  return {
    title: t("console.bulk.confirm.title", { action, count }),
    body: tone === "danger" ? t("console.bulk.confirm.bodyDanger") : t("console.bulk.confirm.body"),
    confirmLabel: action,
    tone,
  };
}
