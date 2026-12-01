import { demoAssertionOf, handshakeCodeOf } from "../core/fixture/demo-proofs";
import { SCAN_MS } from "../core/fixture/files";
import { publicCodeOf } from "../core/fixture/handshake";
import { licenceCodeOf } from "../core/fixture/presence";
import type { OversightMethod } from "../core/http/routes";
import { sha256Hex, uploadBytes } from "../index";
import { actorsFor, makeWorld, signIn, type Actor, type World } from "./http-parity-kit";

/*
 * What each call is made with in the parity harness (not a test file). A call with no entry is made
 * with its path parameters set to `x` and an idempotency key: the 96 reads with no input and the
 * calls the harness refuses identically. Every other call has an input built on its own world, so a
 * prerequisite (a half-done sign-in, a registered passkey, an upload) is made on both worlds first.
 * The ids are those of the sample world; `peek` reads more of them from a world nobody changes.
 */

export type Input = Record<string, unknown> | undefined;

export interface Case {
  /** The input, made on each world. `key` is the idempotency key of the call. */
  input?: (w: W, key: string) => Promise<Input> | Input;
  /** Try only these actors (default: the sessions the route takes, then nobody). */
  as?: Actor[];
  /** The fixture holds governed actions for approval. */
  enforced?: boolean;
  /** Not driven, and why. */
  skip?: string;
  /** Removes what two worlds make differently on purpose (a secret's random prefix). */
  scrub?: (value: unknown) => unknown;
}

// oxlint-disable-next-line typescript/no-explicit-any -- the parity harness reads and prepares through the fixture's own adapter, where ids and shapes are found at run time, not typed: loose on purpose
type Api = any;
/** A world whose direct adapter is read loosely (ids and shapes are found, not typed). */
type W = Omit<World, "api"> & { api: Api };

const PUBLIC: Actor[] = [{ kind: "public" }];

const peeked = new Map<string, Promise<World>>();
/** A world of the given role that nothing writes to: ids and shapes are read from it. */
export function peek(role: string): Promise<Api> {
  if (!peeked.has(role))
    peeked.set(
      role,
      makeWorld(role === "portal" ? { kind: "portal" } : { kind: "official", role }),
    );
  return peeked.get(role)!.then((w) => w.api);
}

/** Runs `fn` as another sample official on the direct adapter, then signs the actor back in. */
async function asOfficial<T>(w: W, role: string, fn: (api: Api) => Promise<T>): Promise<T> {
  const demo = w.api.demo!;
  const who = (await demo.listDemoOfficials()).find((o: Api) => o.role === role)!;
  await demo.signInAs({ officialId: who.id, idempotencyKey: `${role}-prep-${Math.random()}` });
  try {
    return await fn(w.api);
  } finally {
    await signIn(w as World, w.actor);
  }
}

/** A file, made the way a browser makes one: ticket, bytes to the store, completion, the scan's time. */
async function upload(
  w: W,
  purpose: string,
  fileName: string,
  contentType: string,
  text: string,
  key: string,
): Promise<Api> {
  const bytes = new TextEncoder().encode(text);
  const ticket = await w.api.createUpload({
    purpose,
    fileName,
    contentType,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    idempotencyKey: `${key}-ticket`,
  });
  await uploadBytes(ticket, new Blob([bytes as BlobPart]));
  const file = await w.api.completeUpload({
    uploadId: ticket.uploadId,
    idempotencyKey: `${key}-done`,
  });
  w.clock.now += SCAN_MS + 1;
  return w.api.getFile({ fileId: file.fileId });
}

/** The first checklist item of the visit that is on site. */
async function itemOf(w: W): Promise<string> {
  const ch = await w.api.getVisitChecklist({ inspectionId: "ins_today_3" });
  return ch.sections[0].items[0].id;
}

/** The first case whose ladder allows `kind` next and that has nothing waiting. */
async function caseWhere(api: Api, kind: string): Promise<string> {
  for (const c of (await api.listCases({ limit: 100 })).items) {
    const v = await api.getCase({ caseId: c.id });
    if (v.nextSteps.includes(kind) && v.pendingSteps.length === 0) return v.id;
  }
  throw new Error(`no case allows ${kind}`);
}

const ring = (c: [number, number], size = 0.02) => [
  [c[0], c[1]],
  [c[0] + size, c[1]],
  [c[0] + size, c[1] + size],
  [c[0], c[1] + size],
  [c[0], c[1]],
];
const geojson = (...names: string[]) =>
  JSON.stringify({
    type: "FeatureCollection",
    features: names.map((name, i) => ({
      type: "Feature",
      properties: { NAME: name },
      geometry: { type: "Polygon", coordinates: [ring([55.1 + i * 0.05, 25.1])] },
    })),
  });

const A = {
  academy: "aca_elite",
  other: "aca_karate",
  branch: "br_elite_1",
  area: "area_dubai",
  inspector: "ofc_inspector_b",
  visit: "ins_today_1",
  planned: "ins_planned_elite",
  caseId: "CC-2026-036",
  appealCase: "CC-2026-027",
  corrective: "ca_tennis_plan",
  evidence: "ev_01",
  alert: "alr_report_late",
  reportId: "licences_expiring",
};

const ALL = { allReach: true, officeIds: [], areaIds: [], sports: null };
const STRING_OF_20 = "The visit plan was reviewed with the office.";
const REASON = "The measure follows the corrective period that ended without a reply.";
const POLYGON = [
  [55.2, 25.2],
  [55.3, 25.2],
  [55.3, 25.3],
  [55.2, 25.3],
  [55.2, 25.2],
];

/* ---- the inspection spine ---- */

const SPINE = {
  /** On site, Ace Tennis, inspector B's. */
  onSite: "ins_today_3",
  /** Not started, Falcons, inspector C's. */
  next: "ins_today_4",
  /** Done, Elite, inspector B's: a renewal and a routine one. */
  renewal: "ins_2025_0131",
  routine: "ins_2026_0142",
  phone: "dev_inspector_b_phone",
  rep: { role: "manager", displayName: "Khalid" },
  window: { from: "2026-11-16T08:00:00+04:00", to: "2026-11-17T20:00:00+04:00" },
  scenarioAnswers: [
    { itemKey: "visitor_asked_who", value: { kind: "yes_no", yes: true } },
    { itemKey: "visitor_signed_in", value: { kind: "yes_no", yes: true } },
    { itemKey: "licence_displayed", value: { kind: "yes_no", yes: true } },
    { itemKey: "coach_with_group", value: { kind: "yes_no", yes: true } },
    { itemKey: "stranger_reach_pitches", value: { kind: "yes_no", yes: false } },
  ],
};
const INSPECTOR_B: Actor[] = [{ kind: "official", role: "inspector" }];
const INSPECTOR_C: Actor[] = [{ kind: "official", role: "inspector", nth: 1 }];
const HEAD: Actor[] = [{ kind: "official", role: "head_of_licensing" }];
const ACE_TENNIS: Actor[] = [{ kind: "portal", academyId: "aca_ace_tennis" }];
const SWIM_NEW: Actor[] = [{ kind: "portal", academyId: "aca_swim_new" }];
const iso = (w: W) => new Date(w.clock.now).toISOString();

/** Runs `fn` as the `nth` sample official of a role, then signs the actor back in. */
async function asNth(
  w: W,
  role: string,
  nth: number,
  fn: (api: Api) => Promise<Api>,
): Promise<Api> {
  const demo = w.api.demo!;
  const who = (await demo.listDemoOfficials()).filter((o: Api) => o.role === role)[nth]!;
  await demo.signInAs({
    officialId: who.id,
    idempotencyKey: `${role}${nth}-prep-${Math.random()}`,
  });
  try {
    return await fn(w.api);
  } finally {
    await signIn(w as World, w.actor);
  }
}

const spinePlace = async (w: W) => {
  const pack = await w.api.getVisitPack({ inspectionId: SPINE.onSite });
  return { at: pack.place.at, accuracyM: 8 };
};

/** A start stamp of the on-site visit: a challenge, then the simulated passkey's signature. */
async function stampInput(w: W, key: string, over: Record<string, unknown> = {}) {
  const ch = await w.api.issuePresenceChallenge({
    purpose: "start",
    inspectionId: SPINE.onSite,
    idempotencyKey: `${key}-c`,
  });
  return {
    inspectionId: SPINE.onSite,
    kind: "start",
    challengeId: ch.challengeId,
    assertion: demoAssertionOf(ch.challenge, SPINE.phone),
    place: await spinePlace(w),
    method: "position",
    deviceTime: iso(w),
    seq: 1,
    idempotencyKey: key,
    ...over,
  };
}

/** A photo of a place, uploaded by whoever is signed in now. */
const placePhoto = (w: W, key: string, name: string) =>
  upload(w, "visit_photo", name, "image/jpeg", `place ${name}`, key);

/** An exception raised by the inspector, for the office to decide. */
const raisedException = (w: W, key: string) =>
  asNth(w, "inspector", 0, (api) =>
    api.reportVisitException({
      inspectionId: SPINE.onSite,
      kind: "entry_refused",
      refusedByRole: "reception",
      idempotencyKey: `${key}-raise`,
    }),
  );

/** A mystery visit, planned by the supervisor and carried as far as `upTo`. */
async function mysteryFlow(w: W, key: string, upTo: "planned" | "left" | "submitted" | "revealed") {
  const plan = await asNth(w, "head_of_licensing", 0, (api) =>
    api.planMysteryVisit({
      academyId: "aca_swim_new",
      branchId: "br_swim_new_1",
      scenarioKey: "parent_trial",
      window: SPINE.window,
      inspectorId: A.inspector,
      idempotencyKey: `${key}-plan`,
    }),
  );
  if (upTo === "planned") return plan.id as string;
  await asNth(w, "inspector", 0, async (api) => {
    for (const kind of ["start", "close"] as const) {
      const ch = await api.issuePresenceChallenge({
        purpose: kind,
        inspectionId: plan.id,
        idempotencyKey: `${key}-c-${kind}`,
      });
      await api.stampVisit({
        inspectionId: plan.id,
        kind,
        challengeId: ch.challengeId,
        assertion: demoAssertionOf(ch.challenge, SPINE.phone),
        placeDeclined: { reason: "indoors" },
        method: "position",
        deviceTime: iso(w),
        seq: 1,
        silent: true,
        idempotencyKey: `${key}-s-${kind}`,
      });
    }
    if (upTo !== "left")
      await api.submitMysteryChecklist({
        visitId: plan.id,
        answers: SPINE.scenarioAnswers,
        idempotencyKey: `${key}-submit`,
      });
  });
  if (upTo === "revealed")
    await asNth(w, "head_of_licensing", 0, (api) =>
      api.revealMystery({ visitId: plan.id, idempotencyKey: `${key}-reveal` }),
    );
  return plan.id as string;
}

/** The seed of a handshake the inspector began on the on-site visit, and the code it shows now. */
async function handshakeFor(w: W, key: string) {
  const seed = await asNth(w, "inspector", 0, (api) =>
    api.beginHandshake({ inspectionId: SPINE.onSite, phase: "start", idempotencyKey: `${key}-hs` }),
  );
  return { seed, code: handshakeCodeOf(seed.seed, w.clock.now) };
}

export const CASES: Partial<Record<OversightMethod, Case>> = {
  /* ---- session and sign-in ---- */
  getSignInContext: { as: PUBLIC, input: () => ({ host: "localhost" }) },
  startSignIn: {
    as: PUBLIC,
    input: async (w, key) => ({
      method: (await w.api.getSignInContext({ host: "localhost" })).methods!.sso[0]!.key,
      idempotencyKey: key,
    }),
  },
  revokeSession: {
    input: async (w, key) => ({
      token: (await w.api.listMySessions()).find((s: Api) => !s.current)?.id ?? "ses_other",
      idempotencyKey: key,
    }),
  },
  beginSignIn: { as: PUBLIC, input: () => ({ method: "sso" }) },
  completeSignIn: {
    as: PUBLIC,
    input: async (w, key) => {
      const r = await w.api.beginSignIn({ method: "sso" });
      return w.api.demo!.answerAsIdentityProvider({ state: r.state, idempotencyKey: key });
    },
  },
  finishPasskeyAuthentication: {
    as: PUBLIC,
    input: async (w, key) => {
      const begun = await w.api.beginPasskeyAuthentication();
      const credential = await w.api.demo!.simulateAuthenticator({
        state: begun.state,
        officialId: "ofc_licensing",
        idempotencyKey: key,
      });
      return { state: begun.state, credential };
    },
  },
  submitSecondFactor: {
    as: PUBLIC,
    input: async (w, key) => {
      const r = await w.api.beginSignIn({ method: "sso" });
      const back = await w.api.demo!.answerAsIdentityProvider({
        state: r.state,
        outcome: "second_factor",
        idempotencyKey: key,
      });
      const asked = await w.api.completeSignIn(back);
      const { secondFactorCode } = await w.api.demo!.getDemoAuthSamples();
      return { state: asked.state, code: secondFactorCode };
    },
  },
  getInvitation: {
    as: PUBLIC,
    input: async (w) => ({ token: (await w.api.demo!.getDemoAuthSamples()).invitations.open }),
  },
  acceptInvitation: {
    as: PUBLIC,
    input: async (w, key) => ({
      token: (await w.api.demo!.getDemoAuthSamples()).invitations.open,
      idempotencyKey: key,
    }),
  },
  requestNewInvitation: {
    as: PUBLIC,
    input: async (w, key) => ({
      token: (await w.api.demo!.getDemoAuthSamples()).invitations.expired,
      idempotencyKey: key,
    }),
  },
  finishPasskeyRegistration: {
    input: async (w, key) => {
      const begun = await w.api.beginPasskeyRegistration();
      const credential = await w.api.demo!.simulateNewPasskey({
        state: begun.state,
        idempotencyKey: `${key}-new`,
      });
      return { state: begun.state, credential, name: "Office laptop", idempotencyKey: key };
    },
  },
  removePasskey: {
    input: async (w, key) => {
      const begun = await w.api.beginPasskeyRegistration();
      const credential = await w.api.demo!.simulateNewPasskey({
        state: begun.state,
        idempotencyKey: `${key}-new`,
      });
      const saved = await w.api.finishPasskeyRegistration({
        state: begun.state,
        credential,
        idempotencyKey: `${key}-save`,
      });
      return { passkeyId: saved.id, idempotencyKey: key };
    },
  },
  beginStepUp: { input: () => ({ purpose: "approval" }) },
  beginSsoStepUp: {
    input: () => ({ returnHost: "oversight.nysa.example", returnPath: "/sso-confirmed" }),
  },
  completeStepUp: {
    input: async (w) => {
      const begun = await w.api.beginStepUp({ purpose: "approval" });
      const { emailedCode } = await w.api.demo!.getDemoAuthSamples();
      return { state: begun.state, code: emailedCode };
    },
  },
  getPortalSession: {},
  completePortalSignIn: {
    as: PUBLIC,
    input: async (w, key) => {
      const begun = await w.api.beginPortalSignIn();
      return w.api.demo!.answerAsIdentityProvider({ state: begun.state, idempotencyKey: key });
    },
  },
  extendPortalSession: {},
  signOutPortal: { input: (_w, key) => ({ idempotencyKey: key }) },

  /* ---- map and entities ---- */
  listMapAreaAcademies: { input: () => ({ areaId: A.area }) },
  getHeatmap: { input: () => ({ metric: "participation" }) },
  getCoverage: { input: () => ({ sport: "football", minutes: 20 }) },
  getCoverageArea: {
    input: async (w) => {
      const cov = await w.api.getCoverage({ sport: "football", minutes: 20 });
      return {
        sport: "football",
        minutes: 20,
        gapIds: (cov.gaps ?? cov.places ?? []).slice(0, 2).map((g: Api) => g.id),
      };
    },
  },
  getDrawnArea: { input: () => ({ sport: "football", minutes: 20, polygon: POLYGON }) },
  saveLicencePlan: {
    input: async (w, key) => {
      const cov = await w.api.getCoverage({ sport: "football", minutes: 20 });
      return {
        sport: "football",
        gapIds: (cov.gaps ?? cov.places ?? []).slice(0, 2).map((g: Api) => g.id),
        idempotencyKey: key,
      };
    },
  },
  askForLocation: {
    input: async (w, key) => {
      const areas = (await w.api.getSession()).profile.areas;
      for (const area of areas) {
        const page = await w.api.listMapAreaAcademies({
          areaId: area.areaId ?? area.id,
          limit: 100,
        });
        const off = page.items.find((r: Api) => !r.onMap);
        if (off) return { academyId: off.academy.id, idempotencyKey: key };
      }
      throw new Error("every academy is on the map");
    },
  },
  getEntity: { input: () => ({ kind: "academy", id: A.academy }) },
  remindRequirement: {
    input: (_w, key) => ({ requirementId: `${A.academy}~people.first_aid`, idempotencyKey: key }),
  },
  /* ---- academies and applications ---- */
  searchAcademies: { input: () => ({ q: "elite" }) },
  getAcademy: { input: () => ({ academyId: A.academy }) },
  addAcademy: {
    input: (_w, key) => ({
      name: "Sample Rowing Club",
      areaId: A.area,
      sports: ["swimming"],
      reportsThrough: "portal",
      idempotencyKey: key,
    }),
  },
  startRegistration: {
    input: (_w, key) => ({
      academyName: "Sample Rowing Club",
      sports: ["swimming"],
      areaId: A.area,
      contactRole: "owner",
      reportsThrough: "import",
      idempotencyKey: key,
    }),
  },
  getApplication: {
    input: async (w, key) => ({
      applicationId: (
        await w.api.startRegistration({
          academyName: "Sample Rowing Club",
          sports: ["swimming"],
          areaId: A.area,
          contactRole: "owner",
          idempotencyKey: `${key}-app`,
        })
      ).id,
    }),
  },
  decideApplication: {
    input: async (w, key) => {
      const app = await w.api.startRegistration({
        academyName: "Sample Rowing Club",
        sports: ["swimming"],
        areaId: A.area,
        contactRole: "owner",
        idempotencyKey: `${key}-app`,
      });
      return {
        applicationId: app.id,
        decision: "decline",
        reason: "The trade licence does not match the registered name.",
        revision: app.revision,
        idempotencyKey: key,
      };
    },
  },
  requestMoreInformation: {
    input: async (w, key) => {
      const app = await w.api.startRegistration({
        academyName: "Sample Rowing Club",
        sports: ["swimming"],
        areaId: A.area,
        contactRole: "owner",
        idempotencyKey: `${key}-app`,
      });
      return {
        applicationId: app.id,
        message: "Send the lease of the second branch.",
        revision: app.revision,
        idempotencyKey: key,
      };
    },
  },
  getAcademyInspections: { input: () => ({ academyId: A.academy }) },
  addAcademyNote: {
    input: (_w, key) => ({ academyId: A.academy, note: STRING_OF_20, idempotencyKey: key }),
  },
  getScorecard: { input: () => ({ academyId: A.academy }) },
  getCompare: { input: () => ({ academyIds: [A.academy, A.other] }) },
  listAcademyStaff: { input: () => ({ academyId: A.academy }) },

  /* ---- inspections and the field app ---- */
  listInspections: { input: () => ({ from: "2026-11-01", to: "2026-11-30" }) },
  getInspectionPlanOptions: { input: () => ({ academyId: A.academy }) },
  planInspection: {
    input: async (w, key) => {
      const opts = await w.api.getInspectionPlanOptions({ academyId: A.academy });
      return {
        academyId: A.academy,
        branchId: "br_elite_2",
        kind: "planned",
        date: "2026-11-24",
        time: "10:00",
        inspectorId: A.inspector,
        revision: opts.revision,
        idempotencyKey: key,
      };
    },
  },
  getInspectionRoute: { input: () => ({ date: "2026-11-14" }) },
  sendRouteToPhone: {
    input: (_w, key) => ({ date: "2026-11-14", inspectorId: A.inspector, idempotencyKey: key }),
  },
  reportDeviceEvent: {
    as: [{ kind: "official", role: "inspector" }],
    input: async (w, key) => {
      const actorId = (await w.api.getInspectorDeviceKey()).officialId;
      const other = (await w.api.demo.listDemoOfficials()).find((o: Api) => o.id !== actorId);
      return {
        event: "inspection.foreign_unsent.discarded",
        clientEventId: "dev_parityParityParity01",
        actorId,
        stepUpId: `stp_${"0123456789abcdef".repeat(2)}`,
        count: 2,
        officialIds: [other.id],
        deletionDay: "2026-11-14",
        idempotencyKey: key,
      };
    },
  },
  getVisitChecklist: { input: () => ({ inspectionId: A.visit }) },
  startVisit: {
    as: [{ kind: "official", role: "inspector", nth: 1 }],
    input: (_w, key) => ({ inspectionId: "ins_today_4", idempotencyKey: key }),
  },
  answerChecklistItem: {
    as: [{ kind: "official", role: "inspector" }],
    input: async (w, key) => ({
      inspectionId: "ins_today_3",
      itemId: await itemOf(w),
      answer: "met",
      idempotencyKey: key,
    }),
  },
  recordFinding: {
    as: [{ kind: "official", role: "inspector" }],
    input: async (w, key) => ({
      inspectionId: "ins_today_3",
      itemId: await itemOf(w),
      // Never below the pack's floor, whatever the item's: the highest severity.
      severity: "critical",
      what: "The first aid box was empty.",
      idempotencyKey: key,
    }),
  },
  closeVisit: {
    as: [{ kind: "official", role: "inspector" }],
    input: async (w, key) => {
      const ch = await w.api.getVisitChecklist({ inspectionId: "ins_today_3" });
      for (const g of ch.sections)
        for (const item of g.items)
          if (item.answer === null || item.answer === undefined)
            await w.api.answerChecklistItem({
              inspectionId: "ins_today_3",
              itemId: item.id,
              answer: "met",
              idempotencyKey: `${key}-${item.id}`,
            });
      return { inspectionId: "ins_today_3", signature: "declined", idempotencyKey: key };
    },
  },
  extendSession: {
    skip: "demoOnly: a real server has no keep-alive; the HTTP adapter rejects it with NotAvailableError and sends nothing",
  },
  runProvisioningSync: {
    skip: "demoOnly: the provider pushes (SCIM); the HTTP adapter rejects it with NotAvailableError and sends nothing",
  },
  saveQuickNote: {
    input: (_w, key) => ({
      inspectionId: A.visit,
      text: "Ask about the second changing room at the next visit.",
      idempotencyKey: key,
    }),
  },
  getCorrectiveAction: { input: () => ({ actionId: A.corrective }) },
  decideCorrectiveAction: {
    input: (_w, key) => ({ actionId: A.corrective, decision: "accept", idempotencyKey: key }),
  },
  addCorrectiveActionToCase: {
    input: (_w, key) => ({ actionId: "ca_karate_check", idempotencyKey: key }),
  },

  /* ---- cases and appeals ---- */
  getCase: { input: () => ({ caseId: A.caseId }) },
  issueCaseStep: {
    input: async (w, key) => ({
      caseId: await caseWhere(await peek("head_of_licensing"), "warning"),
      kind: "warning",
      reason: REASON,
      correctivePeriodDays: 14,
      secondApproverId: (await w.api.demo!.listDemoOfficials()).find(
        (o: Api) => o.role === "chairman",
      )!.id,
      idempotencyKey: key,
    }),
  },
  openCase: {
    input: (_w, key) => ({
      academyId: A.academy,
      standardKey: "people.background_check",
      origin: "finding",
      grounds: "The inspector found a coach without a background check on file.",
      idempotencyKey: key,
    }),
  },
  getAppeal: { input: () => ({ caseId: A.appealCase }) },
  getAppealEffect: { input: () => ({ caseId: A.appealCase, outcome: "uphold" }) },
  fileAppeal: {
    input: (_w, key) => ({
      caseId: A.caseId,
      grounds: "The background check was sent on time and the receipt is attached.",
      idempotencyKey: key,
    }),
  },
  scheduleAppealHearing: {
    input: (_w, key) => ({
      caseId: A.appealCase,
      date: "2026-12-01",
      time: "10:00",
      idempotencyKey: key,
    }),
  },
  decideLateAppeal: {
    input: (_w, key) => ({
      caseId: "CC-2026-031",
      outcome: "accepted",
      reason: "The academy was out of the country when the notice came.",
      idempotencyKey: key,
    }),
  },
  proposeAppealDecision: {
    input: (_w, key) => ({
      caseId: A.appealCase,
      outcome: "vary",
      newEnd: "2027-01-14",
      reasons: REASON,
      idempotencyKey: key,
    }),
  },
  confirmAppealDecision: {
    input: async (w, key) => {
      await asOfficial(w, "safeguarding_lead", (api) =>
        api.proposeAppealDecision({
          caseId: A.appealCase,
          outcome: "vary",
          newEnd: "2027-01-14",
          reasons: REASON,
          idempotencyKey: `${key}-propose`,
        }),
      );
      return { caseId: A.appealCase, method: "passkey", idempotencyKey: key };
    },
  },
  /* ---- safeguarding ---- */
  /* ---- call desk ---- */
  lookupCallAcademy: { input: () => ({ query: "elite" }) },
  getCallAcademy: { input: () => ({ academyId: A.academy }) },
  setAgentAvailability: { input: (_w, key) => ({ availability: "away", idempotencyKey: key }) },
  logComplaint: {
    input: (_w, key) => ({
      academyId: A.academy,
      relation: "parent_or_guardian",
      topic: "facilities",
      text: "The changing room door does not lock.",
      academyMayBeTold: true,
      idempotencyKey: key,
    }),
  },
  logUnlicensedOperator: {
    input: (_w, key) => ({
      description: "A weekend football camp at a school field, no licence number shown.",
      idempotencyKey: key,
    }),
  },
  logSafetyCall: { input: (_w, key) => ({ handling: "transferred", idempotencyKey: key }) },

  /* ---- approvals ---- */
  /* ---- the phone (contracts/mobile.ts) ---- */
  syncPull: {
    as: INSPECTOR_C,
    // The cursor is a counter of each world's own fixture: the same position, its own number.
    scrub: (value) => JSON.parse(JSON.stringify(value).replace(/"s1\.\d+"/g, '"s1.N"')),
  },
  registerPushDevice: {
    input: (_w, key) => ({
      platform: "ios",
      token: "ExponentPushToken[parity-sample-0001]",
      appVersion: "1.0.0 (1)",
      locale: "en",
      idempotencyKey: key,
    }),
  },
  unregisterPushDevice: {
    input: async (w, key) => {
      const device = await w.api.registerPushDevice({
        platform: "android",
        token: "ExponentPushToken[parity-sample-0002]",
        appVersion: "1.0.0",
        locale: "en",
        idempotencyKey: `${key}-register`,
      });
      return { deviceId: device.deviceId, idempotencyKey: key };
    },
  },
  listMyApprovals: { input: () => ({ limit: 10 }) },
  listApprovals: {
    input: () => ({ scope: "requested", subjectKind: "case", subjectId: "CC-2026-001" }),
  },

  /* ---- reports ---- */
  getReport: { input: () => ({ reportId: A.reportId }) },
  recordReportExport: {
    input: (_w, key) => ({ reportId: A.reportId, format: "csv", idempotencyKey: key }),
  },
  setReportStarred: {
    input: (_w, key) => ({ reportId: A.reportId, starred: true, idempotencyKey: key }),
  },
  scheduleReport: {
    input: async (w, key) => {
      const opts = await w.api.getReportScheduleOptions();
      return {
        reportId: A.reportId,
        schedule: { every: "week", weekday: 1, time: "07:00" },
        recipients: [{ kind: "official", id: opts.recipients[0].id }],
        format: "csv",
        editions: ["en"],
        idempotencyKey: key,
      };
    },
  },
  updateReportSchedule: {
    input: async (w, key) => {
      const line = (await w.api.listReports()).scheduled.find(
        (s: Api) => s.id === "sch_licences_expiring",
      )!;
      return {
        scheduleId: line.id,
        revision: line.revision,
        schedule: { every: "week", weekday: 3, time: "08:00" },
        recipients: [{ kind: "role", role: "head_of_licensing" }],
        format: "csv",
        editions: ["en"],
        idempotencyKey: key,
      };
    },
  },
  sendReportNow: {
    input: (_w, key) => ({ scheduleId: "sch_licences_expiring", idempotencyKey: key }),
  },
  removeReportSchedule: {
    input: (_w, key) => ({ scheduleId: "sch_minister_monthly", idempotencyKey: key }),
  },

  /* ---- requests ---- */
  createRequest: {
    input: (_w, key) => ({
      academyId: A.academy,
      recordKind: "staff_credential",
      scope: { recordRef: "coach background check" },
      legalBasisId: "records",
      reason: "The appeal committee needs the dates of the coach's background check.",
      days: 3,
      includeIdentity: false,
      download: false,
      approverId: "ofc_chair",
      idempotencyKey: key,
    }),
  },
  approveRequest: {
    input: (_w, key) => ({ requestId: "REQ-2026-0115", idempotencyKey: key }),
  },
  declineRequest: {
    input: (_w, key) => ({
      requestId: "REQ-2026-0115",
      reason: "The request names more than the appeal needs.",
      idempotencyKey: key,
    }),
  },
  closeRequest: {
    input: (_w, key) => ({ requestId: "REQ-2026-0109", how: "close", idempotencyKey: key }),
  },
  getRequestView: { input: () => ({ requestId: "REQ-2026-0113" }) },
  openRequestView: { input: (_w, key) => ({ requestId: "REQ-2026-0113", idempotencyKey: key }) },
  listRequestOpenings: { input: () => ({ requestId: "REQ-2026-0113" }) },
  getRegisterEntry: { as: PUBLIC, input: () => ({ slug: "elite-sports-academy" }) },

  /* ---- portal ---- */
  /* ---- assistant ---- */
  askAssistant: {
    input: (_w, key) => ({ text: "How many academies are licensed?", idempotencyKey: key }),
  },
  startAssistantRun: {
    input: (_w, key) => ({
      question: { text: "How many academies are licensed?" },
      idempotencyKey: key,
    }),
  },
  /* ---- safeguarding, call desk ---- */
  requestSafeguardingLead: {
    input: async (w, key) => ({
      academyId: (await w.api.getSafeguarding()).withoutLead.items[0].academy.id,
      idempotencyKey: key,
    }),
  },
  contactSafeguardingLead: {
    input: async (w, key) => {
      const view = await w.api.getSafeguarding();
      const triage = (view.overdue ?? view.triage ?? [])[0];
      return { triageId: triage?.id ?? triage?.triageId ?? "triage_x", idempotencyKey: key };
    },
  },
  answerCall: {
    input: async (w, key) => {
      await w.api.getCallDesk();
      w.clock.now += 10_000;
      const desk = await w.api.getCallDesk();
      return { callId: desk.queue[0]?.callId ?? "call_x", idempotencyKey: key };
    },
  },
  endCall: {
    input: async (w, key) => {
      await w.api.getCallDesk();
      w.clock.now += 10_000;
      const callId = (await w.api.getCallDesk()).queue[0]?.callId ?? "call_x";
      await w.api.answerCall({ callId, idempotencyKey: `${key}-answer` });
      return { callId, outcome: "resolved", idempotencyKey: key };
    },
  },
  /* ---- portal (the academy's own session) ---- */
  submitPortalReport: {
    input: async (w, key) => {
      const form = await w.api.getPortalReportForm();
      return {
        athletes: {
          rows: form.athletes.rows.map((r: Api) => ({ ...r })),
          total: form.athletes.total,
        },
        staff: form.staff,
        incidents: form.incidents.byKind,
        declaration: { confirmed: true, signedBy: form.declaration.signer.en },
        idempotencyKey: key,
      };
    },
  },
  fileAppealAsAcademy: {
    input: async (w, key) => {
      const hit = (await w.api.listPortalCases()).items.find((c: Api) => c.appealable !== null);
      if (!hit) throw new Error("this academy has no case it may appeal");
      return {
        caseId: hit.caseId,
        grounds: "The background check was sent on time and the receipt is attached.",
        idempotencyKey: key,
      };
    },
  },
  getPortalAppeal: {
    input: async (w, key) => {
      const hit = (await w.api.listPortalCases()).items.find((c: Api) => c.appealable !== null);
      if (!hit) throw new Error("this academy has no case it may appeal");
      await w.api.fileAppealAsAcademy({
        caseId: hit.caseId,
        grounds: "The background check was sent on time and the receipt is attached.",
        idempotencyKey: `${key}-file`,
      });
      return { caseId: hit.caseId };
    },
  },
  /* ---- assistant ---- */
  getAssistantRun: {
    input: async (w, key) => {
      const run = await w.api.startAssistantRun({
        question: { text: "How many academies are licensed?" },
        idempotencyKey: `${key}-start`,
      });
      return { runId: run.runId ?? run.id };
    },
  },
  stopAssistantRun: {
    input: async (w, key) => {
      const run = await w.api.startAssistantRun({
        question: { text: "How many academies are licensed?" },
        idempotencyKey: `${key}-start`,
      });
      return { runId: run.runId ?? run.id, idempotencyKey: key };
    },
  },
  sendAssistantDraft: {
    input: async (w, key) => {
      await w.api.askAssistant({
        questionId: "draft_inspection_brief",
        idempotencyKey: `${key}-ask`,
      });
      return { draftId: "inspection_brief", idempotencyKey: key };
    },
  },
  getFirstRun: {
    input: async (w, key) => {
      await w.api.demo!.setDemoShow({ show: "firstRun", on: true, idempotencyKey: `${key}-show` });
      return undefined;
    },
  },
  remindWaitingAcademies: {
    input: async (w, key) => {
      await w.api.demo!.setDemoShow({ show: "firstRun", on: true, idempotencyKey: `${key}-show` });
      return { idempotencyKey: key };
    },
  },
  /* ---- access and approvals ---- */
  inviteOfficial: {
    input: async (w, key) => ({
      email: `new.person@${(await w.api.getAccess()).invite.emailDomains[0]}`,
      role: "inspector",
      admin: false,
      reach: ALL,
      extraRoles: [],
      idempotencyKey: key,
    }),
  },
  updateOfficial: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => ({
      officialId: (await w.api.listMembers({ limit: 100 })).items.find(
        (o: Api) => o.role === "analyst",
      ).official.id,
      suspended: true,
      idempotencyKey: key,
    }),
  },
  getAuthorityPrincipal: { as: [{ kind: "official", role: "head_of_licensing" }] },
  listSecurityEvents: { as: [{ kind: "official", role: "head_of_licensing" }] },
  setProvisioning: {
    input: (_w, key) => ({ enabled: true, idempotencyKey: key }),
    // The token is made at run time: two worlds make two.
    scrub: (v) => JSON.parse(JSON.stringify(v).replace(/scim_[0-9a-f]{40}/, "scim_<token>")),
  },
  changeDirectoryDomain: {
    input: (_w, key) => ({ action: "add", domain: "parity.example.org", idempotencyKey: key }),
  },
  remindOfficial: { input: (_w, key) => ({ officialId: "ofc_outside", idempotencyKey: key }) },
  removeOfficial: {
    input: async (w, key) => {
      const email = `new.person@${(await w.api.getAccess()).invite.emailDomains[0]}`;
      await w.api.inviteOfficial({
        email,
        role: "inspector",
        admin: false,
        reach: ALL,
        extraRoles: [],
        idempotencyKey: `${key}-invite`,
      });
      const members = await w.api.listMembers({ limit: 100 });
      const invited = members.items.find((o: Api) => o.status !== "active");
      return { officialId: invited.official.id, idempotencyKey: key };
    },
  },
  listMembers: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: () => ({ state: "active", q: "a", limit: 3 }),
  },
  getMember: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w) => ({
      officialId: (await w.api.listMembers({ limit: 100 })).items.find(
        (o: Api) => o.role === "analyst",
      ).official.id,
    }),
  },
  getReachOptions: { as: [{ kind: "official", role: "head_of_licensing" }] },
  getMyOfficialPhoto: { as: [{ kind: "official", role: "inspector" }] },
  submitOfficialPhoto: {
    as: [{ kind: "official", role: "inspector" }],
    input: async (w, key) => ({
      fileId: (await upload(w, "official_photo", "me.jpg", "image/jpeg", "an official photo", key))
        .fileId,
      idempotencyKey: key,
    }),
  },
  listOfficialPhotoReviews: { as: [{ kind: "official", role: "head_of_licensing" }] },
  decideOfficialPhoto: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => {
      const officialId = await asOfficial(w, "inspector", async (api) => {
        const file = await upload(
          w,
          "official_photo",
          "me.jpg",
          "image/jpeg",
          "a photo",
          `${key}-up`,
        );
        await api.submitOfficialPhoto({ fileId: file.fileId, idempotencyKey: `${key}-send` });
        return (await api.getMyOfficialPhoto()).officialId;
      });
      return { officialId, decision: "approve", idempotencyKey: key };
    },
  },
  resendInvitation: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => {
      const email = `resend.person@${(await w.api.getAccess()).invite.emailDomains[0]}`;
      const invited = await w.api.inviteOfficial({
        email,
        role: "inspector",
        admin: false,
        reach: ALL,
        extraRoles: [],
        idempotencyKey: `${key}-invite`,
      });
      // Ten minutes on both worlds' clocks, so the first message is old enough to send again.
      w.clock.now += 10 * 60 * 1000 + 1;
      return { officialId: invited.official.id, idempotencyKey: key };
    },
  },
  addApprovalChain: {
    input: (_w, key) => ({
      name: "Waive a fee",
      steps: ["analyst", "head_of_licensing", "chairman"],
      idempotencyKey: key,
    }),
  },
  getApproval: {
    enforced: true,
    input: async (w, key) => {
      const chairman = (await w.api.demo!.listDemoOfficials()).find(
        (o: Api) => o.role === "chairman",
      );
      const id = await asOfficial(w, "head_of_licensing", async (api) => {
        const held = await api.issueCaseStep({
          caseId: await caseWhere(api, "measure"),
          kind: "measure",
          reason: REASON,
          measure: { kind: "pause_new_members", until: "2027-02-01" },
          secondApproverId: chairman.id,
          idempotencyKey: `${key}-hold`,
        });
        return held.approvalId;
      });
      return { approvalId: id };
    },
  },
  decideApproval: {
    enforced: true,
    input: async (w, key) => {
      const chairman = (await w.api.demo!.listDemoOfficials()).find(
        (o: Api) => o.role === "chairman",
      );
      const approval = await asOfficial(w, "head_of_licensing", async (api) => {
        const held = await api.issueCaseStep({
          caseId: await caseWhere(api, "measure"),
          kind: "measure",
          reason: REASON,
          measure: { kind: "pause_new_members", until: "2027-02-01" },
          secondApproverId: chairman.id,
          idempotencyKey: `${key}-hold`,
        });
        return held;
      });
      return {
        approvalId: approval.approvalId,
        decision: "approve",
        revision: approval.approval.revision,
        idempotencyKey: key,
      };
    },
  },
  withdrawApproval: {
    enforced: true,
    input: async (w, key) => {
      const chairman = (await w.api.demo!.listDemoOfficials()).find(
        (o: Api) => o.role === "chairman",
      );
      const approval = await asOfficial(w, "head_of_licensing", async (api) => {
        const held = await api.issueCaseStep({
          caseId: await caseWhere(api, "measure"),
          kind: "measure",
          reason: REASON,
          measure: { kind: "pause_new_members", until: "2027-02-01" },
          secondApproverId: chairman.id,
          idempotencyKey: `${key}-hold`,
        });
        return held;
      });
      return {
        approvalId: approval.approvalId,
        revision: approval.approval.revision,
        idempotencyKey: key,
      };
    },
  },
  delegateApprovals: {
    input: async (w, key) => {
      const { delegate } = await w.api.getApprovals();
      return {
        toOfficialId: delegate.to[0].official.id,
        scopes: ["fine_small", "measure"],
        starts: "2026-11-20",
        ends: "2026-12-04",
        reason: "Annual leave",
        idempotencyKey: key,
      };
    },
  },

  /* ---- audit and settings ---- */
  recordAuditExport: {
    input: (_w, key) => ({
      from: "2026-11-01",
      to: "2026-11-14",
      format: "csv",
      reason: "Quarterly internal audit",
      idempotencyKey: key,
    }),
  },
  addAuditNote: {
    input: (_w, key) => ({
      text: "The access list was checked against the directory.",
      result: "done",
      idempotencyKey: key,
    }),
  },
  saveSignInPolicy: {
    input: async (w, key) => {
      const s = await w.api.getSignInSettings();
      return {
        ...s.policy,
        session: { ...s.policy.session, absoluteHours: 8 },
        revision: s.revision,
        idempotencyKey: key,
      };
    },
  },
  saveBrandDraft: {
    input: async (w, key) => {
      const before = await w.api.getBrandSettings();
      return {
        ...before.draft,
        logo: { light: { name: "logo-light.svg", bytes: 14_000 } },
        revision: before.revision,
        idempotencyKey: key,
      };
    },
  },
  publishBrand: {
    input: async (w, key) => {
      const before = await w.api.getBrandSettings();
      await w.api.saveBrandDraft({
        ...before.draft,
        logo: { tab: { name: "icon.png", bytes: 3_000 } },
        idempotencyKey: `${key}-draft`,
      });
      const draft = await w.api.getBrandSettings();
      return { revision: draft.revision, idempotencyKey: key };
    },
  },
  addConnection: {
    input: (_w, key) => ({
      name: "Municipal pools registry",
      purpose: "Checks that a pool is inspected each year",
      mode: "check",
      idempotencyKey: key,
    }),
  },
  createApiKey: {
    input: (_w, key) => ({
      name: "Authority GIS import",
      scopes: ["map_exchange"],
      idempotencyKey: key,
    }),
    scrub: (v) => scrubSecret(v),
  },
  revokeApiKey: { input: (_w, key) => ({ id: "key_2", idempotencyKey: key }) },
  rotateApiKey: {
    input: (_w, key) => ({ id: "key_2", idempotencyKey: key }),
    scrub: (v) => scrubSecret(v),
  },
  listApiKeys: { scrub: (v) => scrubSecret(v) },
  testConnection: {
    input: async (w, key) => {
      const added = await w.api.addConnection({
        name: "Municipal pools registry",
        purpose: "Checks that a pool is inspected each year",
        mode: "check",
        idempotencyKey: `${key}-add`,
      });
      w.clock.now += 10 * 60_000;
      return { id: added.id, idempotencyKey: key };
    },
  },
  disconnectConnection: {
    input: async (w, key) => {
      const added = await w.api.addConnection({
        name: "Retired pools registry",
        purpose: "Checks that a pool is inspected each year",
        mode: "check",
        idempotencyKey: `${key}-add`,
      });
      return { id: added.id, idempotencyKey: key };
    },
  },
  reconnectConnection: {
    input: async (w, key) => {
      const added = await w.api.addConnection({
        name: "Expired lifeguard registry",
        purpose: "Checks that a lifeguard certificate is in date",
        mode: "check",
        idempotencyKey: `${key}-add`,
      });
      w.clock.now += 10 * 60_000;
      return { id: added.id, idempotencyKey: key };
    },
  },
  getConnection: { input: () => ({ id: "con_fines" }) },
  retryConnection: { input: (_w, key) => ({ id: "con_coach_register", idempotencyKey: key }) },
  askToConnect: { input: (_w, key) => ({ id: "con_background_checks", idempotencyKey: key }) },
  saveDirectoryConnection: {
    input: async (w, key) => {
      const before = await w.api.getDirectoryConnection();
      return {
        protocol: "oidc",
        label: "Our staff directory",
        oidc: {
          issuer: "https://login.example-directory.test",
          clientId: "oversight",
          clientSecret: "parity-secret",
        },
        attributeMap: before.attributeMap,
        jit: false,
        groupToRole: before.groupToRole.map((g: Api) => ({
          group: g.group,
          role: g.role,
          reach: g.reach,
        })),
        revision: before.revision,
        idempotencyKey: key,
      };
    },
  },
  inspectBoundaryFile: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      return {
        fileName: "ignored.geojson",
        sizeBytes: 1,
        fileId: file.fileId,
        idempotencyKey: key,
      };
    },
  },
  importBoundaries: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      const read = await w.api.inspectBoundaryFile({
        fileName: "x",
        sizeBytes: 1,
        fileId: file.fileId,
        idempotencyKey: `${key}-read`,
      });
      return {
        fileName: "ignored.geojson",
        sizeBytes: 1,
        fileId: file.fileId,
        nameColumn: read.nameColumns[0],
        repair: false,
        idempotencyKey: key,
      };
    },
  },
  removeBoundaries: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      const read = await w.api.inspectBoundaryFile({
        fileName: "x",
        sizeBytes: 1,
        fileId: file.fileId,
        idempotencyKey: `${key}-read`,
      });
      const set = await w.api.importBoundaries({
        fileName: "x",
        sizeBytes: 1,
        fileId: file.fileId,
        nameColumn: read.nameColumns[0],
        repair: false,
        idempotencyKey: `${key}-import`,
      });
      return { id: set.id, idempotencyKey: key };
    },
  },
  startBoundaryImport: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      return { fileId: file.fileId, idempotencyKey: key };
    },
  },
  getBoundaryImport: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      const started = await w.api.startBoundaryImport({
        fileId: file.fileId,
        idempotencyKey: `${key}-start`,
      });
      return { importId: started.importId ?? started.id };
    },
  },
  applyBoundaryImport: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      const started = await w.api.startBoundaryImport({
        fileId: file.fileId,
        idempotencyKey: `${key}-start`,
      });
      w.clock.now += 5000;
      const view = await w.api.getBoundaryImport({ importId: started.importId ?? started.id });
      return {
        importId: view.importId ?? view.id,
        nameColumn: (view.nameColumns ?? ["NAME"])[0],
        repair: false,
        revision: view.revision,
        idempotencyKey: key,
      };
    },
  },
  discardBoundaryImport: {
    input: async (w, key) => {
      const file = await upload(
        w,
        "boundary_import",
        "zones.geojson",
        "application/geo+json",
        geojson("Zone A", "Zone B"),
        key,
      );
      const started = await w.api.startBoundaryImport({
        fileId: file.fileId,
        idempotencyKey: `${key}-start`,
      });
      return { importId: started.importId ?? started.id, idempotencyKey: key };
    },
  },

  /* ---- files and exports ---- */
  createUpload: {
    as: [{ kind: "official", role: "head_of_licensing" }, { kind: "portal" }],
    input: (_w, key) => {
      const bytes = new TextEncoder().encode("period,sport\n2026-10,football\n");
      return {
        purpose: "portal_import",
        fileName: "report.csv",
        contentType: "text/csv",
        size: bytes.length,
        sha256: sha256Hex(bytes),
        idempotencyKey: key,
      };
    },
  },
  completeUpload: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => {
      const bytes = new TextEncoder().encode("period,sport\n2026-10,football\n");
      const ticket = await w.api.createUpload({
        purpose: "boundary_import",
        fileName: "zones.geojson",
        contentType: "application/geo+json",
        size: new TextEncoder().encode(geojson("A")).length,
        sha256: sha256Hex(new TextEncoder().encode(geojson("A"))),
        idempotencyKey: `${key}-ticket`,
      });
      await uploadBytes(ticket, new Blob([new TextEncoder().encode(geojson("A")) as BlobPart]));
      void bytes;
      return { uploadId: ticket.uploadId, idempotencyKey: key };
    },
  },
  getFile: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => ({
      fileId: (
        await upload(
          w,
          "boundary_import",
          "zones.geojson",
          "application/geo+json",
          geojson("A"),
          key,
        )
      ).fileId,
    }),
  },
  createDownload: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => ({
      fileId: (
        await upload(
          w,
          "boundary_import",
          "zones.geojson",
          "application/geo+json",
          geojson("A"),
          key,
        )
      ).fileId,
      idempotencyKey: key,
    }),
  },
  createPreview: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => ({
      fileId: (
        await upload(
          w,
          "brand_logo_light",
          "logo.svg",
          "image/svg+xml",
          '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>',
          key,
        )
      ).fileId,
      idempotencyKey: key,
    }),
  },
  deleteFile: {
    as: [{ kind: "official", role: "head_of_licensing" }],
    input: async (w, key) => ({
      fileId: (
        await upload(
          w,
          "boundary_import",
          "zones.geojson",
          "application/geo+json",
          geojson("A"),
          key,
        )
      ).fileId,
      idempotencyKey: key,
    }),
  },
  requestExport: {
    input: (_w, key) => ({ surface: "export_register", format: "csv", idempotencyKey: key }),
  },
  // The job of an official: the academy's own are `requestOpeningsExport`'s and have their own test.
  getExport: {
    as: actorsFor("official"),
    input: async (w, key) => {
      const job = await w.api.requestExport({
        surface: "export_register",
        format: "csv",
        idempotencyKey: `${key}-job`,
      });
      return { exportId: job.exportId };
    },
  },
  createExportDownload: {
    as: actorsFor("official"),
    input: async (w, key) => {
      const job = await w.api.requestExport({
        surface: "export_register",
        format: "csv",
        idempotencyKey: `${key}-job`,
      });
      w.clock.now += 10_000;
      return { exportId: job.exportId, idempotencyKey: key };
    },
  },
  cancelExport: {
    as: actorsFor("official"),
    input: async (w, key) => {
      const job = await w.api.requestExport({
        surface: "export_register",
        format: "csv",
        idempotencyKey: `${key}-job`,
      });
      return { exportId: job.exportId, idempotencyKey: key };
    },
  },
  requestOpeningsExport: {
    input: (_w, key) => ({ format: "csv", idempotencyKey: key }),
  },
  retryDelivery: {
    input: async (w, key) => {
      const runs = await w.api.listScheduledRuns({});
      const failed = runs.items
        .flatMap((r: Api) => r.deliveries)
        .find((d: Api) => d.state === "failed");
      return { id: failed?.id ?? "dlv_x", idempotencyKey: key };
    },
  },
  /* ---- standards and rules ---- */
  getStandardPack: { input: () => ({ packId: "pack_draft" }) },
  getStandard: { input: () => ({ standardId: "licensing.insurance" }) },
  getStandardChangeEffect: {
    input: () => ({ standardId: "licensing.insurance", gate: false, grace: "keep" }),
  },
  saveStandardChange: {
    input: async (w, key) => ({
      standardId: "licensing.insurance",
      gate: false,
      grace: "keep",
      why: "A gate is too strong for a cover that is renewed every year.",
      revision: (await w.api.getPackPublish()).revision,
      idempotencyKey: key,
    }),
  },
  requestPackPublication: {
    input: async (w, key) => ({
      revision: (await w.api.getPackPublish()).revision,
      takesEffect: "2027-02-01",
      graceDays: 30,
      idempotencyKey: key,
    }),
  },
  approvePackPublication: {
    input: async (w, key) => {
      await asOfficial(w, "head_of_licensing", async (api) =>
        api.requestPackPublication({
          revision: (await api.getPackPublish()).revision,
          takesEffect: "2027-02-01",
          graceDays: 30,
          idempotencyKey: `${key}-request`,
        }),
      );
      return { idempotencyKey: key };
    },
  },
  getRule: { input: () => ({ ruleId: "R-12" }) },
  sendRuleDraft: { input: (_w, key) => ({ ruleId: "R-12", idempotencyKey: key }) },
  discardRuleDraft: { input: (_w, key) => ({ ruleId: "R-12", idempotencyKey: key }) },

  /* ---- evidence ---- */
  getEvidenceItem: { input: () => ({ itemId: A.evidence }) },
  openEvidenceDocument: { input: (_w, key) => ({ itemId: A.evidence, idempotencyKey: key }) },
  decideEvidence: {
    input: (_w, key) => ({ itemId: A.evidence, decision: "approve", idempotencyKey: key }),
  },
  returnEvidenceUnread: { input: (_w, key) => ({ itemId: A.evidence, idempotencyKey: key }) },

  /* ---- alerts ---- */
  saveAlertRule: {
    input: async (w, key) => {
      const rules = await w.api.getAlertRules();
      return {
        ruleId: "sessions_below_ratio",
        threshold: 8,
        enabled: true,
        audience: ["head_of_licensing", "chairman"],
        revision: rules.rules.find((r: Api) => r.ruleId === "sessions_below_ratio")?.revision,
        idempotencyKey: key,
      };
    },
  },
  previewAlertRule: { input: () => ({ ruleId: "sessions_below_ratio", threshold: 8 }) },
  acknowledgeAlert: { input: (_w, key) => ({ alertId: A.alert, idempotencyKey: key }) },
  assignAlert: {
    input: (_w, key) => ({ alertId: A.alert, officialId: "ofc_licensing", idempotencyKey: key }),
  },
  dismissAlert: {
    input: (_w, key) => ({
      alertId: A.alert,
      reason: "other",
      note: "Handled with the academy by phone today",
      ifReturns: "next_week",
      idempotencyKey: key,
    }),
  },

  /* ---- academy record ---- */
  getAcademyDocuments: { input: () => ({ academyId: A.academy }) },
  openAcademyDocument: {
    input: (_w, key) => ({
      academyId: A.academy,
      documentId: "doc_elite_insurance",
      idempotencyKey: key,
    }),
  },
  checkLicenceRegistry: { input: (_w, key) => ({ academyId: A.academy, idempotencyKey: key }) },
  getAcademyFacilities: { input: () => ({ academyId: A.academy }) },
  getAcademyShared: { input: () => ({ academyId: A.academy }) },
  remindAcademyLink: { input: (_w, key) => ({ academyId: "aca_handball", idempotencyKey: key }) },
  /* ---- onboarding ---- */
  redeemBetaCode: {
    as: PUBLIC,
    input: (_w, key) => ({
      code: "NYSA-DEMO-7Q4K-41K",
      officialId: "ofc_licensing",
      idempotencyKey: key,
    }),
  },
  requestBetaAccess: {
    as: PUBLIC,
    input: (_w, key) => ({
      name: "Rashid Karim",
      role: "Chairman",
      email: "rashid.karim@nysa.example",
      authority: "National Youth Sport Authority",
      academies: "250",
      interests: ["inspections"],
      idempotencyKey: key,
    }),
  },
  startEmailSignIn: {
    as: PUBLIC,
    input: async (w, key) => ({
      email: `Huda.Nasser@${(await w.api.getSignInHelp()).domains[0]}`,
      method: "directory",
      idempotencyKey: key,
    }),
  },
  askForAccess: {
    as: PUBLIC,
    input: (_w, key) => ({ email: "new.person@nysa.example", idempotencyKey: key }),
  },
  savePilotStep: {
    input: (_w, key) => ({
      step: "hosting",
      done: true,
      next: "officials",
      hosting: "dedicated",
      idempotencyKey: key,
    }),
  },
  invitePilotAcademies: {
    input: async (w, key) => ({
      academyIds: [(await w.api.getPilotSetup()).academies.invitable[0].id],
      idempotencyKey: key,
    }),
  },
  chooseHosting: { input: (_w, key) => ({ choice: "shared", idempotencyKey: key }) },

  /* ---- the academy's side ---- */
  getAcademyRequirement: {
    input: async (w) => ({
      requirementId: (await w.api.getAcademyRequirements()).groups[0].rows[0].id,
    }),
  },
  sendAcademyRequirement: {
    input: async (w, key) => {
      const rows = (await w.api.getAcademyRequirements()).groups.flatMap((g: Api) => g.rows);
      const row = rows.find((r: Api) => r.state === "needs_you") ?? rows[0];
      return {
        requirementId: row.id,
        source: "upload",
        fileName: "certificate.pdf",
        idempotencyKey: key,
      };
    },
  },
  acceptAuthorityLink: {
    input: async (w, key) => ({
      linkId:
        (await w.api.getAuthorityLinks()).links.find((l: Api) => l.state === "waiting")?.id ??
        "lnk_federation",
      idempotencyKey: key,
    }),
  },
  declineAuthorityLink: {
    input: async (w, key) => ({
      linkId:
        (await w.api.getAuthorityLinks()).links.find(
          (l: Api) => l.state === "waiting" && !l.required,
        )?.id ?? "lnk_federation",
      idempotencyKey: key,
    }),
  },
  stopSharing: {
    input: async (w, key) => {
      const links = (await w.api.getAuthorityLinks()).links;
      const waiting = links.find((l: Api) => l.state === "waiting");
      if (waiting)
        await w.api.acceptAuthorityLink({ linkId: waiting.id, idempotencyKey: `${key}-accept` });
      const optional = (await w.api.getAuthorityLinks()).links.find((l: Api) => !l.required);
      return { linkId: optional?.id ?? "lnk_federation", idempotencyKey: key };
    },
  },
  getVisitInspectorPhoto: {
    input: async (w) => ({ visitId: (await w.api.getAcademyVisits()).visits[0].id }),
  },
  confirmVisit: {
    input: async (w, key) => ({
      visitId: (await w.api.getAcademyVisits()).visits[0].id,
      idempotencyKey: key,
    }),
  },
  askToMoveVisit: {
    input: async (w, key) => {
      const v = (await w.api.getAcademyVisits()).visits[0];
      return { visitId: v.id, date: v.closure?.freeDays?.[0] ?? null, idempotencyKey: key };
    },
  },
  addVisitTask: {
    input: async (w, key) => ({
      visitId: (await w.api.getAcademyVisits()).visits[0].id,
      text: "Print the register of staff.",
      assigneeIndex: 0,
      idempotencyKey: key,
    }),
  },
  setVisitTask: {
    input: async (w, key) => {
      const v = (await w.api.getAcademyVisits()).visits[0];
      await w.api.addVisitTask({
        visitId: v.id,
        text: "Print the register of staff.",
        assigneeIndex: 0,
        idempotencyKey: `${key}-add`,
      });
      const after = (await w.api.getAcademyVisits()).visits[0];
      const task = after.tasks.at(-1);
      return {
        visitId: v.id,
        taskId: task.id,
        done: true,
        revision: after.revision,
        idempotencyKey: key,
      };
    },
  },
  getAcademyFinding: {
    input: async (w) => {
      const f = (await w.api.getAcademyFindings()).findings[0];
      if (!f) throw new Error("this academy has no finding");
      return { findingId: f.id };
    },
  },
  replyToFinding: {
    input: async (w, key) => {
      const f =
        (await w.api.getAcademyFindings()).findings.find(
          (x: Api) => x.state === "overdue" || x.state === "waiting",
        ) ?? (await w.api.getAcademyFindings()).findings[0];
      if (!f) throw new Error("this academy has no finding");
      return {
        findingId: f.id,
        text: "The exit door was repaired on Sunday.",
        files: [],
        idempotencyKey: key,
      };
    },
  },
  getAcademyRequest: {
    input: async (w) => ({ requestId: (await w.api.getAcademyRequests()).requests[0].id }),
  },
  shareRequest: {
    input: async (w, key) => {
      const row = (await w.api.getAcademyRequests()).requests.find(
        (x: Api) => x.state === "waiting",
      );
      if (!row) throw new Error("nothing is waiting for this academy");
      const full = await w.api.getAcademyRequest({ requestId: row.id });
      return { requestId: row.id, recordIds: [full.askedRecordId], idempotencyKey: key };
    },
  },
  refuseRequest: {
    input: async (w, key) => {
      const row = (await w.api.getAcademyRequests()).requests.find(
        (x: Api) => x.state === "waiting",
      );
      if (!row) throw new Error("nothing is waiting for this academy");
      return {
        requestId: row.id,
        reason: "The record is held by the venue, not by the academy.",
        idempotencyKey: key,
      };
    },
  },
  askRequestQuestion: {
    input: async (w, key) => {
      const row = (await w.api.getAcademyRequests()).requests.find(
        (x: Api) => x.state === "waiting",
      );
      if (!row) throw new Error("nothing is waiting for this academy");
      return {
        requestId: row.id,
        question: "Which month does the request cover?",
        idempotencyKey: key,
      };
    },
  },
  withdrawRequestShare: {
    input: async (w, key) => {
      const row = (await w.api.getAcademyRequests()).requests.find(
        (x: Api) => x.state === "shared",
      );
      if (!row) throw new Error("this academy shared nothing");
      return { requestId: row.id, idempotencyKey: key };
    },
  },

  /* ---- the inspection spine: packs ---- */
  getChecklistPack: { input: () => ({ packId: "pack_routine" }) },
  getChecklistDiff: { input: () => ({ packId: "pack_routine", from: 2, to: 3 }) },
  getVisitPackProposal: {
    as: HEAD,
    input: () => ({
      academyId: A.academy,
      branchId: A.branch,
      kind: "routine",
      date: "2026-12-02",
      removeModules: ["sport:football"],
    }),
  },
  getVisitPack: { as: INSPECTOR_B, input: () => ({ inspectionId: SPINE.onSite }) },
  drawSample: {
    as: INSPECTOR_B,
    input: (_w, key) => ({
      inspectionId: SPINE.renewal,
      itemKey: "staff_file_sample",
      idempotencyKey: key,
    }),
  },
  submitItemAnswer: {
    as: INSPECTOR_B,
    input: async (w, key) => {
      const pack = await w.api.getVisitPack({ inspectionId: SPINE.onSite });
      return {
        inspectionId: SPINE.onSite,
        itemKey: "fence_no_gap",
        packVersionId: pack.packRef.packVersionId,
        value: { kind: "outcome", answer: "met" },
        seq: 1,
        capturedAt: "2026-11-14T16:41:00+04:00",
        idempotencyKey: key,
      };
    },
  },
  attachEvidence: {
    as: INSPECTOR_B,
    input: async (w, key) => {
      const file = await placePhoto(w, key, "fence.jpg");
      return {
        inspectionId: SPINE.onSite,
        itemKey: "fence_no_gap",
        fileId: file.fileId,
        sha256: sha256Hex(new TextEncoder().encode("place fence.jpg")),
        capturedAt: "2026-11-14T16:42:00+04:00",
        idempotencyKey: key,
      };
    },
  },
  getVisitClosePreview: { as: INSPECTOR_B, input: () => ({ inspectionId: SPINE.onSite }) },
  amendVisit: {
    as: INSPECTOR_B,
    input: (_w, key) => ({
      inspectionId: SPINE.routine,
      itemKey: "trade_licence",
      newValue: { kind: "on_file", state: "confirmed" },
      reason: "The register was checked again after the visit.",
      idempotencyKey: key,
    }),
  },
  /* ---- presence ---- */
  issuePresenceChallenge: {
    as: INSPECTOR_B,
    input: (_w, key) => ({ purpose: "start", inspectionId: SPINE.onSite, idempotencyKey: key }),
  },
  stampVisit: { as: INSPECTOR_B, input: (w, key) => stampInput(w, key) },
  checkPlace: {
    as: INSPECTOR_B,
    input: async (w) => ({ inspectionId: SPINE.onSite, place: await spinePlace(w) }),
  },
  confirmPlaceByCode: {
    as: INSPECTOR_B,
    input: (w, key) => ({
      inspectionId: SPINE.onSite,
      code: licenceCodeOf({ academy: "ace_tennis", branch: 0 }, w.clock.now),
      idempotencyKey: key,
    }),
  },
  proposeVisitPlace: {
    as: INSPECTOR_B,
    input: async (w, key) => ({
      inspectionId: SPINE.onSite,
      place: { at: [55.31, 25.21], accuracyM: 10 },
      signFileId: (await placePhoto(w, key, "sign.jpg")).fileId,
      idempotencyKey: key,
    }),
  },
  decideVisitPlace: {
    as: HEAD,
    input: async (w, key) => {
      const proposal = await asNth(w, "inspector", 0, async (api) =>
        api.proposeVisitPlace({
          inspectionId: SPINE.onSite,
          place: { at: [55.31, 25.21], accuracyM: 10 },
          signFileId: (await placePhoto(w, `${key}-p`, "sign.jpg")).fileId,
          idempotencyKey: `${key}-propose`,
        }),
      );
      // Accepting a place needs a reason (10 to 500 characters).
      return {
        proposalId: proposal.proposalId,
        decision: "accept",
        reason: "The branch moved and the new address is on file.",
        idempotencyKey: key,
      };
    },
  },
  recordAttemptedVisit: {
    as: INSPECTOR_B,
    input: async (w, key) => ({
      inspectionId: SPINE.onSite,
      gateFileId: (await placePhoto(w, key, "gate.jpg")).fileId,
      reason: "closed_gate",
      idempotencyKey: key,
    }),
  },
  reportVisitException: {
    as: INSPECTOR_B,
    input: (_w, key) => ({
      inspectionId: SPINE.onSite,
      kind: "entry_refused",
      refusedByRole: "reception",
      idempotencyKey: key,
    }),
  },
  listVisitExceptions: { as: HEAD },
  getVisitExceptionCounts: { as: HEAD },
  decideVisitException: {
    as: HEAD,
    input: async (w, key) => {
      const e = await raisedException(w, key);
      return { exceptionId: e.id, decision: "acknowledge", idempotencyKey: key };
    },
  },
  cannotMakeVisit: {
    as: INSPECTOR_C,
    input: (_w, key) => ({
      inspectionId: SPINE.next,
      reason: "illness",
      safetyAcknowledged: true,
      idempotencyKey: key,
    }),
  },
  declareConflict: {
    as: INSPECTOR_B,
    input: (_w, key) => ({ inspectionId: SPINE.onSite, kind: "family", idempotencyKey: key }),
  },
  requestSupervisorApproval: {
    as: INSPECTOR_C,
    input: (_w, key) => ({
      inspectionId: SPINE.next,
      reason: "The signal is weak and the place is hard to reach.",
      idempotencyKey: key,
    }),
  },
  approveVisitStart: {
    as: HEAD,
    input: async (w, key) => {
      const e = await asNth(w, "inspector", 1, (api) =>
        api.requestSupervisorApproval({
          inspectionId: SPINE.next,
          reason: "The signal is weak and the place is hard to reach.",
          idempotencyKey: `${key}-ask`,
        }),
      );
      return {
        exceptionId: e.id,
        reason: "Confirmed with the academy by telephone.",
        idempotencyKey: key,
      };
    },
  },
  rescheduleVisit: {
    as: HEAD,
    input: (_w, key) => ({
      inspectionId: SPINE.next,
      date: "2026-11-15",
      time: "10:00",
      reason: "other",
      idempotencyKey: key,
    }),
  },
  listBoundDevices: { as: HEAD },
  beginDeviceBinding: {
    as: HEAD,
    input: (_w, key) => ({ name: "iPad", kind: "native", platform: "ios", idempotencyKey: key }),
  },
  completeDeviceBinding: {
    as: HEAD,
    input: async (w, key) => {
      const b = await w.api.beginDeviceBinding({
        name: "iPad",
        kind: "native",
        platform: "ios",
        idempotencyKey: `${key}-begin`,
      });
      return {
        bindingId: b.bindingId,
        publicKeyId: "key_new_1",
        attestation: "ok",
        idempotencyKey: key,
      };
    },
  },
  requestRebind: {
    as: INSPECTOR_B,
    input: (_w, key) => ({ deviceId: SPINE.phone, reason: "new_phone", idempotencyKey: key }),
  },
  approveRebind: {
    as: HEAD,
    input: async (w, key) => {
      const r = await asNth(w, "inspector", 0, (api) =>
        api.requestRebind({
          deviceId: SPINE.phone,
          reason: "new_phone",
          idempotencyKey: `${key}-ask`,
        }),
      );
      return { rebindId: r.id, decision: "approve", idempotencyKey: key };
    },
  },
  /* ---- visit mode ---- */
  recordVisitEvents: {
    as: INSPECTOR_B,
    input: (w, key) => ({
      inspectionId: SPINE.onSite,
      events: [{ seq: 1, at: iso(w), kind: "section_opened", ref: "licensing" }],
      idempotencyKey: key,
    }),
  },
  pauseVisit: {
    as: INSPECTOR_B,
    input: (_w, key) => ({ inspectionId: SPINE.onSite, reason: "break", idempotencyKey: key }),
  },
  resumeVisit: {
    as: INSPECTOR_B,
    input: async (w, key) => {
      await w.api.pauseVisit({
        inspectionId: SPINE.onSite,
        reason: "break",
        idempotencyKey: `${key}-p`,
      });
      return { inspectionId: SPINE.onSite, idempotencyKey: key };
    },
  },
  requestHelp: {
    as: INSPECTOR_B,
    input: (_w, key) => ({ inspectionId: SPINE.onSite, idempotencyKey: key }),
  },
  getVisitTimeline: { as: HEAD, input: () => ({ inspectionId: SPINE.onSite }) },
  getVisitTime: { as: INSPECTOR_B, input: () => ({ inspectionId: SPINE.onSite }) },
  listVisitTimes: { as: HEAD },
  getInspectorTimes: { as: HEAD },
  reportIncident: {
    as: INSPECTOR_B,
    input: (w, key) => ({
      inspectionId: SPINE.onSite,
      kind: "injury",
      actionTaken: ["first_aid_given"],
      involved: ["athlete"],
      ageBand: "8_11",
      at: iso(w),
      where: "pitch",
      idempotencyKey: key,
    }),
  },
  /* ---- rules and reviews ---- */
  listVisitReviews: { as: HEAD },
  decideVisitReview: {
    as: HEAD,
    input: async (w, key) => {
      // Every clean visit is in the sample too, so the queue has rows whatever the sample world's flags are.
      const rules = await w.api.getVisitRules();
      await w.api.saveVisitRules({
        revision: rules.revision,
        reviewSamplePct: 100,
        idempotencyKey: `${key}-rules`,
      });
      const page = await w.api.listVisitReviews({ state: "waiting" });
      const row = page.items[0];
      if (!row) throw new Error("no visit waits for review");
      return { reviewId: row.id, decision: "accepted", idempotencyKey: key };
    },
  },
  getVisitRules: { as: HEAD },
  saveVisitRules: {
    as: HEAD,
    input: async (w, key) => ({
      revision: (await w.api.getVisitRules()).revision,
      placeMarginMeters: 200,
      reviewSamplePct: 20,
      idempotencyKey: key,
    }),
  },
  /* ---- handshake and receipt ---- */
  beginHandshake: {
    as: INSPECTOR_B,
    input: (_w, key) => ({ inspectionId: SPINE.onSite, phase: "start", idempotencyKey: key }),
  },
  skipHandshake: {
    as: INSPECTOR_B,
    input: (_w, key) => ({
      inspectionId: SPINE.onSite,
      phase: "start",
      reason: "academy_off_system",
      idempotencyKey: key,
    }),
  },
  lookupHandshake: {
    as: ACE_TENNIS,
    input: async (w, key) => ({ code: (await handshakeFor(w, key)).code, idempotencyKey: key }),
  },
  confirmHandshake: {
    as: ACE_TENNIS,
    input: async (w, key) => ({
      code: (await handshakeFor(w, key)).code,
      representative: SPINE.rep,
      idempotencyKey: key,
    }),
  },
  refuseHandshake: {
    as: ACE_TENNIS,
    input: async (w, key) => ({
      code: (await handshakeFor(w, key)).code,
      reason: "cannot_verify",
      idempotencyKey: key,
    }),
  },
  requestPublicHandshakeCode: {
    as: PUBLIC,
    input: async (w, key) => {
      const { seed } = await handshakeFor(w, key);
      return { token: seed.publicToken, idempotencyKey: key };
    },
  },
  completePublicHandshake: {
    as: PUBLIC,
    input: async (w, key) => {
      const { seed } = await handshakeFor(w, key);
      await w.api.requestPublicHandshakeCode({
        token: seed.publicToken,
        idempotencyKey: `${key}-ask`,
      });
      return {
        token: seed.publicToken,
        code: publicCodeOf(seed.handshakeId),
        representative: SPINE.rep,
        idempotencyKey: key,
      };
    },
  },
  getVisitReceipt: { as: ACE_TENNIS, input: () => ({ visitId: SPINE.onSite }) },
  signReceived: {
    as: ACE_TENNIS,
    input: (_w, key) => ({
      visitId: SPINE.onSite,
      decision: "received",
      representative: SPINE.rep,
      idempotencyKey: key,
    }),
  },
  /* ---- mystery ---- */
  listMysteryScenarios: { as: HEAD },
  listMysteryVisits: { as: HEAD },
  planMysteryVisit: {
    as: HEAD,
    input: (_w, key) => ({
      academyId: "aca_swim_new",
      branchId: "br_swim_new_1",
      scenarioKey: "parent_trial",
      window: SPINE.window,
      inspectorId: A.inspector,
      idempotencyKey: key,
    }),
  },
  submitMysteryChecklist: {
    as: INSPECTOR_B,
    input: async (w, key) => ({
      visitId: await mysteryFlow(w, key, "left"),
      answers: SPINE.scenarioAnswers,
      idempotencyKey: key,
    }),
  },
  extendMysteryChecklist: {
    as: HEAD,
    input: async (w, key) => ({
      visitId: await mysteryFlow(w, key, "left"),
      minutes: 15,
      reason: "The inspector's phone lost its signal on site.",
      idempotencyKey: key,
    }),
  },
  revealMystery: {
    as: HEAD,
    input: async (w, key) => ({
      visitId: await mysteryFlow(w, key, "submitted"),
      idempotencyKey: key,
    }),
  },
  getMysteryReveal: {
    as: SWIM_NEW,
    input: async (w, key) => {
      await mysteryFlow(w, key, "revealed");
      return undefined;
    },
  },
};

/** An API key's random prefix (and any secret) differs between two worlds on purpose. */
function scrubSecret(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value), (k, v) =>
    k === "prefix" || k === "secret" || k === "hash" ? "<random>" : v,
  );
}
