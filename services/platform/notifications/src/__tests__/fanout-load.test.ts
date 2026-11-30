import { loadavg } from "node:os";
import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { notifications, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import { getOrm } from "../database/orm";

/*
 * Load test of the batched emergency fan-out (option b): time to the first and to the last recipient at 500 and 5,000
 * safeguarding alerts, sent 500 per call as care/safety hands them off. The targets are written
 * in cbc6fc6270:docs/plans/emergency-fanout-option-b-2026-11-17.md before the first run. Runs only with
 * FANOUT_LOAD=1 (`FANOUT_LOAD=1 lane-test platform/notifications fanout-load`), never in the
 * normal suite. Fake recipients with no address or device: nothing is sent to a provider.
 */

const TARGET_MS = { 500: 15_000, 5000: 150_000 } as const;
const FIRST_TARGET_MS = 3_000;
const POLL_MS = 50;
const PER_CALL = 500;

const intent = (key: string, recipientUserId: string) => ({
  category: "safeguarding",
  kind: "emergency_alert",
  dedupeKey: key,
  recipientUserId,
  title: "Emergency at the academy",
  body: "Follow the instructions from your coach.",
  data: {},
  createdAt: "2026-11-17T09:00:00.000Z",
});

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  return { tenantId: t.tenantId, owner };
}

async function inboxRows(tenantId: string): Promise<number> {
  const rows = (await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(`SELECT count(*)::int AS n FROM notifications`),
  )) as { n: number }[];
  return rows[0]?.n ?? 0;
}

/** On only for FANOUT_LOAD=1 (or "true"): "0", "false" or empty keep it off. */
const LOAD_ON = ["1", "true"].includes((process.env.FANOUT_LOAD ?? "").trim().toLowerCase());

describe.skipIf(!LOAD_ON)("emergency fan-out load (option b)", () => {
  for (const size of [500, 5000] as const) {
    it(`${size} recipients reach the first within ${FIRST_TARGET_MS / 1000} s and the last within ${TARGET_MS[size] / 1000} s`, async () => {
      const { tenantId, owner } = await academy(`load${size}`);
      const people = Array.from({ length: size }, () => newPublicId("user"));
      const send = (at: number) =>
        notifications.emitIntents(
          {
            intents: people
              .slice(at, at + PER_CALL)
              .map((u, i) => intent(`alert-${at + i}`, u)) as never,
          },
          { authData: owner },
        );
      // Rows the academy already had (none today; counted so a setup notice could never pass for one).
      const before = await inboxRows(tenantId);
      const started = performance.now();
      const calls: number[] = [];
      let delivered = 0;
      // The first call starts without being awaited; the inbox is polled until its first row shows,
      // and no longer than the call itself runs (a refused call ends the polling, its error below).
      let pending: ReturnType<typeof send> | null = send(0);
      let settled = false;
      void pending.then(
        () => (settled = true),
        () => (settled = true),
      );
      let firstMs = -1;
      while (firstMs < 0) {
        if ((await inboxRows(tenantId)) > before) firstMs = Math.round(performance.now() - started);
        else if (settled) break;
        else await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      for (let at = 0; at < size; at += PER_CALL) {
        const from = at === 0 ? started : performance.now();
        const r = await (at === 0 ? pending! : send(at));
        pending = null;
        delivered += r.delivered;
        calls.push(Math.round(performance.now() - from));
      }
      const total = Math.round(performance.now() - started);
      // One line for the hand-over: the numbers only, no ids. Written to stderr as well, so the
      // runner shows it even when it hides console output of a passing test.
      const line = `fanout-load size=${size} firstMs=${firstMs} totalMs=${total} callsMs=${calls.join(",")} load=${loadavg()[0]!.toFixed(1)}`;
      console.info(line);
      process.stderr.write(`${line}\n`);
      expect(delivered).toBe(size);
      // The plan's "last recipient": every inbox row written and every send dispatched, not only the
      // count the calls return (follow-up 15). No delivery of the request is left waiting or claimed.
      expect(await inboxRows(tenantId)).toBe(before + size);
      const waiting = (await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.execute(
          `SELECT count(*)::int AS n FROM deliveries WHERE status IN ('queued', 'sending')`,
        ),
      )) as { n: number }[];
      expect(waiting[0]?.n ?? 0).toBe(0);
      expect(firstMs).toBeGreaterThanOrEqual(0);
      expect(firstMs).toBeLessThanOrEqual(FIRST_TARGET_MS);
      expect(total).toBeLessThanOrEqual(TARGET_MS[size]);
    }, 900_000);
  }
});
