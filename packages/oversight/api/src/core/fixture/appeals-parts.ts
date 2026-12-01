import type { AppealMember } from "../../contracts/appeals";
import type { CaseEntry } from "../../contracts/cases";
import type { OfficialKey } from "./base";
import type { CaseStanding } from "./cases-data";
import type { World } from "./world";
import { COMMITTEE_SIZE } from "./appeals-data";

/*
 * What the case page and the appeal page share about an appeal: who may sit on its committee
 * and the entries it adds to the case's timeline. Pure functions of the world and the standing.
 */

type Why = "issued" | "approved" | "inspected";

/** Who acted in the case, and how: the rule keeps each of them off the committee. */
export function involvedIn(c: CaseStanding): Map<OfficialKey, Why> {
  const out = new Map<OfficialKey, Why>();
  const add = (key: OfficialKey | "academy" | "system", why: Why) => {
    if (key !== "academy" && key !== "system" && !out.has(key)) out.set(key, why);
  };
  for (const e of c.seed.entries) {
    if (e.kind === "finding" || e.kind === "recheck" || e.kind === "inspection")
      add(e.by, "inspected");
    else add(e.by, "issued");
    if (e.approver) add(e.approver, "approved");
  }
  for (const s of c.issued) {
    add(s.by, "issued");
    if (s.approver) add(s.approver, "approved");
  }
  add(c.seed.opener, c.seed.origin === "finding" ? "inspected" : "issued");
  add(c.seed.owner, "issued");
  return out;
}

/**
 * The committee: the safeguarding lead as chair, an inspector and an analyst who did not act in
 * the case. Three seats; fewer when the sample world has nobody eligible for one.
 */
export function committeeOf(world: World, c: CaseStanding) {
  const involved = involvedIn(c);
  const eligible = world.officials.filter((o) => o.can.sitOnAppeals && !involved.has(o.key));
  const pick = (role: string) => eligible.find((o) => o.role === role);
  const seats = [pick("safeguarding_lead"), pick("inspector"), pick("analyst")].filter(
    (o): o is NonNullable<typeof o> => o !== undefined,
  );
  const members: AppealMember[] = seats.slice(0, COMMITTEE_SIZE).map((o, i) => ({
    official: world.officialRef(o.key),
    seat: i === 0 ? "chair" : "member",
    roleKey: o.role as AppealMember["roleKey"],
    officeId: o.role === "inspector" ? o.officeIds[0] : undefined,
  }));
  const left = [...involved.entries()].map(([key, why]) => ({
    official: world.officialRef(key),
    why,
  }));
  return { members, keys: seats.map((o) => o.key), left };
}

const idOf = (world: World, c: CaseStanding) => `${world.def.refs.case}-${c.seed.serial}`;

/**
 * The entries the appeal adds to the case's timeline: what the academy filed in the demo, the
 * chair's ruling on a late filing, the committee when it is formed, and the decision once two of
 * three agree. A seed's own entries are in the seed; these come after them, never instead.
 */
export function appealEntries(
  world: World,
  c: CaseStanding,
  stored: {
    filed?: { on: string; at: string; late: boolean; against: string; documents: number };
    lateRuling?: { by: OfficialKey; at: string; outcome: "accepted" | "declined"; reason: string };
    hearing?: { date: string; time: string };
  } | null,
): CaseEntry[] {
  const a = c.appeal;
  if (!a) return [];
  const id = idOf(world, c);
  const out: CaseEntry[] = [];
  const { members } = committeeOf(world, c);
  const entry = (
    n: string,
    e: Omit<CaseEntry, "id" | "isStep" | "documents"> & { documents?: CaseEntry["documents"] },
  ): CaseEntry => ({
    id: `${id}:appeal-${n}`,
    isStep: true,
    documents: [],
    ...e,
  });
  if (stored?.filed) {
    out.push(
      entry("filed", {
        kind: "appeal",
        at: world.at(`${stored.filed.on}T${stored.filed.at}:00`),
        text: { key: stored.filed.late ? "appeal.filed_late" : "appeal.filed" },
        by: { kind: "academy" },
        documents: [{ kind: "appeal_grounds", pages: undefined }],
        note: stored.filed.late ? { key: "note.late_appeal_waits" } : undefined,
      }),
    );
    if (!stored.filed.late && a.hearing)
      out.push(
        entry("committee", {
          kind: "committee",
          at: world.at(`${stored.filed.on}T${stored.filed.at}:00`),
          text: { key: "committee.formed", params: { date: a.hearing.date, time: a.hearing.time } },
          by: { kind: "system" },
          members: members.map((m) => m.official),
        }),
      );
  }
  if (stored?.lateRuling) {
    const r = stored.lateRuling;
    out.push(
      entry("late", {
        kind: "appeal",
        at: world.at(r.at),
        text: { key: r.outcome === "accepted" ? "appeal.late_accepted" : "appeal.late_declined" },
        reason: r.reason,
        by: { kind: "official", official: world.officialRef(r.by) },
      }),
    );
    if (r.outcome === "accepted" && a.hearing)
      out.push(
        entry("committee", {
          kind: "committee",
          at: world.at(r.at),
          text: { key: "committee.formed", params: { date: a.hearing.date, time: a.hearing.time } },
          by: { kind: "system" },
          members: members.map((m) => m.official),
        }),
      );
  }
  const d = a.status === "decided" ? a.decision : undefined;
  if (d?.decidedAt)
    out.push(
      entry("decided", {
        kind: "appeal",
        at: world.at(d.decidedAt),
        text: {
          key: `appeal.decided.${d.outcome}`,
          params: d.newEnd ? { until: d.newEnd } : undefined,
        },
        reason: d.reasons,
        by: { kind: "official", official: world.officialRef(d.by) },
        members: members.map((m) => m.official),
        measure:
          d.outcome === "vary" && d.newEnd
            ? { kind: c.measure?.kind ?? "pause_new_members", until: d.newEnd }
            : undefined,
        note: { key: "note.decision_on_register", params: { at: d.decidedAt } },
      }),
    );
  return out;
}
