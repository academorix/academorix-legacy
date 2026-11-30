import type { CallOptions, OversightApi } from "../../contracts/api";
import { academiesFixture } from "./academies";
import { academySideFixture } from "./academy-side";
import { officialPhotoFixture } from "./official-photo";
import { academyRecordFixture } from "./academy-record";
import { accessFixture } from "./access";
import { alertRulesFixture } from "./alertrules";
import { alertsFixture } from "./alerts";
import { apiKeysFixture } from "./api-keys";
import { applicationsFixture } from "./applications";
import { boundaryImportFixture } from "./boundary-import";
import { directoryFixture } from "./directory";
import { liveFixture } from "./live";
import { mobileFixture } from "./mobile";
import { approvalsFixture } from "./approvals";
import { customChainsFixture } from "./customchains";
import { deliveriesFixture } from "./deliveries";
import { customConnectionsFixture } from "./customconnections";
import { assistantFixture } from "./assistant";
import { authFixture } from "./auth";
import { appealsFixture } from "./appeals";
import { auditFixture } from "./audit";
import { callsFixture } from "./calls";
import { casesFixture } from "./cases";
import { compareFixture } from "./compare";
import { entitiesFixture } from "./entities";
import { evidenceFixture } from "./evidence";
import { exportsFixture } from "./exports";
import { fieldFixture } from "./field";
import { filesFixture } from "./files";
import { gisRulesFixture } from "./gis-rules";
import { inspectionsFixture } from "./inspections";
import { leadContactFixture } from "./lead-contact";
import { coverageDrawFixture } from "./coverage-draw";
import { locationAskFixture } from "./location-ask";
import { mapFixture } from "./map";
import { onboardingFixture } from "./onboarding";
import { nationalFixture } from "./national";
import { overviewFixture } from "./overview";
import { quickNoteFixture } from "./quicknote";
import { handshakeFixture } from "./handshake";
import { mysteryFixture } from "./mystery";
import { packsFixture } from "./packs";
import { presenceFixture } from "./presence";
import { visitModeFixture } from "./visit-mode";
import { participationFixture } from "./participation";
import { portalFixture } from "./portal";
import { registerFixture } from "./register";
import { reportsFixture } from "./reports";
import { requestsFixture } from "./requests";
import { FixtureRuntime, type FixtureOptions } from "./runtime";
import { safeguardingFixture } from "./safeguarding";
import { scoreGuideFixture } from "./score-guide";
import { searchFixture } from "./search";
import { demoFixture, sessionFixture } from "./session";
import { settingsFixture } from "./settings";
import { setupFixture } from "./setup";
import { standardCompareFixture } from "./standardcompare";
import { standardsFixture } from "./standards";

export type { FixtureOptions, StorageLike } from "./runtime";

/**
 * The demo adapter: the invented sample world behind the real contract. It behaves like the
 * server (session, reach, suppression, latency, errors, saved writes), so a screen built on it
 * needs no change when its domain is switched to the HTTP adapter. Never imported by a screen:
 * only the app's `lib/backend.ts` builds it.
 */
export function createFixtureOversightApi(options: FixtureOptions = {}): OversightApi {
  const rt = new FixtureRuntime(options);
  const api: OversightApi = {
    ...sessionFixture(rt),
    ...authFixture(rt),
    ...overviewFixture(rt),
    ...mapFixture(rt),
    ...locationAskFixture(rt),
    ...coverageDrawFixture(rt),
    ...entitiesFixture(rt),
    ...academiesFixture(rt),
    ...inspectionsFixture(rt),
    ...fieldFixture(rt),
    ...packsFixture(rt),
    ...presenceFixture(rt),
    ...visitModeFixture(rt),
    ...handshakeFixture(rt),
    ...mysteryFixture(rt),
    ...quickNoteFixture(rt),
    ...casesFixture(rt),
    ...callsFixture(rt),
    ...appealsFixture(rt),
    ...safeguardingFixture(rt),
    ...leadContactFixture(rt),
    ...participationFixture(rt),
    ...reportsFixture(rt),
    ...deliveriesFixture(rt),
    ...requestsFixture(rt),
    ...registerFixture(rt),
    ...portalFixture(rt),
    ...assistantFixture(rt),
    ...setupFixture(rt),
    ...accessFixture(rt),
    ...auditFixture(rt),
    ...settingsFixture(rt),
    ...filesFixture(rt),
    ...exportsFixture(rt, () => final),
    ...standardsFixture(rt),
    ...standardCompareFixture(rt),
    ...evidenceFixture(rt),
    ...alertsFixture(rt),
    ...customChainsFixture(rt),
    ...approvalsFixture(rt),
    ...customConnectionsFixture(rt),
    ...apiKeysFixture(rt),
    ...applicationsFixture(rt),
    ...boundaryImportFixture(rt),
    ...directoryFixture(rt),
    ...liveFixture(rt),
    ...mobileFixture(rt, () => final),
    ...alertRulesFixture(rt),
    ...academyRecordFixture(rt),
    ...compareFixture(rt),
    ...nationalFixture(rt),
    ...scoreGuideFixture(rt),
    ...searchFixture(rt),
    ...gisRulesFixture(rt),
    ...onboardingFixture(rt),
    ...academySideFixture(rt),
    ...officialPhotoFixture(rt),
    demo: demoFixture(rt),
    buildSignInRedirect: null,
  };
  const final = cancellable(rt, api);
  return final;
}

/**
 * Gives every call the second argument of the contract (`options.signal`): the domain files stay
 * as they are, and the runtime honours the signal while the call waits and before a write commits.
 */
function cancellable(rt: FixtureRuntime, api: OversightApi): OversightApi {
  const out: Record<string, unknown> = { demo: api.demo, buildSignInRedirect: null };
  for (const [name, fn] of Object.entries(api)) {
    if (name === "demo" || name === "buildSignInRedirect" || typeof fn !== "function") continue;
    const call = fn as (input?: unknown) => Promise<unknown>;
    out[name] = (input?: unknown, options?: CallOptions) =>
      rt.withSignal(options?.signal, () => call(input));
  }
  return out as unknown as OversightApi;
}
