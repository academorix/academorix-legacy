import { newPublicId, withTenant } from "@academorix/db";
import { localDateOf, stableCodeIn } from "@academorix/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { config, iam, safety, scheduling, tenancy, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { _resetModuleCache } from "../functions/authz.function";
import {
  AssignmentRow,
  LeaveRequestRow,
  ShiftRow,
  TemplateRow,
} from "../../../database/entities/entities";
import { workforceRotaPublished } from "../functions/events";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import { weekdayOf } from "../functions/rules.function";

/*
 * W2, the duty rota's planning: templates (create, list, replace slots, archive), apply with a dry
 * run and a re-apply that adds nothing, the plan check (rest, leave, credentials from safety, cover
 * rules; `credentialsChecked: false` when safety can't be asked), open shifts (a person sees only
 * published shifts they could take), publish (CTO ruling 26 Nov: a BLOCK finding - an uncleared
 * credential, no safeguarding lead - refuses it and no reason overrides it; WARN findings - no first
 * aider, too little rest - need a manager's reason of 10 to 500 characters, audited; the event names
 * ids only and only the people concerned) and isolation between two academies. The module flag, the staff roll, the academy's zone and safety's clearance
 * are stood in for (spies). Needs the generated client for `workforce`.
 */

const MIN = 60_000;
const DAY = 1440;
const ZONE = "Asia/Dubai";
const VENUE = newPublicId("resource");
const minutesFromNow = (m: number) => new Date(Date.now() + m * MIN);
const dateIn = (days: number) => localDateOf(minutesFromNow(days * DAY), ZONE);

interface Fail {
  status: string;
  code: string | undefined;
}
const fail = async (p: Promise<unknown>): Promise<Fail> => {
  try {
    await p;
    return { status: "ok", code: undefined };
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return { status: err.code ?? String(e), code: stableCodeIn(err.details) };
  }
};

interface Academy {
  tenantId: string;
  owner: AuthData;
  viewOnly: AuthData;
  guardian: AuthData;
  person: (name: string) => AuthData;
}

async function academy(prefix: string): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  return {
    tenantId: t.tenantId,
    owner: as("owner", "Olivia Owner"),
    viewOnly: authAs({
      tenantID: t.tenantId,
      grants: [{ ...grant("owner", t.rootPath), role: null, permission: "workforce.view" }],
      name: "Vic Viewer",
    }),
    guardian: as("guardian", "Sara Parent"),
    person: (name) => as("coach", name),
  };
}

/** A shift written straight to the tables; `who` is live on it. The shift is flushed first. */
async function shiftFor(
  w: Academy,
  who: AuthData | null,
  opts: { startsInMin: number; lengthMin?: number; published?: boolean; role?: string },
): Promise<string> {
  const id = newPublicId("workforceShift");
  const now = new Date();
  const starts = minutesFromNow(opts.startsInMin);
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(ShiftRow, {
      id: id as never,
      tenantId: w.tenantId as never,
      venueId: VENUE as never,
      role: opts.role ?? "coach",
      startsAt: starts,
      endsAt: new Date(starts.getTime() + (opts.lengthMin ?? 240) * MIN),
      status: who ? "assigned" : "open",
      offSite: false,
      remoteAllowed: false,
      note: null,
      createdBy: w.owner.userID as never,
      createdAt: now,
      updatedAt: now,
      version: 1,
      publishedAt: opts.published ? now : null,
      publishedBy: opts.published ? (w.owner.userID as never) : null,
      templateSlotId: null,
      templateSeat: null,
    });
    await em.flush();
    if (who) {
      em.create(AssignmentRow, {
        id: newPublicId("workforceAssignment") as never,
        tenantId: w.tenantId as never,
        shiftId: id as never,
        staffId: who.userID as never,
        status: "assigned",
        assignedBy: w.owner.userID as never,
        createdAt: now,
      });
      await em.flush();
    }
  });
  return id;
}

async function shiftRow(w: Academy, id: string) {
  return withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.findOneOrFail(ShiftRow, { id: id as never }),
  );
}

async function leaveAround(w: Academy, who: AuthData): Promise<void> {
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    em.create(LeaveRequestRow, {
      id: newPublicId("workforceLeave") as never,
      tenantId: w.tenantId as never,
      staffId: who.userID as never,
      kind: "annual",
      fromDate: dateIn(-2),
      toDate: dateIn(60),
      days: 10,
      note: null,
      state: "approved",
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
}

const slot = (over: Record<string, unknown> = {}) => ({
  weekday: 6,
  startMinute: 540,
  endMinute: 780,
  role: "coach",
  ...over,
});

const createTemplate = (w: Academy, body: Record<string, unknown> = {}, by = w.owner) =>
  workforce.createTemplate(
    {
      idempotencyKey: idem(),
      venueId: VENUE,
      name: "A normal Saturday",
      slots: [slot()],
      ...body,
    } as never,
    { authData: by },
  );

const apply = (
  w: Academy,
  id: string,
  fromDate: string,
  toDate: string,
  dryRun: boolean,
  by = w.owner,
) =>
  workforce.applyTemplate(
    { id, idempotencyKey: idem(), fromDate, toDate, dryRun },
    { authData: by },
  );

const check = (w: Academy, from: string, to: string, by = w.owner) =>
  workforce.planCheck({ from, to }, { authData: by });

const publish = (
  w: Academy,
  fromDate: string,
  toDate: string,
  extra: { force?: boolean; reason?: string } = {},
  by = w.owner,
) =>
  workforce.publishRota({ idempotencyKey: idem(), fromDate, toDate, ...extra }, { authData: by });

/** Staff safety won't clear (a test switches people in and out). */
const notCleared = new Set<string>();

let T: Academy; // templates + apply
let K: Academy; // the plan check
let O: Academy; // open shifts
let P: Academy; // publish
let X: Academy; // another academy

beforeAll(async () => {
  [T, K, O, P, X] = [
    await academy("pla"),
    await academy("plb"),
    await academy("plc"),
    await academy("pld"),
    await academy("ple"),
  ];
  vi.spyOn(config, "moduleFlag").mockResolvedValue({
    on: true,
    source: "store",
    killSwitch: "clear",
    academyOff: false,
  });
  vi.spyOn(iam, "activeStaff").mockImplementation((async (req: { userIds: string[] }) => ({
    userIds: req.userIds,
  })) as never);
  vi.spyOn(scheduling, "occupancy").mockImplementation((async () => ({
    timeZone: ZONE,
    resources: [{ id: VENUE, kind: "venue", name: "Main pitch", scopePath: "", location: null }],
  })) as never);
  vi.spyOn(safety, "staffClearance").mockImplementation((async (req: { staffIds: string[] }) => ({
    staff: req.staffIds.map((staffId) => ({
      staffId,
      ok: !notCleared.has(staffId),
      blockedReason: notCleared.has(staffId) ? "a credential has lapsed" : null,
    })),
  })) as never);
  vi.spyOn(workforceRotaPublished, "publish").mockResolvedValue("message-id" as never);
});

afterAll(() => vi.restoreAllMocks());

beforeEach(() => {
  _resetModuleCache();
  notCleared.clear();
  vi.mocked(workforceRotaPublished.publish).mockClear();
});

describe("templates", () => {
  it("a manager creates, lists, replaces the slots and archives; others are refused", async () => {
    const made = await createTemplate(T, {
      slots: [slot({ weekday: 6, requiredStaff: 2 }), slot({ weekday: 0, role: "first_aider" })],
    });
    expect(made).toMatchObject({ venueId: VENUE, archivedAt: null, version: 1 });
    expect(made.slots.map((s) => s.weekday)).toEqual([0, 6]);

    expect(
      (await workforce.listTemplates({}, { authData: T.viewOnly })).items.map((t) => t.id),
    ).toContain(made.id);
    expect(await fail(createTemplate(T, {}, T.viewOnly))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    expect(await fail(createTemplate(T, {}, T.guardian))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });

    const changed = await workforce.updateTemplate(
      { id: made.id, idempotencyKey: idem(), slots: [slot({ weekday: 3 })] } as never,
      { authData: T.owner },
    );
    expect(changed.version).toBe(2);
    expect(changed.slots.map((s) => s.weekday)).toEqual([3]);

    const archived = await workforce.archiveTemplate(
      { id: made.id, idempotencyKey: idem() },
      { authData: T.owner },
    );
    expect(archived.archivedAt).not.toBeNull();
    expect(
      (await workforce.listTemplates({}, { authData: T.owner })).items.map((t) => t.id),
    ).not.toContain(made.id);
    expect(
      (await workforce.listTemplates({ includeArchived: true }, { authData: T.owner })).items.map(
        (t) => t.id,
      ),
    ).toContain(made.id);
    expect(
      await fail(
        workforce.updateTemplate(
          { id: made.id, idempotencyKey: idem(), name: "x" },
          { authData: T.owner },
        ),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_template_archived" });
  });

  it("refuses a bad slot, an unknown venue and a module that is off", async () => {
    expect(
      (await fail(createTemplate(T, { slots: [slot({ startMinute: 800, endMinute: 700 })] })))
        .status,
    ).toBe("invalid_argument");
    expect((await fail(createTemplate(T, { slots: [slot({ requiredStaff: 21 })] }))).status).toBe(
      "invalid_argument",
    );
    expect(
      (await fail(createTemplate(T, { slots: [slot({ requiredCredential: "nonsense" })] }))).status,
    ).toBe("invalid_argument");
    expect(await fail(createTemplate(T, { venueId: newPublicId("resource") }))).toEqual({
      status: "not_found",
      code: "workforce_venue_not_found",
    });
    // The calls above already asked the gate, which keeps its answer 30 s per academy and member
    // (the shared gate, ACA-2890): drop it so the next call asks config and meets the stored OFF.
    _resetModuleCache();
    vi.mocked(config.moduleFlag).mockResolvedValueOnce({
      on: false,
      source: "store",
      killSwitch: "clear",
      academyOff: false,
    });
    expect(await fail(createTemplate(T))).toEqual({
      status: "failed_precondition",
      code: "workforce_module_off",
    });
  });
});

describe("apply", () => {
  it("a dry run changes nothing; applying makes a draft shift per seat; a re-apply adds nothing", async () => {
    const target = dateIn(5);
    const t = await createTemplate(T, {
      slots: [slot({ weekday: weekdayOf(target), requiredStaff: 2 })],
    });

    const dry = await apply(T, t.id, target, target, true);
    expect(dry).toMatchObject({ dryRun: true, created: 0, skippedExisting: 0, skippedPast: 0 });
    expect(dry.items.map((i) => [i.seat, i.state, i.shiftId])).toEqual([
      [1, "new", null],
      [2, "new", null],
    ]);
    const before = await withTenant(await getOrm(), { tenantID: T.tenantId }, (em) =>
      em.count(ShiftRow, { templateSlotId: t.slots[0]!.id as never }),
    );
    expect(before).toBe(0);

    const done = await apply(T, t.id, target, target, false);
    expect(done).toMatchObject({ created: 2, skippedExisting: 0 });
    // 09:00 to 13:00 in Dubai (UTC+4) is 05:00 to 09:00 UTC, as DRAFT shifts nobody holds.
    expect(done.items.map((i) => i.startsAt)).toEqual([
      `${target}T05:00:00.000Z`,
      `${target}T05:00:00.000Z`,
    ]);
    const first = await shiftRow(T, done.items[0]!.shiftId!);
    expect(first).toMatchObject({ status: "open", publishedAt: null, templateSeat: 1 });

    const again = await apply(T, t.id, target, target, false);
    expect(again).toMatchObject({ created: 0, skippedExisting: 2 });
    expect(again.items.every((i) => i.state === "exists")).toBe(true);
  });

  it("skips a slot that is already over, refuses a long period and an archived template", async () => {
    const past = dateIn(-7);
    const t = await createTemplate(T, { slots: [slot({ weekday: weekdayOf(past) })] });
    expect(await apply(T, t.id, past, past, false)).toMatchObject({ created: 0, skippedPast: 1 });
    expect((await fail(apply(T, t.id, dateIn(1), dateIn(200), true))).code).toBe(
      "workforce_invalid_window",
    );
    await workforce.archiveTemplate({ id: t.id, idempotencyKey: idem() }, { authData: T.owner });
    expect(await fail(apply(T, t.id, dateIn(1), dateIn(2), false))).toEqual({
      status: "failed_precondition",
      code: "workforce_template_archived",
    });
  });

  it("a replay of the same request returns the same answer without making more", async () => {
    const target = dateIn(6);
    const t = await createTemplate(T, { slots: [slot({ weekday: weekdayOf(target) })] });
    const req = {
      id: t.id,
      idempotencyKey: idem(),
      fromDate: target,
      toDate: target,
      dryRun: false,
    };
    const one = await workforce.applyTemplate(req, { authData: T.owner });
    const two = await workforce.applyTemplate(req, { authData: T.owner });
    expect(two).toEqual(one);
    expect(one.created).toBe(1);
  });
});

describe("the plan check", () => {
  it("finds a rest that is too short, an overlap-free leave clash and a missing credential", async () => {
    const base = DAY * 20;
    const tired = K.person("Tia");
    const first = await shiftFor(K, tired, { startsInMin: base });
    // 4 h shift, then 6 h rest, then the next one: under the 11 h default.
    const second = await shiftFor(K, tired, { startsInMin: base + 240 + 360 });
    // 4 h shift, then 6 h rest: under the 10 h default (CTO ruling 26 Nov).
    const away = K.person("Ali");
    await leaveAround(K, away);
    const onLeave = await shiftFor(K, away, { startsInMin: base + 5 * DAY });
    const lapsed = K.person("Lex");
    notCleared.add(lapsed.userID);
    const lapsedShift = await shiftFor(K, lapsed, { startsInMin: base + 7 * DAY });

    const out = await check(K, dateIn(19), dateIn(29));
    const of = (shiftId: string) => out.findings.filter((f) => f.shiftId === shiftId);
    expect(of(first).filter((f) => f.kind === "rest_too_short")).toEqual([]);
    expect(of(second)).toContainEqual({
      kind: "rest_too_short",
      severity: "warn",
      staffId: tired.userID,
      shiftId: second,
      value: 6,
      limit: 10,
    });
    expect(of(onLeave).map((f) => f.kind)).toContain("leave_clash");
    expect(of(lapsedShift)).toContainEqual(
      expect.objectContaining({ kind: "credential_missing", severity: "block" }),
    );
    expect(of(onLeave)).toContainEqual(
      expect.objectContaining({ kind: "leave_clash", severity: "warn" }),
    );
    expect(out.credentialsChecked).toBe(true);
    expect(out).toMatchObject({
      minRestHours: 10,
      maxWeeklyHours: 48,
      rules: { credential: "block", safeguardingLead: "block", firstAider: "warn", rest: "warn" },
      publish: "blocked",
    });
    expect(out.blocks).toBeGreaterThanOrEqual(2);
    expect(out.overridable).toEqual(
      expect.arrayContaining(["leave_clash", "no_first_aider", "rest_too_short"]),
    );
    // Cover by the ruling: no safeguarding lead blocks, no first aider warns.
    const cover = (kind: string) => out.findings.filter((f) => f.kind === kind);
    expect(cover("no_safeguarding_lead").length).toBeGreaterThan(0);
    expect(cover("no_safeguarding_lead").every((f) => f.severity === "block")).toBe(true);
    expect(cover("no_first_aider").every((f) => f.severity === "warn")).toBe(true);
    // Ids, words and numbers only: nobody's name is in the answer.
    expect(JSON.stringify(out)).not.toMatch(/Tia|Ali|Lex/);
  });

  it("answers the other findings with credentialsChecked false when safety can't be asked", async () => {
    vi.mocked(safety.staffClearance).mockRejectedValueOnce(new Error("safety is down"));
    const out = await check(K, dateIn(19), dateIn(29));
    expect(out.credentialsChecked).toBe(false);
    expect(out.findings.map((f) => f.kind)).toContain("rest_too_short");
    expect(out.findings.map((f) => f.kind)).not.toContain("credential_missing");
  });

  it("is for view or manage holders only; a venue filter and the period limits apply", async () => {
    expect(await fail(check(K, dateIn(1), dateIn(2), K.guardian))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
    expect((await check(K, dateIn(19), dateIn(29), K.viewOnly)).findings.length).toBeGreaterThan(0);
    const other = await workforce.planCheck(
      { from: dateIn(19), to: dateIn(29), venueId: newPublicId("resource") },
      { authData: K.owner },
    );
    expect(other.findings).toEqual([]);
    expect((await fail(check(K, dateIn(2), dateIn(1)))).status).toBe("invalid_argument");
    expect((await fail(check(K, dateIn(1), dateIn(200)))).code).toBe("workforce_invalid_window");
  });
});

describe("open shifts", () => {
  it("a person sees the published open shifts they could take; a manager sees drafts too", async () => {
    const lina = O.person("Lina");
    const mine = await shiftFor(O, lina, { startsInMin: DAY * 3, published: true });
    const published = await shiftFor(O, null, { startsInMin: DAY * 4, published: true });
    const draft = await shiftFor(O, null, { startsInMin: DAY * 4 + 600 });
    // Open and published, but it overlaps a shift Lina already holds: not offered to her.
    const clash = await shiftFor(O, null, { startsInMin: DAY * 3 + 60, published: true });
    const from = dateIn(2);
    const to = dateIn(6);

    const asLina = await workforce.listOpenShifts({ from, to }, { authData: lina });
    expect(asLina.items.map((s) => s.id)).toEqual([published]);
    const asOwner = await workforce.listOpenShifts({ from, to }, { authData: O.owner });
    expect(asOwner.items.map((s) => s.id).sort()).toEqual([published, draft, clash].sort());
    expect(asOwner.items.map((s) => s.id)).not.toContain(mine);
    expect(await fail(workforce.listOpenShifts({ from, to }, { authData: O.guardian }))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });
  });
});

describe("publish", () => {
  it("warnings need a manager's override with a reason of 10 to 500 characters; the event is ids only", async () => {
    const base = DAY * 12;
    const tired = P.person("Tara");
    // Tara is the safeguarding lead on both shifts (each venue-day has one), with 2 h of rest
    // between them and no first aider: warnings only.
    const lead = { role: "safeguarding_lead" };
    const a = await shiftFor(P, tired, { startsInMin: base, ...lead });
    const b = await shiftFor(P, tired, { startsInMin: base + 240 + 120, ...lead });
    const range: [string, string] = [dateIn(11), dateIn(14)];

    const plan = await check(P, ...range);
    expect(plan.publish).toBe("needs_override");
    expect(plan.blocks).toBe(0);
    expect(plan.overridable).toEqual(["no_first_aider", "rest_too_short"]);
    expect(await fail(publish(P, ...range))).toEqual({
      status: "failed_precondition",
      code: "workforce_publish_needs_override",
    });
    expect((await shiftRow(P, a)).publishedAt).toBeNull();
    expect(workforceRotaPublished.publish).not.toHaveBeenCalled();

    expect(await fail(publish(P, ...range, { force: true }))).toEqual({
      status: "invalid_argument",
      code: "workforce_reason_required",
    });
    expect((await fail(publish(P, ...range, { force: true, reason: "too short" }))).code).toBe(
      "workforce_reason_required",
    );
    expect(await fail(publish(P, ...range, {}, P.viewOnly))).toEqual({
      status: "permission_denied",
      code: "workforce_missing_permission",
    });

    const forced = await publish(P, ...range, {
      force: true,
      reason: "Cover for the tournament weekend",
    });
    expect(forced).toMatchObject({
      published: 2,
      notifiedStaff: 1,
      forced: true,
      overridden: ["no_first_aider", "rest_too_short"],
    });
    expect((await shiftRow(P, b)).publishedAt).not.toBeNull();
    expect((await shiftRow(P, b)).publishedBy).toBe(P.owner.userID);

    expect(workforceRotaPublished.publish).toHaveBeenCalledTimes(1);
    const msg = vi.mocked(workforceRotaPublished.publish).mock.calls[0]![0];
    expect(msg).toMatchObject({
      version: 1,
      kind: "published",
      tenantId: P.tenantId,
      staffIds: [tired.userID],
      fromDate: range[0],
      toDate: range[1],
      shiftCount: 2,
    });
    expect(JSON.stringify(msg)).not.toMatch(/Tara|Olivia/);

    // Nothing left to publish: no second message.
    vi.mocked(workforceRotaPublished.publish).mockClear();
    expect(
      await publish(P, ...range, { force: true, reason: "Publishing again to be sure" }),
    ).toMatchObject({
      published: 0,
      notifiedStaff: 0,
    });
    expect(workforceRotaPublished.publish).not.toHaveBeenCalled();
  });

  it("publishes a clean period at once and tells only the people holding the new shifts", async () => {
    const base = DAY * 30;
    const one = P.person("Pia");
    const two = P.person("Pol");
    // One venue-day with a safeguarding lead and a first aider, and an open shift: nothing to warn.
    const s1 = await shiftFor(P, one, { startsInMin: base, role: "safeguarding_lead" });
    await shiftFor(P, two, { startsInMin: base, role: "first_aider" });
    await shiftFor(P, null, { startsInMin: base + 2 * DAY });
    expect((await check(P, dateIn(29), dateIn(33))).publish).toBe("ready");
    const out = await publish(P, dateIn(29), dateIn(33));
    expect(out).toMatchObject({ published: 3, notifiedStaff: 2, forced: false, overridden: [] });
    expect(vi.mocked(workforceRotaPublished.publish).mock.calls[0]![0].staffIds).toEqual(
      [one.userID, two.userID].sort(),
    );

    // A change after publishing tells only the two it touches, not everyone on the rota.
    vi.mocked(workforceRotaPublished.publish).mockClear();
    const three = P.person("Pam");
    await workforce.assignShift(
      { id: s1, idempotencyKey: idem(), staffId: three.userID },
      { authData: P.owner },
    );
    expect(workforceRotaPublished.publish).toHaveBeenCalledTimes(1);
    expect(vi.mocked(workforceRotaPublished.publish).mock.calls[0]![0]).toMatchObject({
      kind: "changed",
      staffIds: [one.userID, three.userID].sort(),
      shiftCount: 1,
    });

    // A draft shift's change is not announced: nothing was published about it.
    vi.mocked(workforceRotaPublished.publish).mockClear();
    const draft = await shiftFor(P, null, { startsInMin: base + 10 * DAY });
    await workforce.assignShift(
      { id: draft, idempotencyKey: idem(), staffId: two.userID },
      { authData: P.owner },
    );
    expect(workforceRotaPublished.publish).not.toHaveBeenCalled();
  });

  it("refuses when credentials can't be read, even with a reason (the credential rule blocks)", async () => {
    const base = DAY * 45;
    await shiftFor(P, P.person("Quin"), { startsInMin: base, role: "safeguarding_lead" });
    vi.mocked(safety.staffClearance).mockRejectedValueOnce(new Error("safety is down"));
    expect(await fail(publish(P, dateIn(44), dateIn(46)))).toEqual({
      status: "failed_precondition",
      code: "workforce_publish_blocked",
    });
    vi.mocked(safety.staffClearance).mockRejectedValueOnce(new Error("safety is down"));
    expect(
      await fail(
        publish(P, dateIn(44), dateIn(46), {
          force: true,
          reason: "Safety is down, publish anyway",
        }),
      ),
    ).toEqual({ status: "failed_precondition", code: "workforce_publish_blocked" });
  });

  it("no safeguarding lead or an uncleared credential blocks, and no reason overrides it", async () => {
    const base = DAY * 60;
    const range: [string, string] = [dateIn(59), dateIn(61)];
    const why = { force: true, reason: "We need this rota out tonight" };
    const coach = await shiftFor(P, P.person("Ned"), { startsInMin: base });

    // Nobody is the safeguarding lead that day.
    expect((await check(P, ...range)).publish).toBe("blocked");
    expect(await fail(publish(P, ...range, why))).toEqual({
      status: "failed_precondition",
      code: "workforce_publish_blocked",
    });

    // A lead whose credential safety won't clear is still a block.
    const lou = P.person("Lou");
    notCleared.add(lou.userID);
    await shiftFor(P, lou, { startsInMin: base, role: "safeguarding_lead" });
    const lapsed = await check(P, ...range);
    expect(lapsed.findings.map((f) => [f.kind, f.severity])).toContainEqual([
      "credential_missing",
      "block",
    ]);
    expect(await fail(publish(P, ...range, why))).toEqual({
      status: "failed_precondition",
      code: "workforce_publish_blocked",
    });
    expect((await shiftRow(P, coach)).publishedAt).toBeNull();
    expect(workforceRotaPublished.publish).not.toHaveBeenCalled();

    // Cleared: only the missing first aider is left, a warning the manager overrides.
    notCleared.delete(lou.userID);
    expect((await check(P, ...range)).publish).toBe("needs_override");
    expect(await publish(P, ...range, why)).toMatchObject({
      published: 2,
      forced: true,
      overridden: ["no_first_aider"],
    });
  });
});

describe("two academies", () => {
  it("never share templates, shifts or publishes", async () => {
    const t = await createTemplate(T);
    expect((await workforce.listTemplates({}, { authData: X.owner })).items).toEqual([]);
    expect(await fail(apply(X, t.id, dateIn(1), dateIn(2), true))).toEqual({
      status: "not_found",
      code: "workforce_template_not_found",
    });
    expect(
      await fail(
        workforce.archiveTemplate({ id: t.id, idempotencyKey: idem() }, { authData: X.owner }),
      ),
    ).toEqual({ status: "not_found", code: "workforce_template_not_found" });

    const mine = await shiftFor(T, null, { startsInMin: DAY * 50 });
    const out = await publish(X, dateIn(49), dateIn(51));
    expect(out.published).toBe(0);
    expect((await shiftRow(T, mine)).publishedAt).toBeNull();
    expect(
      await withTenant(await getOrm(), { tenantID: X.tenantId }, (em) => em.count(TemplateRow, {})),
    ).toBe(0);
  });
});
