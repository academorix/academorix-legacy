import { amountToMinor, parseOpeningBalances } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { activity } from "~encore/clients";

import { guard, coded } from "../../lib/errors";
import { issueInvoice, money } from "./billing";
import { MembershipRow } from "./entities";
import { resolveIssuer } from "./issuer";
import { loadNames } from "./names";
import { userActor, writeOp } from "./op";
import { loadSettings } from "./settings";
import { holds, me, read, staff, today } from "./shared";
import { grantCredit } from "./wallet";
import type { Money } from "./wire";

/*
 * Opening balances (row 2.29): Finance › Invoices › Import balances. An academy moving from
 * another system uploads what each family owes (or is owed) per athlete. The dry run returns
 * the per-row report; the commit posts every valid row in ONE transaction — a positive amount
 * is an unpaid "Opening balance" invoice (no VAT, no e-invoice), a negative one is wallet
 * credit for the athlete's payer. The other side of both is the `opening_balances` equity
 * account. Athletes and families are imported by people's athlete import; this is the money.
 */

const MAX_CSV_BYTES = 1_000_000;

interface ImportOpeningBalancesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
}

export interface OpeningBalanceRowWire {
  line: number;
  raw: Record<string, string>;
  athleteId: string | null;
  athleteName: string | null;
  /** Positive = owed to the academy (invoice); negative = owed to the family (wallet credit). */
  amount: Money | null;
  kind: "invoice" | "credit" | null;
  dueOn: string | null;
  errors: { code: string; message: string }[];
}

export interface OpeningBalancesResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: OpeningBalanceRowWire[];
  /** Posted on a commit (0 on a dry run). */
  invoices: number;
  credits: number;
}

/** `POST /commerce/admin/opening-balances/import` — dry run = report only (finance.manage). */
export const importOpeningBalances = api(
  { expose: true, auth: true, method: "POST", path: "/commerce/admin/opening-balances/import" },
  async (req: ImportOpeningBalancesRequest): Promise<OpeningBalancesResultWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      if ((req.csv ?? "").length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "commerce_file_is_too_large_1_mb",
          "the file is too large (1 MB max)",
        );
      const file = parseOpeningBalances(req.csv ?? "", today());
      const empty = { dryRun: req.dryRun, invoices: 0, credits: 0 };
      if (file.fileErrors.length)
        return {
          ...empty,
          total: 0,
          valid: 0,
          invalid: 0,
          fileErrors: file.fileErrors,
          ignoredColumns: file.ignoredColumns,
          rows: [],
        };

      // Display ids (ATH-000123) → public ids; public ids (ath_…) pass through.
      const refs = file.rows.flatMap((r) => (r.athleteRef ? [r.athleteRef] : []));
      const displayIds = refs.filter((r) => r.startsWith("ATH-"));
      const byDisplay = new Map(
        displayIds.length
          ? (await activity.lookupRecordRefs({ displayIds })).refs.map((r) => [
              r.displayId,
              r.publicId,
            ])
          : [],
      );
      const idOf = (ref: string | null) =>
        !ref ? null : ref.startsWith("ATH-") ? (byDisplay.get(ref) ?? null) : ref;
      const athleteIds = [...new Set(file.rows.map((r) => idOf(r.athleteRef)).filter(Boolean))];
      const names = await loadNames(athleteIds, []);
      const memberships = athleteIds.length
        ? await read(a, (em) =>
            em.find(
              MembershipRow,
              { athleteId: { $in: athleteIds as never[] }, status: { $ne: "cancelled" } },
              { filters: { scope: false }, orderBy: { createdAt: "desc" } },
            ),
          )
        : [];
      const settings = await read(a, (em) => loadSettings(em));
      const issuers = new Map<string, Awaited<ReturnType<typeof resolveIssuer>>>();

      const rows: (OpeningBalanceRowWire & {
        post?: { payerUserId: string; scopeId: string; minor: number; note: string | null };
      })[] = [];
      for (const r of file.rows) {
        const errors = [...r.errors];
        const athleteId = idOf(r.athleteRef);
        const athlete = athleteId ? names.athlete(athleteId) : undefined;
        if (r.athleteRef && !athlete)
          errors.push({ code: "import.notFound", message: "No athlete with this id" });
        const membership = athlete ? memberships.find((m) => m.athleteId === athlete.id) : null;
        const scopeId = membership?.scopeId ?? athlete?.scopeId ?? null;
        let issuer = scopeId ? issuers.get(scopeId) : undefined;
        if (scopeId && !issuer) {
          issuer = await resolveIssuer(userActor(a), scopeId, settings.currency);
          issuers.set(scopeId, issuer);
        }
        // Outside the caller's finance scope reads as not found (no existence leak).
        if (athlete && issuer && !holds(a, "finance.manage", issuer.scopePath))
          errors.push({ code: "import.notFound", message: "No athlete with this id" });
        const payerUserId = membership?.payerUserId ?? athlete?.payerUserId ?? null;
        if (athlete && !payerUserId)
          errors.push({ code: "import.payer", message: "This athlete has no payer yet" });
        const minor = r.amount && issuer ? amountToMinor(r.amount, issuer.currency) : null;
        if (r.amount && issuer && minor === null)
          errors.push({
            code: "import.amount",
            message: `Too many decimals for ${issuer.currency}`,
          });
        const ok = !errors.length && minor !== null && payerUserId && scopeId;
        rows.push({
          line: r.line,
          raw: r.raw,
          athleteId: athlete?.id ?? null,
          athleteName: athlete?.name ?? null,
          amount: minor !== null && issuer ? money(minor, issuer.currency) : null,
          kind: minor === null ? null : minor > 0 ? "invoice" : "credit",
          dueOn: minor !== null && minor > 0 ? (r.dueOn ?? today()) : null,
          errors,
          ...(ok ? { post: { payerUserId, scopeId, minor, note: r.note } } : {}),
        });
      }
      const valid = rows.filter((r) => r.post).length;
      const report = {
        total: rows.length,
        valid,
        invalid: rows.length - valid,
        fileErrors: [] as string[],
        ignoredColumns: file.ignoredColumns,
        rows: rows.map(({ post: _post, ...w }) => w),
      };
      if (req.dryRun) return { ...empty, ...report };
      if (!valid)
        throw coded.failedPrecondition(
          "commerce_no_valid_rows_to_import",
          "No valid rows to import",
        );

      const posted = await writeOp(
        userActor(a),
        { op: "importOpeningBalances", key: req.idempotencyKey, request: req },
        async (tx) => {
          let invoices = 0;
          let credits = 0;
          for (const r of rows) {
            if (!r.post) continue;
            const issuer = issuers.get(r.post.scopeId)!;
            const description = r.post.note
              ? `Opening balance — ${r.post.note}`
              : "Opening balance";
            if (r.post.minor > 0) {
              await issueInvoice(tx, {
                issuer,
                scopeId: issuer.scopeId,
                payerUserId: r.post.payerUserId,
                athleteId: r.athleteId,
                membershipId: null,
                orderId: null,
                settings: await loadSettings(tx.em),
                dueOn: r.dueOn!,
                notes: null,
                lines: [{ description, quantity: 1, unitMinor: r.post.minor, discountMinor: 0 }],
                openingBalance: true,
              });
              invoices++;
            } else {
              await grantCredit(tx, {
                payerUserId: r.post.payerUserId,
                amountMinor: -r.post.minor,
                currency: issuer.currency,
                source: "manual_adjustment",
                reason: description,
                expiresOn: null,
                from: "opening_balances",
              });
              credits++;
            }
          }
          return { invoices, credits };
        },
      );
      return { dryRun: false, ...report, ...posted };
    }),
);
