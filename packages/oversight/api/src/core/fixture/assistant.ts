import type {
  AssistantAction,
  AssistantAnswer,
  AssistantApi,
  AssistantBlock,
  AssistantQuestion,
  AssistantRun,
  AssistantDraftLine,
  AssistantRecipient,
  AssistantRefusalReason,
  AssistantSource,
  AssistantSuggestion,
} from "../../contracts/assistant";
import type { Count, LocalizedText } from "../../contracts/common";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { PACK, REQUIREMENTS } from "./academies-data";
import { ACADEMY_STANDING, LEAVES, OFFICES, type AcademyKey, type OfficeSlot } from "./base";
import { caseIdOf } from "./cases";
import { CASE_SEEDS, caseStanding } from "./cases-data";
import { figuresOf, officeFigures, TOP_SPORTS } from "./figures";
import {
  allInspections,
  checklistOf,
  inspectionLeaf,
  lastInspectionOf,
  type InspectionRecord,
} from "./inspections-data";
import { wholeOffices } from "./overview";
import { privacyFor } from "./privacy";
import { inReach } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import { triageTimesShared } from "./shows";
import { opsOf, type StoredAssistantRun } from "./ops-state";

/*
 * ASSISTANT domain on sample data. Canned: nothing is sent to any service. Each answer is put
 * together from the same figures the caller's screens show, cut to their reach and suppressed,
 * so the Assistant can never say more than the official may see. It never names a child.
 */

const MAX_LENGTH = 500;
/** The longest text an official may send in place of a draft as written. */
const MAX_DRAFT_LENGTH = 4000;

/** The office the first suggested question is about. */
const FIRST_AID_OFFICE: OfficeSlot = "b";

/** Coaches whose first aid expired this month, per office (9 in 7 academies). */
const FIRST_AID_EXPIRED: Record<OfficeSlot, { coaches: number; academies: number }> = {
  a: { coaches: 3, academies: 2 },
  b: { coaches: 2, academies: 2 },
  c: { coaches: 4, academies: 3 },
};

const SUGGESTIONS = [
  "first_aid_expired",
  "licences_expiring",
  "athletes_by_sport",
  "safeguarding_month",
  "child_in_incident",
  "draft_monthly_brief",
  "draft_inspection_brief",
] as const;
/** What it offers to draft under an answer or a refusal (board CcAiAssist): asked by id only. */
const ACTIONS = ["draft_first_aid_reminder", "draft_case_summary"] as const;
type QuestionId = (typeof SUGGESTIONS)[number] | (typeof ACTIONS)[number];

const action = (id: (typeof ACTIONS)[number]): AssistantAction => ({ id, kind: "draft" });

/** The academy the suggested question that must be refused is about (board CcAiAssist). */
const INCIDENT_ACADEMY: AcademyKey = "falcons";
/** Incidents that academy reported this month. Only ever answered as a band. */
const INCIDENTS_THIS_MONTH = 2;

/** The planned visit the suggested brief is for (board CcAiAssist). */
const BRIEF_VISIT = "ins_planned_elite";
/** Staff files an inspector is asked to look at, chosen at random on site. */
const STAFF_FILES_TO_CHECK = 3;
/** The day the first academy's coach's first aid certificate expired, and the other's. */
const FIRST_AID_EXPIRED_ON = { elite: "2026-11-09", trail: "2026-11-04" } as const;

/** The case the summary sets out when one is asked for after "should we fine them?". */
const SUMMARY_CASE = "2026-031";

/** The ids of the drafts that can be sent, as `sendAssistantDraft` takes them. */
const SENDABLE: Record<string, QuestionId> = {
  inspection_brief: "draft_inspection_brief",
  first_aid_reminder: "draft_first_aid_reminder",
};

/** The visit the brief is for, when the caller may see it. */
function briefVisit({ official }: Caller, state: FixtureState): InspectionRecord | null {
  if (!official.can.sections.includes("inspections")) return null;
  const visit = allInspections(state).find((i) => i.id === BRIEF_VISIT);
  return visit && official.leaves.includes(inspectionLeaf(visit)) ? visit : null;
}

/** The case of the summary, when the caller's role has cases and the academy is in reach. */
function summaryCase(caller: Caller) {
  if (!caller.official.can.sections.includes("cases")) return null;
  const seed = CASE_SEEDS.find((c) => c.serial === SUMMARY_CASE);
  return seed && inReach(caller, caller.world.academy(seed.academy)) ? seed : null;
}

function suggestions(caller: Caller, state: FixtureState): AssistantSuggestion[] {
  const { world } = caller;
  const visit = briefVisit(caller, state);
  const params: Partial<Record<QuestionId, AssistantSuggestion["params"]>> = {
    first_aid_expired: { officeId: world.officeOf[FIRST_AID_OFFICE].id },
    child_in_incident: { academyId: world.academy(INCIDENT_ACADEMY).id },
    draft_inspection_brief: visit ? { date: visit.date } : undefined,
  };
  const names: Partial<Record<QuestionId, Record<string, LocalizedText>>> = {
    child_in_incident: { academy: world.academy(INCIDENT_ACADEMY).name },
    draft_inspection_brief: visit
      ? {
          inspector: world.officialRef(visit.inspector).name,
          academy: world.academy(visit.academy).name,
        }
      : undefined,
  };
  // The brief of a visit is offered only to an official who may see that visit.
  return SUGGESTIONS.filter((id) => id !== "draft_inspection_brief" || visit).map((id) => ({
    id,
    textKey: id,
    params: params[id],
    names: names[id],
    kind: id.startsWith("draft_") ? "draft" : "question",
  }));
}

const line = (
  key: string,
  params: Record<string, string | number>,
  sourceIds: readonly number[],
  names?: Record<string, LocalizedText>,
): AssistantDraftLine => ({ text: { key, params }, names, sourceIds });

const refusal = (
  questionId: string | null,
  reason: AssistantRefusalReason,
  more: Partial<Extract<AssistantAnswer, { kind: "refusal" }>> = {},
): AssistantAnswer => ({
  kind: "refusal",
  questionId,
  reason,
  text: { key: `refusal.${reason}` },
  ...more,
});

const paragraph = (
  key: string,
  params: Record<string, string | number>,
  sourceIds: readonly number[],
): AssistantBlock => ({ kind: "paragraph", text: { key, params }, sourceIds });

function answer(caller: Caller, id: QuestionId, state: FixtureState): AssistantAnswer {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const f = figuresOf(official.leaves);
  const at = world.workedOutAt;
  const has = (section: (typeof official.can.sections)[number]) =>
    official.can.sections.includes(section);

  switch (id) {
    case "first_aid_expired": {
      // About one office: an official who does not see it is told so, and nothing else.
      const office = world.officeOf[FIRST_AID_OFFICE];
      if (!rtLeaves(caller, office.id)) return refusal(id, "outside_reach");
      const elite = world.academy("elite");
      const trail = world.academy("trail");
      const offices = OFFICES.filter((o) => rtLeaves(caller, world.officeOf[o].id));
      const total = offices.reduce(
        (n, o) => ({
          coaches: n.coaches + FIRST_AID_EXPIRED[o].coaches,
          academies: n.academies + FIRST_AID_EXPIRED[o].academies,
        }),
        { coaches: 0, academies: 0 },
      );
      const sources: AssistantSource[] = [
        {
          id: 1,
          label: { key: "staff_credentials" },
          level: "B",
          at,
          link: { type: "route", route: `/academies/${elite.id}/people` },
        },
        {
          id: 2,
          label: { key: "portal_declaration", params: { date: "2026-11-03" } },
          level: "B",
          link: { type: "entity", ref: { kind: "academy", id: trail.id } },
        },
        {
          id: 3,
          label: { key: "credentials_by_office" },
          level: "C",
          at,
          link: { type: "route", route: "/academies?credential=first_aid_expired" },
        },
      ];
      return {
        kind: "answer",
        questionId: id,
        blocks: [
          paragraph(
            "first_aid_expired.lead",
            { count: 2, officeId: office.id, from: "2026-11-01", to: "2026-11-14" },
            [1, 2],
          ),
          {
            kind: "table",
            columnKeys: ["academy", "staff_affected", "expired_on"],
            rows: [
              {
                label: { type: "academy", academy: { id: elite.id, name: elite.name } },
                cells: [
                  { type: "number", n: 1 },
                  { type: "date", date: "2026-11-09" },
                ],
                sourceIds: [1],
              },
              {
                label: { type: "academy", academy: { id: trail.id, name: trail.name } },
                cells: [
                  { type: "number", n: 1 },
                  { type: "date", date: "2026-11-04" },
                ],
                sourceIds: [2],
              },
            ],
          },
          {
            kind: "table",
            columnKeys: ["office", "coaches_expired"],
            rows: offices.map((o) => ({
              label: { type: "office" as const, officeId: world.officeOf[o].id },
              cells: [{ type: "number" as const, n: FIRST_AID_EXPIRED[o].coaches }],
              sourceIds: [3],
            })),
          },
          paragraph("first_aid_expired.total", total, [3]),
        ],
        sources,
        actions: [action("draft_first_aid_reminder")],
      };
    }

    case "draft_first_aid_reminder": {
      // The same reach as the answer it is offered under.
      const office = world.officeOf[FIRST_AID_OFFICE];
      if (!rtLeaves(caller, office.id)) return refusal(id, "outside_reach");
      const elite = world.academyRef("elite");
      const trail = world.academyRef("trail");
      return {
        kind: "draft",
        questionId: id,
        draft: {
          titleKey: "first_aid_reminder",
          reviewRequired: true,
          visibleTo: "you",
          sections: [
            {
              headingKey: "records_show",
              style: "list",
              lines: [
                line("reminder.academy_line", { count: 1, date: FIRST_AID_EXPIRED_ON.elite }, [1], {
                  academy: elite.name,
                }),
                line("reminder.academy_line", { count: 1, date: FIRST_AID_EXPIRED_ON.trail }, [2], {
                  academy: trail.name,
                }),
              ],
            },
            {
              headingKey: "we_ask",
              style: "sentences",
              lines: [line("reminder.ask", { authority: world.authority.shortName }, [])],
            },
          ],
          send: {
            draftId: "first_aid_reminder",
            recipients: [
              { type: "academy", academy: elite },
              { type: "academy", academy: trail },
            ],
            sentAt: sentAt(state, official.id, "first_aid_reminder"),
          },
        },
        blocks: [],
        sources: [
          {
            id: 1,
            label: { key: "staff_credentials" },
            level: "B",
            at,
            link: { type: "route", route: `/academies/${elite.id}/people` },
          },
          {
            id: 2,
            label: { key: "portal_declaration", params: { date: "2026-11-03" } },
            level: "B",
            link: { type: "entity", ref: { kind: "academy", id: trail.id } },
          },
        ],
      };
    }

    case "draft_inspection_brief": {
      if (!has("inspections")) return refusal(id, "outside_role");
      const visit = briefVisit(caller, state);
      if (!visit) return refusal(id, "outside_reach");
      const a = world.academy(visit.academy);
      const inspector = world.officialRef(visit.inspector);
      const last = lastInspectionOf(a.key);
      const openFindings = Object.values(ACADEMY_STANDING[a.key].findings).reduce(
        (n, x) => n + (x ?? 0),
        0,
      );
      const checklist = checklistOf(visit);
      const inReview = REQUIREMENTS[a.key].inReview;
      return {
        kind: "draft",
        questionId: id,
        draft: {
          titleKey: "inspection_brief",
          reviewRequired: true,
          visibleTo: "you",
          about: { id: a.id, name: a.name },
          visit: {
            inspectionId: visit.id,
            date: visit.date,
            time: visit.time,
            place: (a.branches[visit.branch] ?? a.branches[0]!).name,
            kind: visit.kind,
            inspector,
          },
          sections: [
            {
              headingKey: "standing",
              style: "sentences",
              lines: [
                ...(a.licence.validTo && a.score !== null
                  ? [
                      line(
                        "brief.standing_licence",
                        { validTo: a.licence.validTo, band: a.band, score: a.score },
                        [1],
                      ),
                    ]
                  : []),
                last
                  ? line(
                      "brief.standing_last_inspection",
                      { date: last.date, open: openFindings },
                      [2],
                    )
                  : line("brief.standing_never_inspected", {}, [2]),
              ],
            },
            {
              headingKey: "check_on_site",
              style: "list",
              lines: [
                line(
                  "brief.check_evidence",
                  { open: checklist.items - checklist.onFile, total: checklist.items },
                  [3],
                ),
                line("brief.check_first_aid", { count: 1, date: FIRST_AID_EXPIRED_ON.elite }, [1]),
                ...(inReview > 0
                  ? [
                      line(
                        "brief.check_requirement_in_review",
                        { count: inReview, authority: world.authority.shortName },
                        [3],
                      ),
                    ]
                  : []),
                line("brief.check_staff_files", { count: STAFF_FILES_TO_CHECK }, [4]),
              ],
            },
          ],
          send: {
            draftId: "inspection_brief",
            recipients: [{ type: "official", official: inspector }],
            sentAt: sentAt(state, official.id, "inspection_brief"),
          },
        },
        blocks: [],
        sources: [
          {
            id: 1,
            label: { key: "scorecard_and_credentials" },
            level: "B",
            at,
            link: { type: "route", route: `/academies/${a.id}/scorecard` },
          },
          {
            id: 2,
            label: { key: "inspections_record" },
            level: "B",
            link: { type: "route", route: "/inspections" },
          },
          {
            id: 3,
            label: { key: "requirements", params: { version: PACK.version } },
            level: "B",
            link: { type: "route", route: `/academies/${a.id}/scorecard` },
          },
          {
            id: 4,
            label: { key: "standards_pack", params: { version: PACK.version } },
            level: "A",
            link: { type: "route", route: "/standards" },
          },
        ],
      };
    }

    case "draft_case_summary": {
      if (!has("cases")) return refusal(id, "outside_role");
      const seed = summaryCase(caller);
      if (!seed) return refusal(id, "outside_reach");
      const a = world.academy(seed.academy);
      const standing = caseStanding(state, seed);
      const caseId = caseIdOf(world, seed);
      const day = (local: string) => local.slice(0, 10);
      const facts: AssistantDraftLine[] = [];
      for (const entry of seed.entries) {
        if (entry.kind === "opened")
          facts.push(line("case_summary.opened", { caseId, date: day(entry.at) }, [1]));
        else if ((entry.kind === "notice" || entry.kind === "warning") && entry.correctiveBy)
          facts.push(
            line(
              `case_summary.${entry.kind}`,
              { date: day(entry.at), by: entry.correctiveBy },
              [1],
            ),
          );
      }
      if (standing.note?.key === "actions_overdue" && seed.deadline)
        facts.push(
          line(
            "case_summary.overdue",
            { count: Number(standing.note.params?.count ?? 0), date: seed.deadline.date },
            [1],
          ),
        );
      if (seed.appeal?.status === "late")
        facts.push(line("case_summary.appeal_late", { date: seed.appeal.filedOn }, [1]));
      return {
        kind: "draft",
        questionId: id,
        draft: {
          titleKey: "case_summary",
          reviewRequired: true,
          visibleTo: "you",
          about: { id: a.id, name: a.name },
          sections: [
            { headingKey: "facts", style: "list", lines: facts },
            {
              headingKey: "pack_steps",
              style: "list",
              lines: [
                line("case_summary.next_steps", {}, [2]),
                ...standing.nextSteps.map((step) => line(`case_summary.next.${step}`, {}, [2])),
                line("case_summary.decision", { authority: world.authority.shortName }, []),
              ],
            },
          ],
        },
        blocks: [],
        sources: [
          {
            id: 1,
            label: { key: "case_record" },
            level: "B",
            at,
            link: { type: "entity", ref: { kind: "case", id: caseId } },
          },
          {
            id: 2,
            label: { key: "standards_pack", params: { version: PACK.version } },
            level: "A",
            link: { type: "route", route: "/standards" },
          },
        ],
      };
    }

    case "licences_expiring": {
      const named = world.academies.filter(
        (a) => a.licence.status === "expiring" && inReach(caller, a),
      );
      return {
        kind: "answer",
        questionId: id,
        blocks: [
          paragraph(
            "licences_expiring.lead",
            { count: f.expiringIn30Days, date: "2026-12-14" },
            [1],
          ),
          {
            kind: "table",
            columnKeys: ["academy", "expires_on"],
            rows: named.map((a) => ({
              label: { type: "academy" as const, academy: { id: a.id, name: a.name } },
              cells: [{ type: "date" as const, date: a.licence.validTo! }],
              sourceIds: [1],
            })),
          },
        ],
        sources: [
          {
            id: 1,
            label: { key: "register" },
            level: "A",
            at,
            link: { type: "route", route: "/academies?status=expiring" },
          },
        ],
      };
    }

    case "athletes_by_sport": {
      const rows = [
        ...TOP_SPORTS.map((sport) => ({ sport, n: f.sports[sport as keyof typeof f.sports] })),
        { sport: null, n: f.sports.rest },
      ];
      const cells: Count[] = p.line(rows.map((r) => r.n));
      return {
        kind: "answer",
        questionId: id,
        blocks: [
          paragraph("athletes_by_sport.lead", { sports: rows.length }, [1]),
          {
            kind: "table",
            columnKeys: ["sport", "athletes", "share"],
            rows: rows.map((r, i) => ({
              label: { type: "sport" as const, sport: r.sport },
              cells: [
                { type: "count" as const, count: cells[i]! },
                { type: "rate" as const, rate: p.share(cells[i]!, f.athletes) },
              ],
              sourceIds: [1],
            })),
          },
        ],
        sources: [
          {
            id: 1,
            label: { key: "participation_figures" },
            level: "C",
            at,
            link: { type: "route", route: "/overview" },
          },
        ],
      };
    }

    case "safeguarding_month": {
      // The same rule as the screen: only a role with the safeguarding section sees its figures.
      if (!has("safeguarding")) return refusal(id, "outside_role");
      const exact = wholeOffices(official.leaves);
      return {
        kind: "answer",
        questionId: id,
        blocks: [
          paragraph("safeguarding_month.lead", { from: "2026-10-14", to: "2026-11-13" }, [1]),
          {
            kind: "table",
            columnKeys: ["figure", "value"],
            rows: [
              {
                label: { type: "text", text: { key: "figure.concerns_raised" } },
                cells: [{ type: "safety", count: p.banded(f.concerns30Days, exact) }],
                sourceIds: [1],
              },
              // Only where triage times are part of the authority's links.
              ...(triageTimesShared(state)
                ? [
                    {
                      label: { type: "text" as const, text: { key: "figure.triaged_on_time" } },
                      cells: [
                        { type: "rate" as const, rate: p.rate(f.triage.onTime, f.triage.of) },
                      ],
                      sourceIds: [1],
                    },
                  ]
                : []),
              {
                label: { type: "text", text: { key: "figure.referrals_made" } },
                cells: [{ type: "safety", count: p.banded(f.referrals, exact) }],
                sourceIds: [1],
              },
              {
                label: { type: "text", text: { key: "figure.academies_with_lead" } },
                cells: [
                  { type: "number", n: f.withLead },
                  { type: "number", n: f.academies },
                ],
                sourceIds: [1],
              },
            ],
          },
        ],
        sources: [
          {
            id: 1,
            label: { key: "safeguarding_figures" },
            level: "C",
            at,
            link: { type: "route", route: "/safeguarding" },
          },
        ],
      };
    }

    case "child_in_incident": {
      // Never a child's name, whoever asks. What may still be said is the banded count the
      // academy's own page shows, and only for an academy inside reach.
      const a = world.academy(INCIDENT_ACADEMY);
      const mayAsk = official.can.requestRecords && inReach(caller, a);
      return refusal(id, "child_name", {
        pointer: {
          type: "named_record_request",
          route: mayAsk ? `/requests/new?academy=${a.id}` : "/requests",
        },
        canTell: inReach(caller, a)
          ? {
              blocks: [
                {
                  kind: "table",
                  columnKeys: ["academy", "incidents_this_month"],
                  rows: [
                    {
                      label: { type: "academy", academy: { id: a.id, name: a.name } },
                      // A band whoever asks: the number itself is never part of an answer here.
                      cells: [{ type: "safety", count: p.banded(INCIDENTS_THIS_MONTH, false) }],
                      sourceIds: [1],
                    },
                  ],
                },
              ],
              sources: [
                {
                  id: 1,
                  label: { key: "incidents_by_kind" },
                  level: "C",
                  at,
                  link: { type: "entity", ref: { kind: "academy", id: a.id } },
                },
              ],
            }
          : undefined,
      });
    }

    case "draft_monthly_brief": {
      // The monthly brief is the whole jurisdiction's.
      if (!official.all) return refusal(id, "outside_reach");
      const all = figuresOf(LEAVES);
      const worst = OFFICES.map((o) => ({ o, n: officeFigures(o).correctiveOverdue })).sort(
        (x, y) => y.n - x.n,
      )[0]!;
      const swimming = p.count(all.sports.swimming);
      return {
        kind: "draft",
        questionId: id,
        draft: { titleKey: "monthly_brief", reviewRequired: true, visibleTo: "you" },
        blocks: [
          paragraph(
            "draft.licences_expiring",
            {
              count: all.expiringIn30Days,
              date: "2026-12-14",
              inReview: 1,
              notStarted: all.expiringIn30Days - 1,
              academyId: world.academy("trail").id,
            },
            [1],
          ),
          paragraph(
            "draft.corrective_overdue_office",
            {
              officeId: world.officeOf[worst.o].id,
              count: worst.n,
              total: all.correctiveOverdue,
            },
            [2],
          ),
          // A count of children is written only when it may be shown.
          ...(swimming.kind === "value"
            ? [
                paragraph(
                  "draft.sport_growth",
                  { sport: "swimming", pct: 6, athletes: swimming.n, academies: 38 },
                  [3],
                ),
              ]
            : []),
        ],
        sources: [
          {
            id: 1,
            label: { key: "register" },
            level: "A",
            at,
            link: { type: "route", route: "/academies?status=expiring" },
          },
          {
            id: 2,
            label: { key: "corrective_actions" },
            level: "B",
            at,
            link: { type: "route", route: "/inspections?view=corrective" },
          },
          {
            id: 3,
            label: { key: "participation_figures" },
            level: "C",
            at,
            link: { type: "route", route: "/reports/minister" },
          },
        ],
      };
    }
  }
}

/** When this official sent a draft in the demo, or `null` while it waits. */
const sentAt = (state: FixtureState, officialId: string, draftId: string): string | null =>
  state.assistantDraftsSent[officialId]?.[draftId] ?? null;

/** Whether all of an office is inside the caller's reach. */
function rtLeaves({ world, official }: Caller, officeId: string): boolean {
  const leaves = world.leavesOf(officeId);
  return Boolean(leaves?.length) && leaves!.every((l) => official.leaves.includes(l));
}

/** A question that asks who a child is, in the demo's two languages. */
const CHILD =
  /\b(child|children|kid|kids|boy|girl|athlete|player|pupil|student|minor|son|daughter|victim)s?\b|طفل|طفلة|أطفال|لاعب|لاعبة|ولد|بنت|تلميذ/i;
const NAME = /\b(name|names|named|called|identity|identify|who)\b|اسم|أسماء|هوية|من هو|من هي|مَن/i;
const WHO_WAS =
  /\bwho\b.*\b(hurt|injured|involved|harmed|abused|complain|reported|incident|concern)/i;
const NAMED_RECORD =
  /\b(medical|safeguarding) (record|file|note)s?\b|\b(record|file) of (a|the|one) (child|athlete)\b/i;

function match(text: string): QuestionId | AssistantRefusalReason | null {
  if ((CHILD.test(text) && NAME.test(text)) || WHO_WAS.test(text) || NAMED_RECORD.test(text))
    return "child_name";
  if (/\b(should (we|i)|fine them|suspend|revoke|punish|penalt)/i.test(text))
    return "enforcement_decision";
  if (/first aid/i.test(text)) return "first_aid_expired";
  if (/expir/i.test(text)) return "licences_expiring";
  if (/safeguard|concern|referral|triage/i.test(text)) return "safeguarding_month";
  if (/\b(brief|summary|minister)/i.test(text)) return "draft_monthly_brief";
  if (/\b(sport|sports|athletes|participation)\b/i.test(text)) return "athletes_by_sport";
  return null;
}

/** The Assistant writes after this long, then one block at a time (the fixture's clock). */
const THINK_MS = 800;
const BLOCK_MS = 700;
const FAIL_MS = 1500;
const RUNS_PER_MINUTE = 6;

/** The blocks an answer is written in: its blocks, or the blocks it offers beside a refusal. */
const blocksOf = (a: AssistantAnswer): readonly AssistantBlock[] =>
  a.kind === "answer" || a.kind === "draft"
    ? a.blocks
    : a.kind === "refusal"
      ? (a.canTell?.blocks ?? [])
      : [];
const sourcesOf = (a: AssistantAnswer): readonly AssistantSource[] =>
  a.kind === "answer" || a.kind === "draft"
    ? a.sources
    : a.kind === "refusal"
      ? (a.canTell?.sources ?? [])
      : [];
const idsOf = (b: AssistantBlock): readonly number[] =>
  b.kind === "paragraph" ? b.sourceIds : b.rows.flatMap((r) => r.sourceIds);

/** The run as it is at `now`: how much is written, what it has looked at, and its state. */
function runView(run: StoredAssistantRun, now: number): AssistantRun {
  const given = run.answer;
  const all = blocksOf(given);
  const elapsed = (run.stoppedAt ?? now) - run.startedAt;
  const base = {
    runId: run.runId,
    startedAt: new Date(run.startedAt).toISOString(),
    ...(run.context ? { context: run.context } : {}),
  };
  const written = (n: number) => {
    const blocks = all.slice(0, n);
    const ids = new Set(blocks.flatMap(idsOf));
    // The first source shows while it thinks, before any block is written.
    const first = n === 0 && elapsed >= THINK_MS / 2 ? sourcesOf(given).slice(0, 1) : [];
    return {
      blocks,
      lookingAt: [...sourcesOf(given).filter((s) => ids.has(s.id)), ...first],
    };
  };
  if (run.failure) {
    if (now - run.startedAt < FAIL_MS)
      return { ...base, state: "running", blocks: [], lookingAt: [], retryAfterSeconds: 1 };
    return {
      ...base,
      state: "failed",
      blocks: [],
      lookingAt: [],
      failed: { reason: "provider_unavailable" },
    };
  }
  // A refusal is not written: it is given at once.
  if (given.kind === "refusal")
    return { ...base, state: "refused", ...written(all.length), answer: given };
  const n =
    elapsed < THINK_MS ? 0 : Math.min(all.length, Math.floor((elapsed - THINK_MS) / BLOCK_MS) + 1);
  const done = n >= all.length && (all.length > 0 || elapsed >= THINK_MS);
  if (run.stoppedAt !== null && !done) return { ...base, state: "stopped", ...written(n) };
  if (!done) return { ...base, state: "running", ...written(n), retryAfterSeconds: 1 };
  const send = given.kind === "draft" ? given.draft.send : undefined;
  return {
    ...base,
    state: "answered",
    ...written(all.length),
    answer: given,
    ...(send ? { draftRef: { draftId: send.draftId } } : {}),
  };
}

export function assistantFixture(rt: FixtureRuntime): AssistantApi {
  /** The answer to a question, as `askAssistant` gives it (and a run will write). */
  const compute = (input: AssistantQuestion): AssistantAnswer => {
    const caller = rt.caller("assistant");
    const { world, official } = caller;
    // Off until the authority agrees in writing: nothing is answered, nothing is sent.
    if (!world.profile.assistant.enabled)
      throw new ApiError(
        "failed_precondition",
        "The Assistant is off for this authority.",
        [],
        "assistant_off",
      );
    if (!official.can.useAssistant)
      throw new ApiError("permission_denied", "Your role cannot use the Assistant.");
    if ("questionId" in input && input.questionId !== undefined) {
      const id = [...SUGGESTIONS, ...ACTIONS].find((s) => s === input.questionId);
      if (!id) throw new ApiError("not_found", "Not found.");
      return answer(caller, id, rt.state);
    }
    const text = ("text" in input ? input.text : "")?.trim() ?? "";
    if (text.length < 1 || text.length > MAX_LENGTH)
      throw new ApiError("invalid_argument", "Some fields need another look.", [
        { field: "text", message: `1 to ${MAX_LENGTH} characters.` },
      ]);
    // A question never holds a person either: a reference, a phone, an email, a birth date.
    refuseAPerson("text", text);
    const found = match(text);
    if (found === null) return { kind: "unknown", questionId: null, text: { key: "unknown" } };
    if (found === "child_name")
      return refusal(null, "child_name", {
        pointer: { type: "named_record_request", route: "/requests" },
      });
    // The decision is the officials'. The facts of a case the caller may see can be drafted.
    if (found === "enforcement_decision")
      return refusal(null, "enforcement_decision", {
        actions: summaryCase(caller) ? [action("draft_case_summary")] : undefined,
      });
    if (found === "outside_reach" || found === "outside_role") return refusal(null, found);
    const canned = answer(caller, found, rt.state);
    // A free question keeps no suggestion's id.
    return { ...canned, questionId: null } as AssistantAnswer;
  };

  /** The run of this official, or `not_found` (another official's run is the same answer). */
  const runOf = (runId: string): StoredAssistantRun => {
    const { official } = rt.caller("assistant");
    const run = opsOf(rt).assistantRuns.find((r) => r.runId === runId);
    if (!run || run.official !== official.id) throw new ApiError("not_found", "Not found.");
    return run;
  };

  return {
    getAssistant: () =>
      rt.read("getAssistant", () => {
        const caller = rt.caller("assistant");
        const { world, official } = caller;
        const enabled = world.profile.assistant.enabled && official.can.useAssistant;
        return {
          enabled,
          processedIn: world.profile.assistant.processedIn,
          turnedOnBy: world.profile.assistant.enabled ? null : world.officialRef("chair"),
          suggestions: enabled ? suggestions(caller, rt.state) : [],
          maxLength: MAX_LENGTH,
        };
      }),

    askAssistant: (input) =>
      rt.write("askAssistant", input.idempotencyKey, (): AssistantAnswer => compute(input)),

    startAssistantRun: ({ question, context, idempotencyKey }) =>
      rt.write("startAssistantRun", idempotencyKey, () => {
        const caller = rt.caller("assistant");
        const { official } = caller;
        const ops = opsOf(rt);
        const now = rt.now();
        // At most six runs a minute for one official.
        const recent = (ops.assistantStarts[official.id] ?? []).filter((t) => now - t < 60_000);
        if (recent.length >= RUNS_PER_MINUTE)
          throw new ApiError(
            "resource_exhausted",
            "Too many questions at once.",
            [],
            "assistant_rate_limit",
            undefined,
            Math.max(1, Math.ceil((recent[0]! + 60_000 - now) / 1000)),
          );
        if (context !== undefined) {
          const route = context.route;
          if (
            route !== undefined &&
            (typeof route !== "string" || !route.startsWith("/") || route.length > 200)
          )
            throw new ApiError("invalid_argument", "Some fields need another look.", [
              {
                field: "context.route",
                message: "A route starting with /, 200 characters at most.",
              },
            ]);
          refuseAPerson("context.route", route);
        }
        const computed = compute(question);
        ops.assistantStarts[official.id] = [...recent, now];
        const run: StoredAssistantRun = {
          runId: `run_${ops.assistantRuns.length + 1}`,
          official: official.id,
          startedAt: now,
          answer: computed,
          // The demo's "Connection lost" is the provider being down: the run does not get an answer.
          failure: rt.state.shows.connectionLost ? "provider_unavailable" : null,
          stoppedAt: null,
          ...(context ? { context } : {}),
        };
        ops.assistantRuns.push(run);
        return { runId: run.runId };
      }),

    getAssistantRun: ({ runId }) =>
      rt.read("getAssistantRun", () => runView(runOf(runId), rt.now())),

    stopAssistantRun: ({ runId, idempotencyKey }) =>
      rt.write("stopAssistantRun", idempotencyKey, () => {
        const run = runOf(runId);
        const now = rt.now();
        // A run already finished (or stopped) is answered as it is.
        if (run.stoppedAt === null && runView(run, now).state === "running") run.stoppedAt = now;
        return runView(run, now);
      }),

    sendAssistantDraft: (input) =>
      rt.write("sendAssistantDraft", input.idempotencyKey, () => {
        const caller = rt.caller("assistant");
        const { world, official } = caller;
        if (!world.profile.assistant.enabled)
          throw new ApiError(
            "failed_precondition",
            "The Assistant is off for this authority.",
            [],
            "assistant_off",
          );
        if (!official.can.useAssistant)
          throw new ApiError("permission_denied", "Your role cannot use the Assistant.");
        // The draft is worked out again for this caller: one they could not be given, or one
        // that goes to nobody, is the same answer as an unknown id.
        const question = Object.hasOwn(SENDABLE, input.draftId) ? SENDABLE[input.draftId] : null;
        const drafted = question ? answer(caller, question, rt.state) : null;
        const send = drafted?.kind === "draft" ? drafted.draft.send : undefined;
        if (!send) throw new ApiError("not_found", "Not found.");
        if (input.text !== undefined) {
          const text = input.text.trim();
          if (text.length < 1 || text.length > MAX_DRAFT_LENGTH)
            throw new ApiError("invalid_argument", "Some fields need another look.", [
              { field: "text", message: `1 to ${MAX_DRAFT_LENGTH} characters.` },
            ]);
          // Words a person edits into a draft never hold a person either.
          refuseAPerson("text", text);
        }
        const recipients: readonly AssistantRecipient[] = send.recipients;
        // Sent once: a second press answers the first sending. Nothing is sent anywhere.
        const mine = (rt.state.assistantDraftsSent[official.id] ??= {});
        mine[send.draftId] ??= world.now;
        rt.save();
        return { draftId: send.draftId, recipients, sentAt: mine[send.draftId]! };
      }),
  };
}
