import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";

import { cluster } from "../../lib/cache-cluster";
import { refusedRaw, type RateLimitKey, type RateLimitRule } from "../../lib/rate-limit";
import { recordSystemAudit } from "./audit-publish";
import { calendarReturnUrl, tokenKeyring, type Provider } from "./config";
import { openChannel, runSync, schedulingSink, sealTokens, type BusySink } from "./core";
import { CalendarConnectionRow } from "./entities";
import { getOrm } from "./orm";
import { exchangeCode } from "./providers";

/*
 * The PUBLIC OAuth callbacks (Google, Microsoft): the provider redirects the browser here after
 * consent. State is consumed once, the code is exchanged server-side, tokens are sealed, a first
 * sync and a push channel are opened, and the browser is sent (302) to the target `connectCalendar`
 * stored. They stay by hand: raw, unauthenticated endpoints (the generator writes typed ones).
 */

/** Public OAuth callback counters (hashed client address, see lib/rate-limit.ts). */
export const publicLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "calendar-sync/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

export interface CalendarCallbackOutcome {
  status: 302 | 400;
  location: string | null;
  outcome: "connected" | "failed" | "invalid";
}

/** The callback's logic (exported for tests with recorded provider responses). */
export async function handleCalendarCallback(
  p: Provider,
  q: { code?: string | null; state?: string | null; error?: string | null },
  sink: BusySink = schedulingSink,
): Promise<CalendarCallbackOutcome> {
  const state = q.state ?? "";
  if (!state || state.length > 200) return { status: 400, location: null, outcome: "invalid" };
  const hash = sha256Hex(state);
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<
      {
        tenant_id: string;
        connection_id: string;
        user_id: string;
        verifier_key_id: string;
        verifier_blob: string;
        return_to: string;
      }[]
    >(
      `UPDATE calendar_oauth_states SET completed_at = now()
        WHERE state_hash = ? AND provider = ? AND completed_at IS NULL AND expires_at > now()
        RETURNING tenant_id::text, connection_id::text, user_id::text, verifier_key_id, verifier_blob,
                  return_to`,
      [hash, p],
    ),
  );
  const s = rows[0];
  if (!s) return { status: 400, location: null, outcome: "invalid" };
  // The stored target was checked against the allow-list at connect (and by the column's CHECK).
  const base = calendarReturnUrl(s.return_to === "console" ? "console" : "app");
  if (!base) return { status: 400, location: null, outcome: "invalid" };
  const back = (err?: string) =>
    `${base}?provider=${p}&state=${encodeURIComponent(state)}${err ? `&error=${encodeURIComponent(err)}` : ""}`;
  const finish = (o: string) =>
    withGlobal(orm, (em) =>
      em.execute("UPDATE calendar_oauth_states SET outcome = ? WHERE state_hash = ?", [o, hash]),
    );
  if (q.error || !q.code) {
    await finish("failed");
    return { status: 302, location: back(q.error ?? "cancelled"), outcome: "failed" };
  }
  const tenantId = toPublicId("tenant", s.tenant_id);
  const connectionId = toPublicId("calendarLink", s.connection_id);
  try {
    const verifier = tokenKeyring().open(
      { keyId: s.verifier_key_id, blob: s.verifier_blob },
      `calendar-verifier:${hash}`,
    );
    const tokens = await exchangeCode(p, q.code, verifier);
    const now = new Date();
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const c = await em.findOneOrFail(CalendarConnectionRow, { id: connectionId as never });
      Object.assign(c, sealTokens(connectionId, tokens), {
        status: "connected",
        statusReason: null,
        syncToken: null,
        updatedAt: now,
      });
      await em.flush();
    });
    await finish("connected");
    await recordSystemAudit(tenantId, "Calendar OAuth callback", {
      action: "calendar_connection.connected",
      scopePath: "root",
      target: { type: "calendar_connection", id: connectionId, label: p },
    });
    try {
      await runSync(tenantId, connectionId, sink);
      await openChannel(tenantId, connectionId);
    } catch (e) {
      warn("calendar first sync / channel deferred", {
        connectionId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
    return { status: 302, location: back(), outcome: "connected" };
  } catch (e) {
    await finish("failed");
    warn("calendar connect failed", {
      connectionId,
      error: e instanceof Error ? e.name : "unknown",
    });
    return { status: 302, location: back("connect_failed"), outcome: "failed" };
  }
}

/** OAuth callbacks per network (L.6): a person needs one or two; a state guesser is stopped. */
export const CALLBACK_RULE: RateLimitRule = {
  bucket: "calendar-callback-ip",
  max: 30,
  windowMs: 10 * 60_000,
};

function callbackEndpoint(p: Provider) {
  return async (req: { url?: string; headers: IncomingHttpHeaders }, resp: ServerResponse) => {
    if (await refusedRaw(publicLimits, CALLBACK_RULE, req.headers, resp)) return;
    const url = new URL(req.url ?? "/", "http://callback.local");
    let r: CalendarCallbackOutcome;
    try {
      r = await handleCalendarCallback(p, {
        code: url.searchParams.get("code"),
        state: url.searchParams.get("state"),
        error: url.searchParams.get("error"),
      });
    } catch {
      r = { status: 400, location: null, outcome: "invalid" };
    }
    resp.setHeader("cache-control", "no-store");
    if (r.location) {
      resp.statusCode = 302;
      resp.setHeader("location", r.location);
      resp.end();
    } else {
      resp.statusCode = 400;
      resp.setHeader("content-type", "text/plain; charset=utf-8");
      resp.end("This calendar link has expired. Start again from Academorix.");
    }
  };
}

/** PUBLIC by necessity: Google redirects the browser here after consent. */
export const googleCallback = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/integrations/calendar/google/callback",
    sensitive: true,
  },
  async (req, resp) => callbackEndpoint("google")(req, resp),
);

/** PUBLIC by necessity: Microsoft redirects the browser here after consent. */
export const microsoftCallback = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/integrations/calendar/microsoft/callback",
    sensitive: true,
  },
  async (req, resp) => callbackEndpoint("microsoft")(req, resp),
);
