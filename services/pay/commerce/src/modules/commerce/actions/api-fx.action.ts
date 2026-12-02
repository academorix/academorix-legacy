import { createHash } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { isIsoDate } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import { backfillFxFor, unconvertedByCurrency } from "../functions/fx-backfill.function";
import { reportingCurrencyOf } from "../services/fx.service";
import { tenantRoot, userActor, writeOp } from "../services/op.service";
import { loadSettings } from "../../settings/functions/settings.function";
import { me, read, staff } from "../services/shared.service";

/*
 * Exchange rates the academy enters (row 2.48, decision D-2) for a currency the ECB does not
 * publish (KWD): units of the reporting currency per 1 unit of the other, in effect from a day.
 * They convert movements in that currency from that day on, and the backfill converts the ones
 * already written. finance.manage only; append-only (a correction is a newer entry).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface FxManualRateWire {
  from: string;
  to: string;
  /** Units of `to` per 1 unit of `from` (major units). */
  rate: number;
  rateDate: string;
  setAt: string;
}

export interface FxRatesWire {
  reportingCurrency: string;
  rates: FxManualRateWire[];
  /** Movements still not converted into the reporting currency, per original currency. */
  unconverted: { currency: string; count: number }[];
}

const CODE = /^[A-Z]{3}$/;

async function ratesView(em: EntityManager): Promise<FxRatesWire> {
  const to = reportingCurrencyOf(await loadSettings(em));
  const rows = await em.execute<
    {
      from_currency: string;
      to_currency: string;
      rate: string;
      rate_date: string;
      created_at: string | Date;
    }[]
  >(
    `SELECT from_currency, to_currency, rate::text AS rate, rate_date::text AS rate_date, created_at
       FROM fx_manual_rates
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      ORDER BY rate_date DESC, id DESC LIMIT 200`,
  );
  return {
    reportingCurrency: to,
    rates: rows.map((r) => ({
      from: r.from_currency,
      to: r.to_currency,
      rate: Number(r.rate),
      rateDate: r.rate_date,
      setAt: new Date(r.created_at).toISOString(),
    })),
    unconverted: await unconvertedByCurrency(em, to),
  };
}

/** `GET /commerce/admin/fx/rates` — entered rates and what is still unconverted. */
export const fxRates = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/fx/rates" },
  async (): Promise<FxRatesWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      return read(a, ratesView);
    }),
);

/**
 * `POST /commerce/admin/fx/rates` — enter a rate from `from` into the reporting currency, in
 * effect from `rateDate` (today or earlier), then convert the movements it now covers.
 */
export const setFxRate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/commerce/admin/fx/rates" },
  async (
    req: Idem & { from: string; rate: number; rateDate: string },
  ): Promise<FxRatesWire & { converted: number }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      const from = req.from?.toUpperCase();
      if (!CODE.test(from ?? ""))
        throw coded.invalidArgument(
          "commerce_currency_is_3_letter_iso",
          "The currency is a 3-letter ISO 4217 code",
        );
      if (!Number.isFinite(req.rate) || req.rate <= 0 || req.rate >= 1e9)
        throw coded.invalidArgument(
          "commerce_rate_is_positive_number",
          "The rate is a positive number",
        );
      const today = new Date().toISOString().slice(0, 10);
      if (!isIsoDate(req.rateDate) || req.rateDate > today)
        throw coded.invalidArgument(
          "commerce_date_is_today_or_earlier_yyyy",
          "The date is today or earlier (YYYY-MM-DD)",
        );
      await writeOp(
        userActor(a),
        { op: "setFxRate", key: req.idempotencyKey, request: { ...req, from } },
        async (tx) => {
          const to = reportingCurrencyOf(await loadSettings(tx.em));
          if (from === to)
            throw coded.invalidArgument(
              "commerce_that_is_already_reporting_currency",
              "That is already the reporting currency",
            );
          await tx.em.execute(
            `INSERT INTO fx_manual_rates
               (tenant_id, from_currency, to_currency, rate, rate_date, set_by_user_id, created_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?::date,
                     ?::uuid, ?)`,
            [from, to, req.rate, req.rateDate, fromPublicId("user", a.userID), tx.now],
          );
          await tx.audit({
            action: "fx.rate_set",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: "fx", label: `${from} → ${to}` },
            changes: [
              { field: "rate", after: req.rate, class: "public" },
              { field: "rateDate", after: req.rateDate, class: "public" },
            ],
          });
          return { ok: true };
        },
      );
      // Hashed: the client key can be 160 chars, and the prefixed backfill key must stay within writeOp's limit.
      const runKey = createHash("sha256").update(req.idempotencyKey).digest("hex");
      const { converted } = await backfillFxFor(a.tenantID, `rate:${runKey}`);
      return { ...(await read(a, ratesView)), converted };
    }),
);
