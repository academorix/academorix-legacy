import {
  attendance,
  commerce,
  documents,
  people,
  safety,
  scheduling,
  tenancy,
} from "~encore/clients";

import { breathe } from "../../../../../../lib/seed/breathe";
import { DEMO_RPC_LIMIT, mapLimit } from "../../../../../../lib/seed/map-limit";
import { REVIEW_ACCOUNTS } from "../../../../../../lib/seed/review-world";
import type { DemoSeedContext } from "../../../database/seeders/demo-world-context";
import type { TeamSnapshotV1 } from "../../../infra/topics";

/*
 * The App Store review academy beyond what the tenancy seed loads (tenancy/review-run.ts): the
 * screens a reviewer opens on the guardian and coach accounts need history, not just a roster —
 *
 *   attendance   past sessions over the last two weeks with registers (scheduling's private
 *                past-session writer, admitted in production for this tenant only);
 *   money        a membership invoice paid by transfer, a kit invoice paid at the desk, a camp
 *                deposit still open — beside the first membership invoices the seed issued;
 *   documents    a consent form waiting for the guardian's signature and one she already signed;
 *   pickup       two people authorised to collect her children.
 *
 * Every write goes through the owner's own endpoint as a server-built caller, with a stable
 * Idempotency-Key and an "already there?" check, so a rerun on the same tenant adds nothing.
 * Each block reports instead of throwing: one failure never hides the rest.
 */

const DAY = 86_400_000;
const OFFSET_MS = 4 * 3_600_000; // Asia/Dubai, no daylight saving
const localDate = (now: Date, days: number) =>
  new Date(now.getTime() + OFFSET_MS + days * DAY).toISOString().slice(0, 10);
/** `hh:mm` Gulf time on `date`, as an ISO instant. */
const at = (date: string, hhmm: string) =>
  new Date(Date.parse(`${date}T${hhmm}:00.000Z`) - OFFSET_MS).toISOString();
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SIGNATURE_PATH =
  "M 10 40 C 20 10, 35 10, 42 32 C 50 50, 60 58, 72 30 L 80 22 Q 92 14, 104 34 L 118 30";

const GUARDIAN_EMAIL = REVIEW_ACCOUNTS[0]!.email;
const TEAMS = ["U10 Boys", "U12 Girls", "Advanced Swim Squad"] as const;

export interface ReviewExtrasResult {
  done: string[];
  failures: string[];
}

export async function seedReviewExtras(ctx: DemoSeedContext): Promise<ReviewExtrasResult> {
  const done: string[] = [];
  const failures: string[] = [];
  const block = async (name: string, fn: () => Promise<string | null>) => {
    try {
      const r = await fn();
      if (r) done.push(r);
    } catch (e) {
      failures.push(`${name}: ${errText(e)}`);
    }
    await breathe(); // one block's garbage at a time (lib/seed/breathe.ts)
  };
  const owner = ctx.owner;
  const root = ctx.rootPath;
  const sara = ctx.as(GUARDIAN_EMAIL, [["guardian", root]]);
  const saraId = ctx.userId(GUARDIAN_EMAIL);

  const { teams } = await tenancy.structureTeams(owner);
  const team = (name: string): TeamSnapshotV1 => {
    const t = teams.find((x) => x.name === name && x.status === "active");
    if (!t) throw new Error(`no active team "${name}"`);
    return t;
  };
  const { staff } = await tenancy.adminStaff(owner);
  const headCoach = (t: TeamSnapshotV1) => {
    const head = t.coaches.find((c) => c.role === "head_coach") ?? t.coaches[0];
    const email = head ? staff.find((x) => x.staff.userId === head.userId)?.email : undefined;
    if (!head || !email) throw new Error(`${t.name} has no head coach with a login`);
    return { staffId: head.staffId, as: ctx.as(email, [["head_coach", t.scopePath]]) };
  };

  // People's events build the rosters asynchronously: wait for them (two minutes at most).
  const rosterOf = async (name: string) =>
    (await people.teamRoster({ teamId: team(name).teamId }, owner)).roster;
  for (let i = 0; i < 60; i++) {
    // Bounded (owner 2026-10-18: ≤4 RPCs in flight), not an unbounded Promise.all.
    const sizes = await mapLimit(TEAMS, DEMO_RPC_LIMIT, async (n) => (await rosterOf(n)).length);
    if (sizes.every((n) => n > 0)) break;
    await sleep(2_000);
  }
  const u10 = await rosterOf("U10 Boys");
  const swim = await rosterOf("Advanced Swim Squad");
  const adam = u10.find((r) => r.firstName === "Adam");
  const layla = swim.find((r) => r.firstName === "Layla");

  // --- 1. attendance history: past sessions + registers --------------------------------------
  await block("attendance", async () => {
    const VENUE: Record<string, string> = {
      "U10 Boys": "Downtown Sports Park",
      "U12 Girls": "Downtown Sports Park",
      "Advanced Swim Squad": "Marina Aquatics Centre",
    };
    const DAYS_AGO = [-13, -6, -2];
    let registers = 0;
    for (const name of TEAMS) {
      const t = team(name);
      const coach = headCoach(t);
      const { eventIds } = await scheduling.seedDemoPastSessions({
        tenantId: ctx.tenantId,
        sessions: DAYS_AGO.map((d) => ({
          teamId: t.teamId,
          kind: "training",
          title: name === "Advanced Swim Squad" ? "Squad session" : "Training",
          startsAt: at(localDate(ctx.now, d), "17:00"),
          durationMinutes: 75,
          coachStaffIds: t.coaches.map((c) => c.staffId),
          venue: VENUE[name] ?? "Downtown Sports Park",
          notes: null,
        })),
      });
      for (const [i, eventId] of eventIds.entries()) {
        const sheet = await attendance.attendance({ eventId }, coach.as);
        if (sheet.version > 0) continue;
        const { roster } = await scheduling.sessionInfo({ eventId }, owner);
        if (!roster.length) continue;
        await attendance.saveAttendance(
          {
            idempotencyKey: ctx.key("review-register", eventId),
            eventId,
            version: 0,
            submit: true,
            marks: roster.map((r, j) =>
              j === (i + 1) % roster.length
                ? { athleteId: r.athleteId, status: "late", minutesLate: 10, note: "Traffic" }
                : j === (i + 2) % roster.length && i === 1
                  ? { athleteId: r.athleteId, status: "absent", note: null }
                  : { athleteId: r.athleteId, status: "present", note: null },
            ),
          },
          // Back-dated history: past `attendance.closeAfterHours` only a manager may write a register.
          owner,
        );
        registers++;
      }
      await breathe();
    }
    return `${registers} registers on past sessions`;
  });

  // --- 2. money: payment history on the guardian's invoices ------------------------------------
  await block("payments", async () => {
    if (!saraId || !adam) throw new Error("no review guardian or her son on the roster");
    const out: string[] = [];
    const invoices = async () => (await commerce.adminInvoices({}, owner)).invoices;
    // The membership invoices come from commerce's athlete-registered handler: wait for them.
    let mine = (await invoices()).filter((i) => i.payerUserId === saraId);
    for (let i = 0; i < 30 && !mine.some((x) => x.membershipId); i++) {
      await sleep(2_000);
      mine = (await invoices()).filter((x) => x.payerUserId === saraId);
    }
    const membership = mine
      .filter((i) => i.membershipId && i.status === "issued")
      .sort((a, b) => a.number.localeCompare(b.number))[0];
    if (membership && !mine.some((i) => i.membershipId && i.status === "paid")) {
      await commerce.recordInvoicePayment(
        {
          idempotencyKey: ctx.key("review-transfer", membership.id),
          id: membership.id,
          method: "transfer",
          amountMinor: membership.amountDue.amountMinor,
          reference: "TRF 40217",
        },
        owner,
      );
      out.push("membership paid by transfer");
    }
    const oneOff = async (key: string, description: string, amountMinor: number, due: number) => {
      const found = (await invoices()).find((i) =>
        i.lines.some((l) => l.description === description),
      );
      if (found) return found;
      return commerce.issueOneOffInvoice(
        {
          idempotencyKey: ctx.key("review-invoice", key),
          athleteId: adam.athleteId,
          payerUserId: saraId,
          description,
          amountMinor,
          dueOn: localDate(ctx.now, due),
          notes: null,
        },
        owner,
      );
    };
    const kit = await oneOff("kit", "Training kit pack", 18_000, 7);
    if (kit.status === "issued") {
      await commerce.recordInvoicePayment(
        {
          idempotencyKey: ctx.key("review-cash", kit.id),
          id: kit.id,
          method: "cash",
          amountMinor: kit.amountDue.amountMinor,
          reference: "DESK-1042",
        },
        owner,
      );
      out.push("kit paid at the desk");
    }
    await oneOff("camp", "Winter camp deposit", 25_000, 10);
    return out.length ? out.join(", ") : null;
  });

  // --- 3. documents: one form to sign, one signed ----------------------------------------------
  await block("documents", async () => {
    if (!adam || !layla) throw new Error("the guardian's children are not on the rosters");
    const { templates } = await documents.documentTemplates({}, owner);
    const template = async (key: string, title: string, body: string) =>
      templates.find((t) => t.title === title) ??
      (await documents.saveDocumentTemplate(
        {
          idempotencyKey: ctx.key("review-template", key),
          kind: "consent",
          title,
          body,
          validForMonths: 12,
          requiredForRegistration: false,
        },
        owner,
      ));
    const photo = await template(
      "photo",
      "Photo and video consent",
      "I agree that the academy may take photos and short videos of my child during sessions " +
        "and matches, and use them in the academy's own newsletters and social channels.",
    );
    const conduct = await template(
      "conduct",
      "Code of conduct",
      "We have read the academy's code of conduct and agree to follow it on and off the pitch.",
    );
    const mine = async () => (await documents.signatureRequests({}, sara)).requests;
    const out: string[] = [];
    if (!(await mine()).some((r) => r.templateId === conduct.id)) {
      await documents.sendForSignature(
        {
          idempotencyKey: ctx.key("review-sig", "conduct"),
          templateId: conduct.id,
          athleteIds: [adam.athleteId],
          dueOn: localDate(ctx.now, 14),
        },
        owner,
      );
    }
    const toSign = (await mine()).find(
      (r) => r.templateId === conduct.id && r.effectiveStatus === "pending",
    );
    if (toSign) {
      await documents.signDocument(
        {
          idempotencyKey: ctx.key("review-sign", toSign.id),
          requestId: toSign.id,
          typedName: "Sara Al Mansoori",
          drawnSvgPath: SIGNATURE_PATH,
          agreed: true,
          deviceHint: "review-seed",
        },
        sara,
      );
      out.push("code of conduct signed");
    }
    if (!(await mine()).some((r) => r.templateId === photo.id)) {
      await documents.sendForSignature(
        {
          idempotencyKey: ctx.key("review-sig", "photo"),
          templateId: photo.id,
          athleteIds: [adam.athleteId, layla.athleteId],
          dueOn: localDate(ctx.now, 14),
        },
        owner,
      );
      out.push("photo consent to sign");
    }
    return out.length ? out.join(", ") : null;
  });

  // --- 4. pickup people ------------------------------------------------------------------------
  await block("pickup", async () => {
    if (!adam || !layla) throw new Error("the guardian's children are not on the rosters");
    const PEOPLE = [
      { key: "grandmother", child: adam, name: "Aisha Al Mansoori", relationship: "grandparent" },
      { key: "aunt", child: layla, name: "Mariam Al Mansoori", relationship: "relative" },
    ] as const;
    let added = 0;
    for (const p of PEOPLE) {
      const overview = await safety.pickupOverview({ athleteId: p.child.athleteId }, sara);
      if (overview.people.some((x) => x.name === p.name)) continue;
      await safety.savePickupPerson(
        {
          idempotencyKey: ctx.key("review-pickup", p.key),
          athleteId: p.child.athleteId,
          name: p.name,
          relationship: p.relationship,
          phone: null,
          photoRef: null,
          validFrom: localDate(ctx.now, -1),
          validUntil: null,
          days: null,
        },
        sara,
      );
      added++;
    }
    return added ? `${added} pickup people` : null;
  });

  return { done, failures };
}
