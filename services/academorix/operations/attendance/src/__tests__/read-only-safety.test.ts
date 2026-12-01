import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { attendance, notifications, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { onGuardianLinks } from "../../../../../platform/notifications/src/modules/notifications/listeners/subscriptions.listener";
import { idem } from "#lib/testing";
import { draft } from "../../../../academy/people/src/__tests__/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";

/*
 * Owner rule (November 2026): registers are child safety and never locked by a plan or by
 * billing. While the academy is read-only, marking, saving and correcting a register still work
 * through the real guard (`safety-always`, platform/service-kit/read-only.ts SAFETY_ALWAYS) and the guardian's
 * notice still goes out; set-up (gates, credentials, imports) is refused with today's error; the
 * tag never lets tenant B touch tenant A's register.
 */

let w: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("roatt");
  B = await opsWorld("roattb");
});

const ro = (a: AuthData) => ({ authData: { ...a, tenantReadOnly: true } });
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e as { code?: string }).code ?? String(e),
  );

describe("read-only academy: the register keeps working", () => {
  it("a coach marks, saves and submits; the head coach corrects; the guardian hears 'late'", async () => {
    const eventId = await soonSession(w, 20);
    const [adam, kid1] = w.u10.athletes;
    // Notifications learns who the guardian is from `people.guardian-linked` (handler direct).
    await onGuardianLinks({
      version: 1,
      dedupeKey: `gl-roatt-${adam}`,
      tenantId: w.tenantId,
      athleteId: adam!,
      userId: w.guardian.userID,
      kind: "linked",
      childCount: 1,
      occurredAt: new Date().toISOString(),
    });
    const sheet = await attendance.attendance({ eventId }, ro(w.headCoach));
    const marked = await attendance.markAthlete(
      { idempotencyKey: idem(), eventId, athleteId: kid1!, status: "present" },
      ro(w.coach),
    );
    expect(marked.marks.find((m) => m.athleteId === kid1)?.status).toBe("present");
    const saved = await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId,
        marks: [{ athleteId: adam!, status: "late", minutesLate: 10 }],
        version: marked.version ?? sheet.version,
        submit: true,
      },
      ro(w.headCoach),
    );
    expect(saved.state).toBe("confirmed");
    expect(saved.marks.find((m) => m.athleteId === adam)?.status).toBe("late");

    // The late notice travels by Pub/Sub (attendance-submitted → notifications), never the guard.
    await vi.waitFor(
      async () =>
        expect(
          (await notifications.notifications({}, { authData: w.guardian })).items.some(
            (n) => n.kind === "marked_late" && n.data.eventId === eventId,
          ),
        ).toBe(true),
      { timeout: 8000 },
    );

    const corrected = await attendance.correctMark(
      {
        idempotencyKey: idem(),
        eventId,
        athleteId: adam!,
        status: "present",
        reason: "Arrived on time; the late mark was a slip",
      },
      ro(w.headCoach),
    );
    expect(corrected.marks.find((m) => m.athleteId === adam)?.status).toBe("present");
  });

  it("a lost band can still be reported and revoked (owner decision 2026-11-14)", async () => {
    const band = () => `04${Math.random().toString(16).slice(2, 12).toUpperCase()}`;
    const athlete = (await people.createAthlete(draft(null) as never, { authData: w.owner }))
      .athlete.id;
    const issue = async () => {
      const c = await attendance.issueCredential(
        {
          idempotencyKey: idem(),
          uid: band(),
          kind: "nfc",
          holderKind: "athlete",
          holderId: athlete,
        },
        { authData: w.frontDesk },
      );
      return attendance.activateCredential(
        { idempotencyKey: idem(), id: c.id },
        { authData: w.frontDesk },
      );
    };
    const lost = await issue();
    expect(
      (
        await attendance.reportCredentialLost(
          { idempotencyKey: idem(), id: lost.id },
          ro(w.frontDesk),
        )
      ).status,
    ).toBe("lost");
    const gone = await issue();
    expect(
      (await attendance.revokeCredential({ idempotencyKey: idem(), id: gone.id }, ro(w.frontDesk)))
        .status,
    ).toBe("revoked");
    // Issuing a new one is set-up: refused while read-only.
    const e = await attendance
      .issueCredential(
        {
          idempotencyKey: idem(),
          uid: band(),
          kind: "nfc",
          holderKind: "athlete",
          holderId: athlete,
        },
        ro(w.frontDesk),
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
  });

  it("set-up stays refused with today's read-only error", async () => {
    const e = await attendance
      .createGate(
        { idempotencyKey: idem(), scopeId: w.branch.id, label: "Main door" },
        ro(w.frontDesk),
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
  });

  it("tenant isolation: read-only tenant B can't mark tenant A's register", async () => {
    const eventId = await soonSession(w, 30);
    const kid = w.u10.athletes[2]!;
    expect(
      await code(
        attendance.markAthlete(
          { idempotencyKey: idem(), eventId, athleteId: kid, status: "excused" },
          ro(B.headCoach),
        ),
      ),
    ).toBe("not_found");
    const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
    expect(sheet.marks.find((m) => m.athleteId === kid)?.status).not.toBe("excused");
  });
});
