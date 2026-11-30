import { createFixtureOversightApi } from "../core/fixture/index";
import { createHttpOversightApi } from "../core/http/adapter";
import {
  createMockFetch,
  createMockServer,
  type MockFetch,
  type MockServer,
} from "../core/http/mock-server";
import type { OversightMethod } from "../core/http/routes";
import { isApiError, type ApiError, type OversightApi } from "../index";

/*
 * The parity harness (not a test file): two identical fixture worlds, one reached through the HTTP
 * adapter and the mock server (`createMockFetch`), one called directly. Every call of the contract
 * is made on both with the same input and the two outcomes are compared: the same answer (as JSON,
 * which is what the wire carries) or the same refusal (code, message, reason, details). A write is
 * made once on each world, so the two end in the same state.
 */

export const START = Date.parse("2026-11-16T09:00:00Z");

export type Actor =
  | { kind: "official"; role: string; nth?: number }
  | { kind: "portal"; academyId?: string }
  | { kind: "public" };

export const OFFICIAL_ROLES = [
  "head_of_licensing",
  "chairman",
  "inspector",
  "safeguarding_lead",
  "analyst",
  "call_centre",
  "auditor",
] as const;

export const ACTORS: Actor[] = [
  ...OFFICIAL_ROLES.map((role) => ({ kind: "official", role }) as Actor),
  { kind: "portal" },
  { kind: "public" },
];

/** The sessions a call of this route can be made with, the likeliest first. */
export function actorsFor(session: "none" | "official" | "portal" | "either"): Actor[] {
  const officials = ACTORS.filter((a) => a.kind === "official");
  // The portal's owners of the academies the sample world has a story for.
  const portal: Actor[] = [
    undefined,
    "aca_falcons",
    "aca_karate",
    "aca_gymnastics",
    "aca_ace_tennis",
    "aca_dunes",
    "aca_padel",
    "aca_swim_new",
  ].map((academyId) => ({ kind: "portal", academyId }) as Actor);
  const none = ACTORS.filter((a) => a.kind === "public");
  if (session === "official") return officials;
  if (session === "portal") return portal;
  if (session === "either") return [...officials, ...portal];
  return [...none, officials[0]!];
}

export const actorName = (a: Actor) => (a.kind === "official" ? a.role : a.kind);

export interface World {
  /** The fixture adapter itself: what the HTTP answer must equal. */
  api: OversightApi;
  server: MockServer;
  fetcher: MockFetch;
  /** The HTTP adapter over the mock `fetch`. */
  http: OversightApi;
  clock: { now: number };
  actor: Actor;
}

let counter = 0;
export const keyFor = (label: string) => `parity-${label}-${(counter += 1)}`;

export async function makeWorld(
  actor: Actor,
  options: { authorityId?: string; approvalsEnforced?: boolean } = {},
): Promise<World> {
  const clock = { now: START };
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId: options.authorityId ?? "auth_nysa",
    approvalsEnforced: options.approvalsEnforced,
    clock: () => clock.now,
  });
  const server = createMockServer({ api });
  const fetcher = createMockFetch({ server });
  const http = createHttpOversightApi({ baseUrl: "", fetch: fetcher, strict: true });
  const world: World = { api, server, fetcher, http, clock, actor };
  await signIn(world, actor);
  return world;
}

/** Signs the actor in on the fixture and opens the HTTP session of the same person. */
export async function signIn(world: World, actor: Actor): Promise<void> {
  world.fetcher.cookies.clear();
  const demo = world.api.demo!;
  if (actor.kind === "official") {
    const official = (await demo.listDemoOfficials()).filter((o) => o.role === actor.role)[
      actor.nth ?? 0
    ];
    if (!official) throw new Error(`no sample official with role ${actor.role}`);
    await demo.signInAs({ officialId: official.id, idempotencyKey: keyFor("signin") });
    const [name, value] = world.server.issueSession("official").split("=") as [string, string];
    world.fetcher.cookies.set(name, value);
  } else if (actor.kind === "portal") {
    const viewers = await demo.listAcademyViewers();
    const academyId = actor.academyId ?? viewers[0]!.academyId;
    await demo.signInAsAcademy({ academyId, role: "owner", idempotencyKey: keyFor("portal") });
    // The portal's own session: its hand-off to the academy's sign-in, answered as its owner.
    // (Sign-ins are limited to ten a minute: the clock of the world moves on.)
    world.clock.now += 13_000;
    const begun = (await world.api.beginPortalSignIn()) as { state: string };
    const back = await demo.answerAsIdentityProvider({
      state: begun.state,
      academyId,
      role: "owner",
      idempotencyKey: keyFor("portal-answer"),
    });
    await world.api.completePortalSignIn(back);
    const [name, value] = world.server.issueSession("portal").split("=") as [string, string];
    world.fetcher.cookies.set(name, value);
  }
}

/** What a call came to: an answer as the wire carries it, or a typed refusal. */
export type Outcome =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; reason?: string; details: unknown } };

export const wire = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

export async function settle(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { ok: true, value: wire(await run()) };
  } catch (e) {
    if (isApiError(e))
      return {
        ok: false,
        error: {
          code: e.code,
          message: e.message,
          reason: e.reason,
          details: wire((e as ApiError).details),
        },
      };
    // A TypeError the fixture throws for a missing input is "refused" too, with its text.
    return {
      ok: false,
      error: { code: "thrown", message: e instanceof Error ? e.message : String(e), details: [] },
    };
  }
}

export const describeOutcome = (o: Outcome) =>
  o.ok ? "ok" : `${o.error.code}${o.error.reason ? `/${o.error.reason}` : ""}`;

export type MethodCall = (input?: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>;

export const callOf = (api: OversightApi, method: OversightMethod): MethodCall =>
  (api[method] as unknown as MethodCall).bind(api);
