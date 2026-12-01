import { useMemo, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import { ImportDrawer, type ImportCheck, type ImportCommitResult } from "./import-drawer";
import { importKeys, type ImportKeyOptions } from "./import-route-model";

/*
 * ImportRoute: one declaration per CSV import over the ImportDrawer. The route owns the hook that
 * writes (`write`: a dry run or the real call) and the spec says the rest: the words' base key,
 * the columns, the limits, and how a write's answer becomes a check report or a commit result.
 */

export interface ImportWriteArgs {
  csv: string;
  dryRun: boolean;
  idempotencyKey?: string;
}

type Say = (key: string, params?: Record<string, unknown>) => string;
type Translate = ReturnType<typeof useT>;

export interface ImportSpec<R> extends ImportKeyOptions {
  /** Base of the import's message keys, e.g. "console.teams.import". */
  base: string;
  columns: readonly string[];
  required: readonly string[];
  maxRows: number;
  template: { filename: string; csv: string };
  /** The dry run's answer as a report. */
  check(result: R, t: Translate): ImportCheck;
  /** The commit's answer as the counts to show. */
  commit(result: R): ImportCommitResult;
  /** Put the count in front of the will-create / will-skip sentences. */
  counted?: boolean;
  allOrNothing?: boolean;
  stepInUrl?: boolean;
  /** Message key of the created count's label when "Created" is the wrong word. */
  createdLabel?: string;
}

/** What a write hook's `mutateAsync` answers: the `R` of an import's spec. */
export type ImportResult<H extends () => { mutateAsync: (...args: never[]) => Promise<unknown> }> =
  Awaited<ReturnType<ReturnType<H>["mutateAsync"]>>;

export interface ImportRouteProps<R> {
  spec: ImportSpec<R>;
  write(args: ImportWriteArgs): Promise<R>;
  confirmExtra?: ReactNode;
  followUp?: ReactNode;
  /** Under the first step (the drawer's `uploadExtra`). */
  uploadExtra?: ReactNode;
  /** The last step waits for the person (the drawer's `holdComplete`). */
  holdComplete?: boolean;
}

export function ImportRoute<R>({
  spec,
  write,
  confirmExtra,
  followUp,
  uploadExtra,
  holdComplete,
}: ImportRouteProps<R>) {
  const t = useT();
  const k = importKeys(spec.base, spec);
  const tt = t as Say;

  const fields = useMemo(
    () =>
      spec.columns.map((key) => ({
        key,
        label: (t as Say)(importKeys(spec.base).field(key)),
        required: spec.required.includes(key),
      })),
    [t, spec],
  );
  const count = (key: string) => (n: number) =>
    spec.counted ? `${n} ${tt(key, { count: n })}` : tt(key, { count: n });

  return (
    <ImportDrawer
      allOrNothing={spec.allOrNothing}
      stepInUrl={spec.stepInUrl}
      check={async (csv) => spec.check(await write({ csv, dryRun: true }), t)}
      commit={async (csv, idempotencyKey) =>
        spec.commit(await write({ csv, dryRun: false, idempotencyKey }))
      }
      confirmExtra={confirmExtra}
      copy={{
        willCreate: count(k.willCreate),
        willSkip: count(k.willSkip),
        imported: (n) => tt(k.imported, { count: n }),
        confirmNote: tt(k.confirmNote),
      }}
      createdLabel={spec.createdLabel ? tt(spec.createdLabel) : undefined}
      description={tt(k.description)}
      fields={fields}
      followUp={followUp}
      holdComplete={holdComplete}
      maxRows={spec.maxRows}
      next={tt(k.next)}
      template={spec.template}
      title={tt(k.title)}
      uploadExtra={uploadExtra}
    />
  );
}
