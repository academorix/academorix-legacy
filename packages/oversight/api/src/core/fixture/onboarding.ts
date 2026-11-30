import type {
  BetaAccess,
  BetaGate,
  BetaInvitation,
  BetaRequestReceipt,
  HostingView,
  OnboardingApi,
  PilotAcademies,
  PilotAcademyRow,
  PilotPack,
  PilotReport,
  PilotSetup,
  PilotStepKey,
  PilotStepState,
  PlanBand,
  PlanBandId,
  PlanView,
  SignInHelp,
} from "../../contracts/onboarding";
import { BETA_INTERESTS, PILOT_STEPS } from "../../contracts/onboarding";
import type { Idempotent } from "../../contracts/common";
import { ApiError, type ApiFieldError } from "../errors";
import { LOCAL_TODAY, PILLARS, type AcademyKey, type OfficialKey } from "./base";
import {
  BETA_INVITATION,
  BETA_REQUEST_FIRST,
  BETA_REQUEST_YEAR,
  BETA_SEE_AS,
  DEMO_RESETS_AT,
  EXPIRED_SIGN_IN_LOCAL,
  EXPIRED_SIGN_IN_REFERENCE,
  PACK_OPTIONS,
  PILOT_FIRST_REPORT_DUE,
  PILOT_MEASURES,
  PILOT_NOT_INVITED,
  PILOT_NOTICE_DAYS,
  PILOT_OFFICIALS,
  PILOT_PACK_APPLIES_FROM,
  PILOT_SEEDS,
  QUOTE,
} from "./onboarding-data";
import { privacyFor } from "./privacy";
import { addDays, inReach } from "./reach";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World, WorldAcademy } from "./world";

/*
 * ONBOARDING domain on sample data. The beta gate and the sign-in by e-mail run before anyone is
 * signed in (they read the host's authority only); the pilot set-up and the plan need an
 * official with the capability. The sample world's twelve academies are the pilot; their
 * athletes are counts the privacy rules cut. The plan's numbers are integer minor units in the
 * profile's currency; the fees, the cell and the identity scheme are the authority's own
 * (./authorities.ts).
 */

const denied = () => new ApiError("permission_denied", "Your role cannot do this.");

/** A code is read by its letters and digits: a dash or a space between its groups does not matter. */
const normalise = (code: string) => code.replace(/[\s\-–]+/g, "").toUpperCase();

/** The address an official signs in with: `first.last` at the authority's own domain. */
function addressOf(world: World, key: OfficialKey): string {
  const words = world.def.officials[key].name.en
    .split(/\s+/)
    .filter((w) => !/^(dr|mr|ms|mrs)\.?$/i.test(w));
  const domain = world.def.access.emailDomains[0]!;
  return `${words[0]!.toLowerCase()}.${words[words.length - 1]!.toLowerCase()}@${domain}`;
}

/** The official an address belongs to: `first.last` or `f.last` at an authority domain. */
function officialOfAddress(world: World, email: string) {
  const [local, domain] = email.split("@");
  if (!domain || !world.def.access.emailDomains.includes(domain)) return undefined;
  return world.officials.find((o) => {
    const words = world.def.officials[o.key].name.en
      .split(/\s+/)
      .filter((w) => !/^(dr|mr|ms|mrs)\.?$/i.test(w));
    const first = words[0]!.toLowerCase();
    const last = words[words.length - 1]!.toLowerCase();
    return local === `${first}.${last}` || local === `${first[0]}.${last}`;
  });
}

const cleanEmail = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
const validEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);

function gateOf(rt: FixtureRuntime): BetaGate {
  if (!rt.state.shows.betaGate) return "off";
  return rt.state.onboarding.betaUnlocked ? "open" : "locked";
}

/** Signing in is refused while the gate asks for a code. */
export function requireOpenGate(rt: FixtureRuntime) {
  if (gateOf(rt) === "locked")
    throw new ApiError(
      "permission_denied",
      "Enter the invitation code first.",
      [],
      "beta_code_required",
    );
}

function betaAccess(rt: FixtureRuntime): BetaAccess {
  const world = rt.world();
  const { onboarding } = world.def;
  return {
    gate: gateOf(rt),
    authority: { shortName: world.authority.shortName, name: world.authority.name },
    hosts: onboarding.beta.hosts,
    demo: {
      codeMask: onboarding.beta.codeMask,
      validTo: onboarding.beta.validTo,
      academies: world.academies.length,
      resetsAt: DEMO_RESETS_AT,
    },
    officials: BETA_SEE_AS.map((key) => {
      const o = world.official(key);
      return { id: o.id, name: o.name, initials: o.initials, picture: o.picture, role: o.role };
    }),
    dataRegion: world.profile.dataRegion.label,
    idScheme: onboarding.idScheme,
  };
}

function invitation(rt: FixtureRuntime): BetaInvitation {
  const world = rt.world();
  const chair = world.official(BETA_INVITATION.invitedBy);
  const invitee = world.official(BETA_INVITATION.invitee);
  const stored = rt.state.onboarding.invitation;
  const ended = BETA_INVITATION.endsOn < LOCAL_TODAY;
  return {
    status: stored === "pending" && ended ? "ended" : stored,
    authority: { shortName: world.authority.shortName, name: world.authority.name },
    invitedBy: { ...world.officialRef(BETA_INVITATION.invitedBy), role: chair.role },
    to: {
      email: addressOf(world, BETA_INVITATION.invitee),
      role: invitee.role,
      allOfAuthority: true,
    },
    sentAt: world.at(BETA_INVITATION.sentAt),
    endsOn: BETA_INVITATION.endsOn,
    idScheme: world.def.onboarding.idScheme,
  };
}

/* --------------------------------------------------------------------------- hosting, plan */

function hostingOf(rt: FixtureRuntime): HostingView {
  const world = rt.world();
  const { onboarding } = world.def;
  return {
    choice: rt.state.onboarding.hosting,
    options: [
      { id: "shared", offered: true, feeMinor: null },
      { id: "dedicated", offered: true, feeMinor: onboarding.fees.dedicated },
      { id: "own", offered: false, feeMinor: null },
    ],
    cell: onboarding.cell,
    region: world.profile.dataRegion.label,
    providerRegion: onboarding.providerRegion,
    currency: world.profile.fineCurrency,
  };
}

const BAND_LIMITS: readonly [PlanBandId, number][] = [
  ["b250", 250],
  ["b1000", 1000],
  ["b5000", 5000],
  ["b20000", 20000],
];

function planOf(caller: Caller, rt: FixtureRuntime): PlanView {
  const { world } = caller;
  const { onboarding } = world.def;
  const bands: PlanBand[] = BAND_LIMITS.map(([id, upTo]) => ({
    id,
    upTo,
    feeMinor: onboarding.fees.bands[id],
    who: onboarding.bandWho[id],
  }));
  const band = bands.find((b) => b.upTo >= QUOTE.academies)!;
  const hosting = hostingOf(rt);
  const hostingMinor = hosting.choice === "dedicated" ? onboarding.fees.dedicated : null;
  const net = band.feeMinor + onboarding.fees.setup + (hostingMinor ?? 0);
  const vatMinor = Math.round((net * onboarding.fees.vatPercent) / 100);
  const accepted = rt.state.onboarding.quoteAccepted;
  const briefing = rt.state.onboarding.briefing;
  return {
    authority: { shortName: world.authority.shortName, name: world.authority.name },
    currency: world.profile.fineCurrency,
    academies: QUOTE.academies,
    band: band.id,
    bands,
    hosting,
    supportLine: onboarding.supportLine,
    quote: {
      reference: QUOTE.reference,
      validTo: QUOTE.validTo,
      preparedFor: world.officialRef("chair"),
      annualMinor: band.feeMinor,
      setupMinor: onboarding.fees.setup,
      hostingMinor,
      vatPercent: onboarding.fees.vatPercent,
      vatMinor,
      firstYearMinor: net + vatMinor,
      accepted: accepted
        ? { at: world.at(accepted.at), by: world.officialRef(accepted.by as OfficialKey) }
        : null,
    },
    contract: {
      termMonths: QUOTE.termMonths,
      officials: PILOT_OFFICIALS.total,
      offices: world.profile.organisation.offices.length,
    },
    briefingRequested: briefing
      ? { at: world.at(briefing.at), by: world.officialRef(briefing.by as OfficialKey) }
      : null,
    can: {
      accept: caller.official.can.managePlan && !accepted,
      chooseHosting: caller.official.can.managePlan || caller.official.can.setUpOversight,
    },
  };
}

/* --------------------------------------------------------------------------------- pilot */

const indexOfStep = (step: PilotStepKey) => PILOT_STEPS.indexOf(step);

function stepState(
  step: PilotStepKey,
  pilot: { current: PilotStepKey; done: PilotStepKey[]; finished: boolean },
): PilotStepState {
  if (pilot.done.includes(step)) return "done";
  if (!pilot.finished && step === pilot.current) return "current";
  // Officials need people to be approved elsewhere: until that is done the step waits to be finished.
  if (step === "officials") return "to_finish";
  if (indexOfStep(step) < indexOfStep(pilot.current)) return "to_finish";
  return "upcoming";
}

function packOf(world: World, rt: FixtureRuntime): PilotPack {
  const { pilot } = rt.state.onboarding;
  const weights = pilot.weights;
  return {
    version: "1",
    start: pilot.packStart,
    options: [
      {
        id: "establishment",
        standards: PACK_OPTIONS.establishment.standards,
        pillars: PACK_OPTIONS.establishment.pillars,
        gates: PACK_OPTIONS.establishment.gates,
        sport: null,
        fromRecords: PACK_OPTIONS.establishment.fromRecords,
      },
      {
        id: "specialist",
        standards: PACK_OPTIONS.specialist.standards,
        pillars: null,
        gates: null,
        sport: "swimming",
        fromRecords: null,
      },
      { id: "empty", standards: null, pillars: null, gates: null, sport: null, fromRecords: null },
    ],
    modelledOn: world.def.onboarding.modelledOn,
    pillars: PILLARS.map((p) => ({ key: p.key, weight: weights?.[p.key] ?? p.weight })),
    checks: {
      legalReference: "done",
      secondApprover: { official: world.officialRef("chair"), set: true },
      appliesFrom: PILOT_PACK_APPLIES_FROM,
      appliesFromState: pilot.done.includes("pack") ? "done" : "to_check",
      noticeDays: PILOT_NOTICE_DAYS,
    },
  };
}

function placesOf(world: World, a: WorldAcademy) {
  const seen = new Set<string>();
  const out: PilotAcademyRow["places"][number][] = [];
  for (const b of a.branches) {
    if (seen.has(b.areaId)) continue;
    seen.add(b.areaId);
    const area = world.profile.areas.find((x) => x.id === b.areaId);
    if (area) out.push(area.name);
  }
  return out;
}

function academiesOf(caller: Caller, rt: FixtureRuntime): PilotAcademies {
  const { world } = caller;
  const p = privacyFor(world.profile);
  const demoInvited = rt.state.onboarding.pilot.invited as AcademyKey[];
  const seeds = [
    ...PILOT_SEEDS,
    ...demoInvited.map((academy) => ({
      academy,
      link: "waiting" as const,
      on: LOCAL_TODAY,
      next: null,
    })),
  ].filter((s) => inReach(caller, world.academy(s.academy)));
  const rows: PilotAcademyRow[] = seeds.map((s) => {
    const a = world.academy(s.academy);
    const owner = world.def.owners[s.academy];
    return {
      academy: world.academyRef(s.academy),
      places: placesOf(world, a),
      athletes: a.athletes === null ? null : p.count(a.athletes),
      reportsThrough: a.reportsThrough,
      link: s.link,
      owner:
        s.link === "accepted"
          ? { name: owner.name, initials: owner.initials, picture: world.pictureOf(owner.name) }
          : null,
      on: s.on,
      next: s.link === "portal_set_up" ? PILOT_FIRST_REPORT_DUE : s.next,
    };
  });
  // The pilot list's order is the server's: accepted, waiting, portal set up, portal invited, import.
  const LINK_ORDER: Record<PilotAcademyRow["link"], number> = {
    accepted: 0,
    waiting: 1,
    portal_set_up: 2,
    portal_invited: 3,
    api_key: 4,
  };
  rows.sort((a, b) => LINK_ORDER[a.link] - LINK_ORDER[b.link]);
  const count = (...links: PilotAcademyRow["link"][]) =>
    rows.filter((r) => links.includes(r.link)).length;
  const notInvited = PILOT_NOT_INVITED.filter(
    (k) => !demoInvited.includes(k) && inReach(caller, world.academy(k)),
  );
  return {
    rows,
    counts: {
      accepted: count("accepted"),
      waiting: count("waiting"),
      portal: count("portal_set_up", "portal_invited"),
      portalSetUp: count("portal_set_up"),
      portalInvited: count("portal_invited"),
      importApi: count("api_key"),
    },
    invited: rows.length,
    inPilot: rows.length + notInvited.length,
    notInvited: notInvited.length,
    invitable: notInvited.map((k) => world.academyRef(k)),
  };
}

function reportOf(caller: Caller, academies: PilotAcademies): PilotReport {
  const { world } = caller;
  const m = PILOT_MEASURES;
  const pct = (part: number, of: number) => Math.round((part / of) * 100);
  const evidencePct = pct(m.evidence.reviewed, m.evidence.of);
  const questionsPct = pct(m.questions.answered, m.questions.of);
  return {
    weeks: 2,
    period: m.period,
    nextOn: m.nextOn,
    measures: [
      {
        key: "linked",
        value: academies.invited,
        of: academies.inPilot,
        target: m.linkedTarget,
        pct: null,
        met: academies.invited >= m.linkedTarget,
      },
      {
        key: "evidence_reviewed",
        value: m.evidence.reviewed,
        of: m.evidence.of,
        target: m.evidence.target,
        pct: evidencePct,
        met: evidencePct >= m.evidence.target,
      },
      {
        key: "inspections_on_tablet",
        value: m.inspections.done,
        of: null,
        target: m.inspections.target,
        pct: null,
        met: m.inspections.done >= m.inspections.target,
      },
      {
        key: "officials_signed_in",
        value: m.officials.signedIn,
        of: m.officials.of,
        target: m.officials.of,
        pct: null,
        met: m.officials.signedIn >= m.officials.of,
      },
      {
        key: "questions_answered",
        value: m.questions.answered,
        of: m.questions.of,
        target: m.questions.target,
        pct: questionsPct,
        met: questionsPct >= m.questions.target,
      },
    ],
    recipients: (["chair", "licensing"] as const).map((k) => ({
      ...world.officialRef(k),
      role: world.official(k).role,
    })),
    floor: world.profile.minCount,
  };
}

function pilotOf(caller: Caller, rt: FixtureRuntime): PilotSetup {
  const { world, official } = caller;
  const { pilot } = rt.state.onboarding;
  const academies = academiesOf(caller, rt);
  return {
    authority: { shortName: world.authority.shortName, name: world.authority.name },
    // The pilot office is the one the first sample academy belongs to.
    pilotOffice: {
      id: world.academy("elite").officeId,
      name: world.profile.organisation.offices.find((o) => o.id === world.academy("elite").officeId)
        ?.name ?? { en: "" },
    },
    offices: world.profile.organisation.offices.length,
    academiesInPilot: academies.inPilot,
    steps: PILOT_STEPS.map((step) => ({
      step,
      state: stepState(step, pilot),
      done: pilot.done.includes(step),
    })),
    current: pilot.current,
    savedAt: pilot.savedAt,
    finished: pilot.finished,
    hosting: hostingOf(rt),
    officials: {
      total: PILOT_OFFICIALS.total,
      approved: PILOT_OFFICIALS.approved,
      idScheme: world.def.onboarding.idScheme,
    },
    pack: packOf(world, rt),
    academies,
    report: reportOf(caller, academies),
    can: { edit: official.can.setUpOversight },
  };
}

const requirePilot = (caller: Caller) => {
  if (!caller.official.can.setUpOversight) throw denied();
};

/* ---------------------------------------------------------------------------- the adapter */

export function onboardingFixture(rt: FixtureRuntime): OnboardingApi {
  return {
    getBetaAccess: () => rt.read("getBetaAccess", () => betaAccess(rt)),

    redeemBetaCode: ({ code, officialId, idempotencyKey }) =>
      rt.write("redeemBetaCode", idempotencyKey, () => {
        const world = rt.world();
        const { beta } = world.def.onboarding;
        const given = normalise(String(code ?? ""));
        // The sample code, or the same code as the board shows it (its middle hidden).
        if (given !== normalise(beta.code) && given !== normalise(beta.codeMask))
          throw new ApiError(
            "permission_denied",
            "That code is not valid or has ended.",
            [],
            "code_invalid",
          );
        const official = BETA_SEE_AS.map((k) => world.official(k)).find((o) => o.id === officialId);
        if (!official)
          throw new ApiError("invalid_argument", "Choose who to open the demo as.", [
            { field: "officialId", message: "Choose who to open the demo as." },
          ]);
        rt.state.onboarding.betaUnlocked = true;
        rt.signIn(official.id);
      }),

    requestBetaAccess: (input) =>
      rt.write("requestBetaAccess", input.idempotencyKey, (): BetaRequestReceipt => {
        const details: ApiFieldError[] = [];
        const name = String(input.name ?? "").trim();
        const role = String(input.role ?? "").trim();
        const email = cleanEmail(input.email);
        const authority = String(input.authority ?? "").trim();
        if (name.length < 2) details.push({ field: "name", message: "Enter your name." });
        if (role.length < 2) details.push({ field: "role", message: "Enter your role." });
        if (!validEmail(email)) details.push({ field: "email", message: "Enter a work address." });
        if (authority.length < 2)
          details.push({ field: "authority", message: "Enter your authority." });
        if (!["250", "1000", "5000", "20000"].includes(input.academies))
          details.push({ field: "academies", message: "Choose a size." });
        const interests = Array.isArray(input.interests) ? input.interests : [];
        if (interests.some((i) => !(BETA_INTERESTS as readonly string[]).includes(i)))
          details.push({ field: "interests", message: "Choose from the list." });
        if (details.length) throw new ApiError("invalid_argument", "Check the form.", details);
        const n = BETA_REQUEST_FIRST + rt.state.onboarding.betaRequests.length;
        const reference = `OA-${BETA_REQUEST_YEAR}-${String(n).padStart(4, "0")}`;
        rt.state.onboarding.betaRequests = [
          ...rt.state.onboarding.betaRequests,
          { reference, name, email, at: rt.world().now },
        ];
        return {
          reference,
          firstName: name.split(/\s+/)[0]!,
          email,
          replyBy: addDays(LOCAL_TODAY, 4),
          sent: false,
        };
      }),

    getBetaInvitation: () => rt.read("getBetaInvitation", () => invitation(rt)),

    answerBetaInvitation: ({ accept, idempotencyKey }) =>
      rt.write("answerBetaInvitation", idempotencyKey, () => {
        const before = invitation(rt);
        if (before.status === "ended")
          throw new ApiError("failed_precondition", "The invitation has ended.", [], "ended");
        if (before.status !== "pending")
          throw new ApiError(
            "failed_precondition",
            "The invitation was answered.",
            [],
            "already_answered",
          );
        rt.state.onboarding.invitation = accept ? "accepted" : "declined";
        if (accept) {
          requireOpenGate(rt);
          rt.signIn(rt.world().official(BETA_INVITATION.invitee).id);
        }
        return invitation(rt);
      }),

    getSignInHelp: () =>
      rt.read("getSignInHelp", (): SignInHelp => {
        const w = rt.world();
        return {
          authority: { shortName: w.authority.shortName },
          domains: w.def.access.emailDomains,
          ownerIdScheme: w.def.onboarding.idScheme,
          passkeys: true,
        };
      }),

    startEmailSignIn: ({ email, method, idempotencyKey }) =>
      rt.write("startEmailSignIn", idempotencyKey, () => {
        requireOpenGate(rt);
        const w = rt.world();
        const address = cleanEmail(email);
        if (!validEmail(address))
          throw new ApiError("invalid_argument", "Enter a work address.", [
            { field: "email", message: "Enter a work address." },
          ]);
        const domain = address.split("@")[1]!;
        const own = w.def.access.emailDomains.includes(domain);
        if (method === "passkey") {
          if (own)
            throw new ApiError(
              "failed_precondition",
              "Use the authority's own account.",
              [],
              "use_directory",
            );
          // Passkeys are for invited reviewers; none is invited in the sample world.
          throw new ApiError("not_found", "Not found.");
        }
        if (!own)
          throw new ApiError(
            "invalid_argument",
            "Use the address of your authority.",
            [{ field: "email", message: "Use the address of your authority." }],
            "not_directory",
          );
        if (address.split("@")[0] === EXPIRED_SIGN_IN_LOCAL)
          return { outcome: "expired" as const, reference: EXPIRED_SIGN_IN_REFERENCE };
        const official = officialOfAddress(w, address);
        if (!official || address === w.def.onboarding.beta.noRoleEmail)
          return {
            outcome: "no_role" as const,
            account: address,
            administrators: (["licensing", "chair"] as const).map((k) => ({
              ...w.officialRef(k),
              role: w.official(k).role,
            })),
          };
        rt.signIn(official.id);
        return { outcome: "signed_in" as const };
      }),

    askForAccess: ({ email, idempotencyKey }) =>
      rt.write("askForAccess", idempotencyKey, () => {
        const address = cleanEmail(email);
        if (!validEmail(address))
          throw new ApiError("invalid_argument", "Enter a work address.", [
            { field: "email", message: "Enter a work address." },
          ]);
        rt.state.onboarding.accessAsks = {
          ...rt.state.onboarding.accessAsks,
          [address]: rt.world().now,
        };
      }),

    getPilotSetup: () =>
      rt.read("getPilotSetup", () => {
        const caller = rt.caller();
        requirePilot(caller);
        return pilotOf(caller, rt);
      }),

    savePilotStep: (input) =>
      rt.write("savePilotStep", input.idempotencyKey, () => {
        const caller = rt.caller();
        requirePilot(caller);
        const { pilot } = rt.state.onboarding;
        if (!PILOT_STEPS.includes(input.step) || (input.next && !PILOT_STEPS.includes(input.next)))
          throw new ApiError("invalid_argument", "Unknown step.");
        if (input.hosting) {
          if (input.hosting !== "shared" && input.hosting !== "dedicated")
            throw new ApiError("invalid_argument", "Choose where the data lives.");
          rt.state.onboarding.hosting = input.hosting;
        }
        if (input.pack?.start) {
          if (!["establishment", "specialist", "empty"].includes(input.pack.start))
            throw new ApiError("invalid_argument", "Choose a starting point.");
          pilot.packStart = input.pack.start;
        }
        if (input.pack?.weights) {
          const w = input.pack.weights;
          const keys = PILLARS.map((p) => p.key as string);
          const sum = keys.reduce((n, k) => n + (Number.isInteger(w[k]) ? w[k]! : NaN), 0);
          if (Object.keys(w).some((k) => !keys.includes(k)) || Number.isNaN(sum) || sum !== 100)
            throw new ApiError(
              "invalid_argument",
              "The weights add up to 100.",
              [{ field: "weights", message: "The weights add up to 100." }],
              "weights_sum",
            );
          if (keys.some((k) => w[k]! < 0))
            throw new ApiError("invalid_argument", "A weight is not negative.", [
              { field: "weights", message: "A weight is not negative." },
            ]);
          pilot.weights = { ...w };
        }
        const done = new Set(pilot.done);
        if (input.done) done.add(input.step);
        else done.delete(input.step);
        pilot.done = PILOT_STEPS.filter((s) => done.has(s));
        pilot.current = input.next ?? pilot.current;
        pilot.finished = input.step === "report" && input.done === true;
        pilot.savedAt = rt.world().now;
        return pilotOf(caller, rt);
      }),

    invitePilotAcademies: ({ academyIds, idempotencyKey }) =>
      rt.write("invitePilotAcademies", idempotencyKey, () => {
        const caller = rt.caller();
        requirePilot(caller);
        const before = academiesOf(caller, rt);
        const ids = [...new Set(academyIds)];
        if (!ids.length)
          throw new ApiError("invalid_argument", "Choose at least one academy.", [
            { field: "academyIds", message: "Choose at least one academy." },
          ]);
        // An academy that is not on the list answers like one that does not exist.
        const keys = ids.map((id) => {
          const hit = before.invitable.find((a) => a.id === id);
          if (!hit) throw new ApiError("not_found", "Not found.");
          return id.replace(/^aca_/, "");
        });
        rt.state.onboarding.pilot.invited = [...rt.state.onboarding.pilot.invited, ...keys];
        rt.state.onboarding.pilot.savedAt = rt.world().now;
        return pilotOf(caller, rt);
      }),

    getPlan: () =>
      rt.read("getPlan", () => {
        const caller = rt.caller();
        if (!caller.official.can.managePlan) throw denied();
        return planOf(caller, rt);
      }),

    chooseHosting: ({ choice, idempotencyKey }) =>
      rt.write("chooseHosting", idempotencyKey, () => {
        const caller = rt.caller();
        if (!caller.official.can.managePlan && !caller.official.can.setUpOversight) throw denied();
        if (choice !== "shared" && choice !== "dedicated")
          throw new ApiError("invalid_argument", "Choose where the data lives.");
        if (rt.state.onboarding.quoteAccepted)
          throw new ApiError(
            "failed_precondition",
            "The quote was accepted: hosting is changed with the contract.",
            [],
            "quote_accepted",
          );
        rt.state.onboarding.hosting = choice;
        return planOf(caller, rt);
      }),

    acceptQuote: ({ idempotencyKey }: Idempotent) =>
      rt.write("acceptQuote", idempotencyKey, () => {
        const caller = rt.caller();
        if (!caller.official.can.managePlan) throw denied();
        if (rt.state.onboarding.quoteAccepted)
          throw new ApiError(
            "failed_precondition",
            "The quote was already accepted.",
            [],
            "already_accepted",
          );
        rt.state.onboarding.quoteAccepted = {
          at: caller.world.now.slice(0, 19),
          by: caller.official.key,
        };
        return planOf(caller, rt);
      }),

    requestBriefing: ({ idempotencyKey }: Idempotent) =>
      rt.write("requestBriefing", idempotencyKey, () => {
        const caller = rt.caller();
        if (!caller.official.can.managePlan) throw denied();
        rt.state.onboarding.briefing = {
          at: caller.world.now.slice(0, 19),
          by: caller.official.key,
        };
        return planOf(caller, rt);
      }),
  };
}
