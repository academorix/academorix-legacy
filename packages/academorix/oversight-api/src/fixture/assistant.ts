import type {
  AssistantAnswer,
  AssistantApi,
  AssistantBlock,
  AssistantRefusalReason,
  AssistantSource,
  AssistantSuggestion,
} from "../contracts/assistant";
import type { Count } from "../contracts/common";
import { ApiError } from "../core/errors";
import { ACADEMY_STANDING, LEAVES, OFFICES, type AcademyKey, type OfficeSlot } from "./base";
import { figuresOf, officeFigures, TOP_SPORTS } from "./figures";
import { wholeOffices } from "./overview";
import { privacyFor } from "./privacy";
import { inReach } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import { triageTimesShared } from "./shows";

/*
 * ASSISTANT domain on sample data. Canned: nothing is sent to any service. Each answer is put
 * together from the same figures the caller's screens show, cut to their reach and suppressed,
 * so the Assistant can never say more than the official may see. It never names a child.
 */

const MAX_LENGTH = 500;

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
] as const;
type QuestionId = (typeof SUGGESTIONS)[number];

/** The academy the suggested question that must be refused is about. */
const INCIDENT_ACADEMY: AcademyKey = "elite";

function suggestions({ world }: Caller): AssistantSuggestion[] {
  const params: Partial<Record<QuestionId, AssistantSuggestion["params"]>> = {
    first_aid_expired: { officeId: world.officeOf[FIRST_AID_OFFICE].id },
    child_in_incident: { academyId: world.academy(INCIDENT_ACADEMY).id },
  };
  return SUGGESTIONS.map((id) => ({
    id,
    textKey: id,
    params: params[id],
    kind: id === "draft_monthly_brief" ? "draft" : "question",
  }));
}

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
                  columnKeys: ["figure", "value"],
                  rows: [
                    {
                      label: { type: "text", text: { key: "figure.incidents_12_months" } },
                      cells: [
                        {
                          type: "safety",
                          count: p.banded(ACADEMY_STANDING[a.key].incidents12Months, false),
                        },
                      ],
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

export function assistantFixture(rt: FixtureRuntime): AssistantApi {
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
          suggestions: enabled ? suggestions(caller) : [],
          maxLength: MAX_LENGTH,
        };
      }),

    askAssistant: (input) =>
      rt.write("askAssistant", input.idempotencyKey, (): AssistantAnswer => {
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
          const id = SUGGESTIONS.find((s) => s === input.questionId);
          if (!id) throw new ApiError("not_found", "Not found.");
          return answer(caller, id, rt.state);
        }
        const text = ("text" in input ? input.text : "")?.trim() ?? "";
        if (text.length < 1 || text.length > MAX_LENGTH)
          throw new ApiError("invalid_argument", "Some fields need another look.", [
            { field: "text", message: `1 to ${MAX_LENGTH} characters.` },
          ]);
        const found = match(text);
        if (found === null) return { kind: "unknown", questionId: null, text: { key: "unknown" } };
        if (found === "child_name")
          return refusal(null, "child_name", {
            pointer: { type: "named_record_request", route: "/requests" },
          });
        if (found === "enforcement_decision") return refusal(null, "enforcement_decision");
        if (found === "outside_reach" || found === "outside_role") return refusal(null, found);
        const canned = answer(caller, found, rt.state);
        // A free question keeps no suggestion's id.
        return { ...canned, questionId: null } as AssistantAnswer;
      }),
  };
}
