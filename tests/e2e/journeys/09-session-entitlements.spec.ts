import { expect, request, test } from "@playwright/test";

import {
  LiveApi,
  apiAs,
  asArray,
  asNumber,
  asString,
  dig,
  expectOk,
  type Json,
  type JsonObject,
  type Session,
} from "../support/live/api";
import { API_URL, demoPassword, isLocalApi } from "../support/live/env";
import { ELITE, app, staff } from "../support/live/personas";

/*
 * J9 — spec 058 session entitlements end to end (AC-01, AC-04, AC-05, AC-07, AC-09, AC-10, AC-14):
 *
 *   book     the owner opens a session for booking and gives the child 2 units (a reason, audited);
 *            the parent sees what pays before confirming (AC-10) and books: 1 unit reserved (AC-04)
 *   attend   the register is submitted with the child present: the reservation is consumed once,
 *            even when the same register is saved again (AC-09)
 *   correct  the head of the session corrects the mark to absent with a reason: the consumption is
 *            reversed by a compensating entry, then the locked no-show rule applies (AC-14, AC-07)
 *   refund   a second booking on another session is called off by the academy: the unit comes back
 *            once (AC-05) and the family wallet shows it
 *
 * Runs against the local backend (dev sign-in) or a deployed STAGING (password sign-in with
 * ACADEMORIX_DEMO_PASSWORD from the shell — never in a file): E2E_ONLY=journeys E2E_API_URL=…
 * The academy must fund bookings from session units (`booking.funding = entitlements`); the test
 * skips with that reason otherwise. Never run it against production: it writes.
 */

const TZ = process.env.E2E_ACADEMY_TZ ?? "Asia/Dubai";
const run = Date.now().toString(36);

/** A session as `apiAs` makes it, but on staging through the password sign-in (bearer token). */
async function sessionFor(email: string): Promise<Session> {
  if (isLocalApi) return apiAs(email, ELITE);
  const password = demoPassword();
  test.skip(!password, "ACADEMORIX_DEMO_PASSWORD is not set in this shell");
  const anon = await request.newContext();
  const res = await anon.post(`${API_URL}/auth/sign-in/email`, { data: { email, password } });
  const token =
    res.headers()["set-auth-token"] ??
    asString(dig((await res.json().catch(() => null)) as Json, "token"));
  await anon.dispose();
  expect(token, `a session token for ${email}`).toBeTruthy();
  const ctx = await request.newContext();
  const api = LiveApi.over(ctx, token ?? null);
  const me = expectOk(await api.get("/identity/me"), `/identity/me for ${email}`);
  const wanted = asArray(dig(me, "memberships")).find(
    (m) => asString(dig(m, "tenant", "name")) === ELITE,
  );
  const tenantId = wanted ? (asString(dig(wanted, "tenant", "id")) ?? null) : null;
  expect(tenantId, `${email} is a member of ${ELITE}`).toBeTruthy();
  if (tenantId !== asString(dig(me, "activeTenantId")))
    expectOk(await api.post("/identity/switch-tenant", { tenantId: tenantId! }), "switch tenant");
  return { api, email, tenantId, dispose: () => ctx.dispose() };
}

/** "YYYY-MM-DDTHH:mm" in the academy's time zone, `minutes` from now. */
function localStart(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60_000);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

async function poll<T>(what: string, read: () => Promise<T | undefined>, ms = 45_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v !== undefined) return v;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 1_500));
  }
}

/**
 * A session with athletes needs at least one coach (scheduling's ratio check blocks it otherwise),
 * so the draft carries the team's coaches, as the console's New session flow prefills them from
 * the board. A team coach who is already on another session at that time blocks the slot
 * (`coach_double_booked`), so the preview picks the first coach set that books cleanly.
 */
async function coachesFor(owner: LiveApi, teamId: string, draft: (c: string[]) => JsonObject) {
  const board = expectOk(
    await owner.get("/schedule/board", {
      from: new Date().toISOString(),
      to: new Date(Date.now() + 86_400_000).toISOString(),
    }),
    "GET /schedule/board",
  );
  const team = asArray(dig(board, "teams")).find((t) => asString(dig(t, "id")) === teamId);
  const coaches = asArray(dig(team, "coachStaffIds"))
    .map((c) => asString(c))
    .filter((c): c is string => !!c);
  expect(coaches.length, "the seed gives the child's team a coach").toBeGreaterThan(0);
  const blocks: string[] = [];
  for (const set of [coaches, ...(coaches.length > 1 ? coaches.map((c) => [c]) : [])]) {
    const preview = expectOk(
      await owner.post("/schedule/sessions/preview", draft(set)),
      "POST /schedule/sessions/preview",
    );
    const blocked = asArray(dig(preview, "occurrences"))
      .flatMap((o) => asArray(dig(o, "conflicts")))
      .filter((c) => asString(dig(c, "severity")) === "block")
      .map((c) => asString(dig(c, "message")) ?? "");
    if (!blocked.length) return set;
    blocks.push(...blocked);
  }
  throw new Error(`no coach of the team can take the session: ${blocks.join("; ")}`);
}

/** Later starts tried, in steps of 90 minutes (a session lasts 60), when the team's coach is busy at the first. */
const SLOT_TRIES = 12;

/**
 * A session about `minutes` from now. The seed's board has sessions of its own, relative to the clock like this one,
 * and the team's only coach can be on one of them at that very time (`coach_double_booked`, train 11 at 03:13): the
 * slot moves on in 90-minute steps until the server's preview books cleanly, and says why when none does.
 */
async function newSession(owner: LiveApi, teamId: string, title: string, minutes: number) {
  const draftAt =
    (startLocal: string) =>
    (coachStaffIds: string[]): JsonObject => ({
      teamId,
      kind: "training",
      title,
      startLocal,
      durationMinutes: 60,
      resourceIds: [],
      coachStaffIds,
      recurrence: null,
      skipBreaks: false,
      rsvp: {
        required: false,
        opensDaysBefore: 7,
        closesHoursBefore: 0,
        reminderHoursBefore: null,
      },
    });
  let draft = draftAt(localStart(minutes));
  let coachStaffIds: string[] | null = null;
  const refusals: string[] = [];
  for (let k = 0; k < SLOT_TRIES && !coachStaffIds; k++) {
    draft = draftAt(localStart(minutes + k * 90));
    try {
      coachStaffIds = await coachesFor(owner, teamId, draft);
    } catch (e) {
      refusals.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (!coachStaffIds)
    throw new Error(
      `no slot in ${SLOT_TRIES} tries could take the session: ${refusals.join(" | ")}`,
    );
  const created = expectOk(
    await owner.post("/schedule/sessions", { ...draft(coachStaffIds), acknowledgeWarnings: true }),
    "POST /schedule/sessions",
  );
  const eventId = asString(asArray(dig(created, "eventIds"))[0]);
  expect(eventId, "the session was created").toBeTruthy();
  expectOk(
    await owner.send("PUT", `/events/${eventId}/booking`, { bookable: true, capacity: 10 }),
    "open the session for booking",
  );
  return eventId!;
}

const historyOf = async (owner: LiveApi, athleteId: string) =>
  asArray(
    dig(
      expectOk(
        await owner.get(`/commerce/admin/entitlements/players/${athleteId}`),
        "GET player entitlements",
      ),
      "child",
      "history",
    ),
  );

test.describe("@mutating session entitlements: book → attend → correct → refund", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test("units move once per fact, every step traceable", async () => {
    const owner = await sessionFor(staff.owner.email);
    const parent = await sessionFor(app.parent.email);
    try {
      // The parent's first child with a team.
      const family = expectOk(await parent.api.get("/people/family"), "GET /people/family");
      const child = asArray(dig(family, "children")).find(
        (c) => asArray(dig(c, "enrollments")).length > 0,
      );
      const athleteId = asString(dig(child, "athlete", "id"));
      const teamId = asString(dig(asArray(dig(child, "enrollments"))[0], "team", "id"));
      expect(athleteId && teamId, "the parent has a child on a team").toBeTruthy();

      const eventId = await newSession(owner.api, teamId!, `E2E booked ${run}`, 10);

      await test.step("book: units given, quoted, reserved (AC-04, AC-10)", async () => {
        expectOk(
          await owner.api.post("/commerce/admin/entitlements/adjust", {
            athleteId: athleteId!,
            units: 2,
            reason: `E2E journey ${run}`,
          }),
          "adjust units",
        );
        const quote = expectOk(
          await parent.api.get(`/events/${eventId}/bookings/quote`, { athleteId: athleteId! }),
          "GET quote",
        );
        test.skip(
          dig(quote, "funded") !== true,
          "this academy's bookings don't draw on session units (booking.funding)",
        );
        expect(asString(dig(quote, "quote", "source"))).not.toBe("none");
        expect(
          asString(dig(quote, "quote", "cancelDeadline")),
          "the deadline is shown",
        ).toBeTruthy();
        const booked = expectOk(
          await parent.api.post(`/events/${eventId}/bookings`, { athleteId: athleteId! }),
          "POST booking",
        );
        const bookingId = asString(dig(booked, "id"));
        const units = expectOk(await parent.api.get("/commerce/entitlements"), "GET wallet units");
        const mine = asArray(dig(units, "children")).find(
          (c) => asString(dig(c, "athleteId")) === athleteId,
        );
        expect(
          asArray(dig(mine, "reservations")).some(
            (r) => asString(dig(r, "bookingId")) === bookingId,
          ),
          "the booking holds a unit",
        ).toBe(true);
      });

      await test.step("attend: present consumes once, a second save changes nothing (AC-09)", async () => {
        const sheet = expectOk(await owner.api.get(`/attendance/${eventId}`), "GET register");
        const save = (version: number) =>
          owner.api.post(`/attendance/${eventId}`, {
            marks: [{ athleteId: athleteId!, status: "present" }],
            version,
            submit: true,
          });
        const saved = expectOk(await save(asNumber(dig(sheet, "version")) ?? 0), "submit register");
        // The same marks again: no new outcome, so no second consumption.
        await save(asNumber(dig(saved, "version")) ?? 0);
        const consumed = await poll("the consumption", async () => {
          const h = await historyOf(owner.api, athleteId!);
          const c = h.filter((x) => asString(dig(x, "kind")) === "consume");
          return c.length ? c : undefined;
        });
        expect(consumed, "exactly one consumption for the session").toHaveLength(1);
      });

      await test.step("correct: reversed, then the locked no-show rule (AC-14, AC-07)", async () => {
        expectOk(
          await owner.api.post(`/attendance/${eventId}/marks/${athleteId}/correct`, {
            status: "absent",
            reason: `E2E correction ${run}`,
          }),
          "correct the mark",
        );
        const reversed = await poll("the reversal", async () => {
          const h = await historyOf(owner.api, athleteId!);
          return h.some((x) => asString(dig(x, "kind")) === "reverse") ? h : undefined;
        });
        expect(
          reversed.some((x) => ["forfeit", "release"].includes(asString(dig(x, "kind")) ?? "")),
          "the no-show rule applied after the reversal",
        ).toBe(true);
      });

      await test.step("refund: the academy cancels, the unit comes back once (AC-05)", async () => {
        const later = await newSession(owner.api, teamId!, `E2E cancelled ${run}`, 60 * 48);
        const booked = expectOk(
          await parent.api.post(`/events/${later}/bookings`, { athleteId: athleteId! }),
          "book the second session",
        );
        const bookingId = asString(dig(booked, "id"));
        expectOk(
          await owner.api.post("/schedule/cancel", {
            eventId: later,
            reason: "E2E: the pitch is closed",
          }),
          "the academy cancels",
        );
        await poll("the release", async () => {
          const units = expectOk(await parent.api.get("/commerce/entitlements"), "GET wallet");
          const mine = asArray(dig(units, "children")).find(
            (c) => asString(dig(c, "athleteId")) === athleteId,
          );
          const held = asArray(dig(mine, "reservations")).some(
            (r) => asString(dig(r, "bookingId")) === bookingId,
          );
          const releases = asArray(dig(mine, "history")).filter(
            (x) =>
              asString(dig(x, "kind")) === "release" && asString(dig(x, "bookingId")) === bookingId,
          );
          if (held || !releases.length) return undefined;
          expect(releases, "released once, whatever the redeliveries").toHaveLength(1);
          return true;
        });
      });
    } finally {
      await owner.dispose();
      await parent.dispose();
    }
  });
});
