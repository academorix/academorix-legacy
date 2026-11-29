import type { InspectionKind, SportKey } from "../contracts/common";
import { GENERIC_SPORT } from "../core/sports";
import type {
  PublicInspectionResult,
  PublicRegisterCard,
  PublicRegisterEntry,
  RegisterApi,
} from "../contracts/register";
import { ApiError } from "../core/errors";
import { decodeCursor, encodeCursor } from "./paging";
import { BRANCHES, LICENCE_CONDITIONS, LICENCE_FIRST } from "./academies-data";
import { BASE_ACADEMIES, LEAVES, type AcademyKey } from "./base";
import { CASE_SEEDS, caseStanding, licenceAfterAppeal } from "./cases-data";
import { figuresOf, LEAF_CLUSTERS } from "./figures";
import { addDays, notFound } from "./reach";
import type { FixtureRuntime, FixtureState } from "./runtime";
import { hasNamedLead } from "./safeguarding";
import { standardsResultsShown } from "./shows";
import type { World, WorldAcademy } from "./world";

/*
 * REGISTER domain on sample data: the public register. No session and no reach: these calls
 * never ask who is calling. Level A only: nothing here reads a score, a count of children or
 * staff, a person's name, a notice or a fine.
 */

interface PublicSeed {
  /** Ages of each sport the academy offers, in the order of its sports. */
  ages: readonly (readonly [from: number, to: number])[];
  /** Inspections whose report is final, newest first. */
  inspections: readonly (readonly [
    date: string,
    kind: InspectionKind,
    result: PublicInspectionResult,
  ])[];
  credentials?: "renewal_in_progress";
  changed?: { on: string; from: "meets" | "improving"; reasonKey: string };
}

/** What each academy's public page says. The boards give eight of them; the rest are the fixture's. */
const PUBLIC: Record<Exclude<AcademyKey, "handball">, PublicSeed> = {
  elite: {
    ages: [
      [5, 17],
      [4, 14],
      [6, 17],
      [6, 17],
    ],
    inspections: [
      ["2026-05-12", "planned", "minor_findings_put_right"],
      ["2025-06-18", "renewal", "no_findings"],
    ],
    credentials: "renewal_in_progress",
  },
  ace_tennis: {
    ages: [[5, 17]],
    inspections: [["2026-09-08", "planned", "findings_being_put_right"]],
  },
  swim_new: { ages: [[4, 12]], inspections: [["2026-09-28", "planned", "no_findings"]] },
  falcons: {
    ages: [[7, 17]],
    inspections: [["2026-09-23", "planned", "findings_being_put_right"]],
    changed: { on: "2026-10-01", from: "meets", reasonKey: "sessions_over_ratio" },
  },
  gymnastics: {
    ages: [[4, 16]],
    inspections: [["2026-07-07", "planned", "minor_findings_put_right"]],
  },
  karate: { ages: [[6, 17]], inspections: [["2026-10-21", "planned", "serious_finding"]] },
  padel: { ages: [[8, 17]], inspections: [["2026-09-12", "planned", "no_findings"]] },
  dunes: { ages: [[4, 14]], inspections: [["2026-06-17", "planned", "no_findings"]] },
  football_portal: {
    ages: [[5, 17]],
    inspections: [["2026-11-04", "planned", "minor_findings"]],
  },
  trail: { ages: [[8, 17]], inspections: [["2026-03-19", "renewal", "minor_findings_put_right"]] },
  volleyball: {
    ages: [[9, 17]],
    inspections: [["2026-04-22", "planned", "findings_being_put_right"]],
  },
};

/** Academies on the register per sport (the board gives swimming; the rest are the fixture's). */
const BY_SPORT: Record<SportKey, number> = {
  football: 71,
  swimming: 38,
  tennis: 19,
  basketball: 16,
  karate: 21,
  volleyball: 9,
  handball: 5,
  padel: 7,
  athletics: 8,
  gymnastics: 17,
  generic: 3,
};

const slugOf = (a: WorldAcademy) =>
  a.name.en
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Academies the register lists by name: every named one that holds or held a licence. */
const listed = (world: World) => world.academies.filter((a) => a.licence.status !== "applicant");

/** The appeal an academy has in progress against a measure, from its case. */
function appealOf(world: World, state: FixtureState, academy: AcademyKey) {
  for (const seed of CASE_SEEDS) {
    if (seed.academy !== academy) continue;
    const c = caseStanding(state, seed);
    const a = c.appeal;
    // Only an appeal heard (not one waiting as late, not one decided) shows beside a measure.
    if (!c.closed && a && (a.status === "in_progress" || a.status === "decision_proposed"))
      return { decisionDue: addDays(a.filedOn, world.profile.appealDecisionDays) };
  }
  return null;
}

/** The licence as the register shows it: a decided appeal may have varied or lifted the measure. */
function licenceOf(state: FixtureState, a: WorldAcademy) {
  const after = licenceAfterAppeal(state, a.key);
  return { status: after?.status ?? a.licence.status, date: after?.date ?? a.licence.date };
}

/** The day standards results join the register when the demo shows it before its first cycle. */
const STANDARDS_RESULTS_FROM = "2027-06-30";
const standardsShown = standardsResultsShown;

function card(world: World, a: WorldAcademy, state: FixtureState): PublicRegisterCard {
  const seed = PUBLIC[a.key as keyof typeof PUBLIC];
  const last = seed.inspections[0];
  return {
    slug: slugOf(a),
    name: a.name,
    areaId: a.areaId,
    areaIds: [...new Set(a.branches.map((b) => b.areaId))],
    place: a.place,
    sports: a.sports,
    ages: {
      from: Math.min(...seed.ages.map((x) => x[0])),
      to: Math.max(...seed.ages.map((x) => x[1])),
    },
    licence: {
      number: a.licence.number,
      status: licenceOf(state, a).status,
      validTo: a.licence.validTo,
      pausedUntil: licenceOf(state, a).status === "paused" ? licenceOf(state, a).date : undefined,
      appealInProgress: appealOf(world, state, a.key) !== null,
    },
    // Decided here, by "the server": before the first cycle no band word leaves this function.
    band: standardsShown(state) ? a.band : null,
    lastInspection: last ? { date: last[0], result: last[2] } : null,
    safeguardingLeadNamed: hasNamedLead(a.key),
    branches: a.branches.length,
    places: a.branches.map((b) => b.at),
  };
}

function entry(world: World, a: WorldAcademy, state: FixtureState): PublicRegisterEntry {
  const seed = PUBLIC[a.key as keyof typeof PUBLIC];
  const appeal = appealOf(world, state, a.key);
  const licence = licenceOf(state, a);
  const provisional = a.band === "provisional";
  return {
    ...card(world, a, state),
    standards: !standardsShown(state)
      ? null
      : {
          band: a.band,
          period: provisional ? undefined : { from: "2026-07-01", to: "2026-09-30" },
          publishedOn: provisional ? undefined : "2026-10-01",
          nextDue: "2027-01",
          changed: seed.changed
            ? {
                on: seed.changed.on,
                from: seed.changed.from,
                reason: { key: seed.changed.reasonKey },
              }
            : undefined,
        },
    measure:
      licence.status === "paused" && licence.date
        ? {
            kind: "pause_new_members",
            until: licence.date,
            standardKey: "people.background_check",
            notMetOn: seed.inspections[0]![0],
            appeal: { inProgress: appeal !== null, decisionBy: appeal?.decisionDue },
          }
        : undefined,
    conditions: LICENCE_CONDITIONS[a.key] ?? [],
    people: {
      safeguardingLeadNamed: hasNamedLead(a.key),
      backgroundChecks: licence.status === "paused" ? "not_met" : "valid_for_all",
      credentials: seed.credentials ?? "valid",
    },
    branchList: a.branches.map((b, i) => {
      const own = BRANCHES[a.key]?.[i];
      return {
        id: b.id,
        name: b.name,
        areaId: b.areaId,
        at: b.at,
        premises: (own?.premises.status ?? "approved") === "approved" ? "approved" : "in_review",
        sports: own?.sports ? own.sports.map((n) => a.sports[n]!) : a.sports,
      };
    }),
    inspections: seed.inspections.map(([date, kind, result]) => ({ date, kind, result })),
    firstLicensedYear: Number(
      (LICENCE_FIRST[a.key]?.on ?? BASE_ACADEMIES[a.key].licence.serial).slice(0, 4),
    ),
    sportsAges: a.sports.map((sport, i) => {
      const [from, to] = seed.ages[i] ?? seed.ages[0]!;
      return { sport, from, to };
    }),
    website: `https://${slugOf(a)}.example`,
    badge: standardsShown(state) && (a.band === "meets" || a.band === "improving"),
    updatedAt: world.workedOutAt,
  };
}

export function registerFixture(rt: FixtureRuntime): RegisterApi {
  return {
    searchRegister: ({ q, sport, areaId, cursor, limit = 25 } = {}) =>
      rt.read("searchRegister", () => {
        const world = rt.world();
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        // An area the profile does not have finds nothing; it is not an error on a public page.
        const leaves = areaId === undefined ? LEAVES : (world.leavesOf(areaId) ?? []);
        const areas = leaves.map((l) => world.areaOf[l].id);
        const needle = q?.trim().toLowerCase() ?? "";
        const named = listed(world)
          .filter(
            (a) =>
              (areaId === undefined || a.branches.some((b) => areas.includes(b.areaId))) &&
              (!sport || a.sports.includes(sport)) &&
              (!needle ||
                a.licence.number.toLowerCase().includes(needle) ||
                Object.values(a.name).some((n) => n.toLowerCase().includes(needle))),
          )
          .sort((x, y) => x.name.en.localeCompare(y.name.en));
        const start = decodeCursor(cursor, named.length);
        // The register holds every academy; the sample world names twelve. A search by words
        // finds the named ones only; an area or a sport counts all of its academies.
        const inAreas = leaves.reduce((n, l) => n + LEAF_CLUSTERS[l].academies, 0);
        const everywhere = figuresOf(LEAVES).academies;
        const counted = needle
          ? named.length
          : sport
            ? Math.round((BY_SPORT[sport] * inAreas) / everywhere)
            : inAreas;
        return {
          items: named.slice(start, start + limit).map((a) => card(world, a, rt.state)),
          nextCursor: start + limit < named.length ? encodeCursor(start + limit) : undefined,
          total: Math.max(named.length, counted),
          updatedAt: world.workedOutAt,
        };
      }),

    getRegisterEntry: ({ slug }) =>
      rt.read("getRegisterEntry", () => {
        const world = rt.world();
        const a = listed(world).find((x) => slugOf(x) === slug);
        if (!a) throw notFound();
        return entry(world, a, rt.state);
      }),

    getRegisterContext: () =>
      rt.read("getRegisterContext", () => {
        const world = rt.world();
        const { profile } = world;
        return {
          authority: world.authority,
          profile: {
            country: profile.country,
            levels: profile.levels,
            areas: [...profile.areas].sort(
              (a, b) =>
                a.level - b.level || a.name.en.localeCompare(b.name.en) || a.id.localeCompare(b.id),
            ),
            terms: profile.terms,
            termOverrides: profile.termOverrides,
            languages: profile.languages,
            calendars: profile.calendars,
            timeZone: profile.timeZone,
            map: profile.map,
            sports: profile.sports,
            ages: profile.ages,
          },
          emergencyNumbers: profile.emergencyNumbers,
          contact: { ...world.def.contact, replyWithinWorkingDays: 2 },
          standardsResults: standardsShown(rt.state)
            ? ({ shown: true } as const)
            : ({ shown: false, from: STANDARDS_RESULTS_FROM } as const),
          academies: figuresOf(LEAVES).academies,
          sports: (Object.keys(BY_SPORT) as SportKey[]).filter((s) => s !== GENERIC_SPORT),
          updatedAt: world.workedOutAt,
          environment: "beta" as const,
        };
      }),
  };
}

/** The register's own pieces, for the call centre's desk, which reads the same public facts. */
export {
  card as registerCard,
  entry as registerEntry,
  listed as registeredAcademies,
  slugOf as registerSlug,
};
