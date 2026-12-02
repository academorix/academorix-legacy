import type { IsoDateTime } from "../../contracts/common";
import type { FirstRunView, SetupApi, SetupWaiting } from "../../contracts/setup";
import { ApiError } from "../errors";
import { LOCAL_TODAY, type AcademyKey, type OfficialKey } from "./base";
import { addDays } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World } from "./world";

/*
 * SETUP domain on sample data: the sample world as it stood on the authority's first day
 * (board CcFirstRun). The twelve academies the sample world names are the ones invited: five
 * have linked, three report through the portal and four have not accepted yet. Nothing here is
 * a figure about children: there are none before the first night.
 */

/** The guide's steps (board CcFirstRun: "4 of 6 steps done"). */
const STEPS = { done: 4, of: 6 } as const;
/** The day the pack was published and the invitations went out. */
export const STARTED_ON = "2026-11-12";
const PACK = { version: "1", publishedOn: STARTED_ON, standards: 28 } as const;
/** The first requirements are due from this day. */
const EVIDENCE_DUE_FROM = "2026-12-01";
/** Invited academies that have not accepted the link yet. */
export const WAITING: readonly AcademyKey[] = ["falcons", "karate", "padel", "swim_new"];

/** The night after today, at the hour the figures are worked out. */
const firstFiguresAt = (world: World): IsoDateTime =>
  world.at(`${addDays(LOCAL_TODAY, 1)}T02:00:00`);

/** What the session says about an unfinished set-up. */
export const setupOf = (world: World) => ({ ...STEPS, firstFiguresAt: firstFiguresAt(world) });

function setupFinished(): ApiError {
  return new ApiError(
    "failed_precondition",
    "The authority's set-up is finished.",
    [],
    "setup_finished",
  );
}

function waitingOf({ world, official }: Caller, state: FixtureState): SetupWaiting {
  // Cut to reach first: an academy outside it is not named and not counted.
  const academies = WAITING.map((key) => world.academy(key)).filter((a) =>
    official.leaves.includes(a.leaf),
  );
  const reminded = state.setupReminder;
  return {
    academies: academies.map((a) => ({ id: a.id, name: a.name })),
    invitedOn: STARTED_ON,
    reminded: reminded
      ? { on: reminded.on, by: world.officialRef(reminded.by as OfficialKey) }
      : null,
    canRemind: official.can.planLicences && academies.length > 0 && reminded?.on !== LOCAL_TODAY,
  };
}

function view(caller: Caller, state: FixtureState): FirstRunView {
  const { world, official } = caller;
  const invited = world.academies.filter((a) => official.leaves.includes(a.leaf));
  const waiting = invited.filter((a) => WAITING.includes(a.key));
  const onPortal = invited.filter((a) => !WAITING.includes(a.key) && a.reportsThrough === "portal");
  const linked = invited.length - waiting.length - onPortal.length;
  return {
    steps: STEPS,
    firstFiguresAt: firstFiguresAt(world),
    academies: {
      invited: invited.length,
      linked,
      onPortal: onPortal.length,
      waiting: waiting.length,
    },
    pack: PACK,
    evidence: {
      academies: linked,
      requirementsEach: PACK.standards,
      dueFrom: EVIDENCE_DUE_FROM,
    },
    waiting: waitingOf(caller, state),
  };
}

export function setupFixture(rt: FixtureRuntime): SetupApi {
  return {
    getFirstRun: () =>
      rt.read("getFirstRun", () => {
        const caller = rt.caller("overview");
        if (!rt.state.shows.firstRun) throw setupFinished();
        return view(caller, rt.state);
      }),

    remindWaitingAcademies: ({ idempotencyKey }) =>
      rt.write("remindWaitingAcademies", idempotencyKey, () => {
        const caller = rt.caller("overview");
        if (!caller.official.can.planLicences)
          throw new ApiError("permission_denied", "Your role cannot send this reminder.");
        if (!rt.state.shows.firstRun) throw setupFinished();
        const before = waitingOf(caller, rt.state);
        if (!before.academies.length)
          throw new ApiError(
            "failed_precondition",
            "No invited academy is waiting.",
            [],
            "nothing_waiting",
          );
        if (before.reminded?.on === LOCAL_TODAY)
          throw new ApiError(
            "failed_precondition",
            "A reminder was already sent today.",
            [],
            "already_reminded",
          );
        rt.state.setupReminder = { by: caller.official.key, on: LOCAL_TODAY };
        return waitingOf(caller, rt.state);
      }),
  };
}
