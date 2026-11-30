import { describe, expect, it } from "vitest";

import { OVERSIGHT_METHOD_DOMAINS } from "../contracts/api";
import { OVERSIGHT_ROUTES, type OversightMethod } from "../core/http/routes";
import { CASES } from "../testing/http-parity-inputs";
import {
  actorName,
  actorsFor,
  callOf,
  describeOutcome,
  keyFor,
  makeWorld,
  settle,
  wire,
  type Outcome,
} from "../testing/http-parity-kit";

/*
 * PARITY: every call of the contract made through the HTTP adapter and the mock server, compared
 * with the same call made directly on an identical fixture world. See `http-parity-kit.ts`.
 */

/**
 * What two worlds make differently on purpose: the object store's host counter and a signature in a
 * signed URL, and the random first characters of an API key.
 */
function unrandom(value: unknown): unknown {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value), (_k, v) =>
    typeof v === "string"
      ? v
          .replace(/fixture-object:\/\/store-\d+/g, "fixture-object://store-N")
          .replace(/sig=[0-9a-f]+/g, "sig=<signature>")
          .replace(/&n=\d+/g, "&n=<link>")
          .replace(/^ak_[0-9a-f]{4}$/, "ak_<random>")
      : v,
  );
}

const methods = Object.keys(OVERSIGHT_METHOD_DOMAINS) as OversightMethod[];
const report: Record<string, string> = {};
// The sign-in conversation is the identity provider's (the sign-in host): the adapter maps none
// of it to a request. It rejects, sends nothing, and says why (spec 7.8.2).
const providerSide = methods.filter((m) => !CASES[m]?.skip && OVERSIGHT_ROUTES[m].providerSide);
const driven = methods.filter((m) => !providerSide.includes(m));
describe("parity", () => {
  it.each(providerSide)("%s", async (method) => {
    const w = await makeWorld(actorsFor(OVERSIGHT_ROUTES[method].session)[0]!);
    const out: Outcome = await settle(() => callOf(w.http, method)(undefined));
    expect(out.ok, method).toBe(false);
    expect(out.ok ? undefined : out.error.code, method).toBe("unavailable");
    expect(out.ok ? "" : out.error.message, method).toContain("sign-in host");
    report[method] = `provider-side: the adapter rejects NotAvailableError("provider-side")`;
  });

  it.each(driven)("%s", async (method) => {
    const c = CASES[method] ?? {};
    const route = OVERSIGHT_ROUTES[method];
    if (c.skip) {
      report[method] = `skipped: ${c.skip}`;
      return;
    }
    let best = "";
    let bestRank = -1;
    for (const actor of c.as ?? actorsFor(route.session)) {
      const left = await makeWorld(actor, { approvalsEnforced: c.enforced });
      const right = await makeWorld(actor, { approvalsEnforced: c.enforced });
      const key = keyFor(method);
      const build = async (w: typeof left) => {
        if (c.input) return c.input(w, key);
        const input: Record<string, unknown> = {};
        for (const p of route.pathParams) input[p] = "x";
        if (route.idempotent) input["idempotencyKey"] = key;
        return Object.keys(input).length ? input : undefined;
      };
      let inLeft: unknown;
      let inRight: unknown;
      try {
        inLeft = await build(left);
        inRight = await build(right);
      } catch (e) {
        // This role cannot even prepare the call (a read it needs is not its own).
        if (bestRank < 0) best = `not prepared as ${actorName(actor)}: ${(e as Error).message}`;
        continue;
      }
      const viaHttp: Outcome = await settle(() => callOf(left.http, method)(inLeft));
      const direct: Outcome = await settle(() => callOf(right.api, method)(inRight));
      const scrubbed = (o: Outcome): Outcome =>
        o.ok
          ? { ok: true, value: wire(c.scrub ? c.scrub(unrandom(o.value)) : unrandom(o.value)) }
          : o;
      if (JSON.stringify(scrubbed(viaHttp)) !== JSON.stringify(scrubbed(direct))) {
        report[method] = `MISMATCH as ${actorName(actor)}`;
        if (process.env["PARITY_REPORT"])
          console.log(
            `MISMATCH ${method} as ${actorName(actor)}: http=${JSON.stringify(viaHttp).slice(0, 160)} direct=${JSON.stringify(direct).slice(0, 160)}`,
          );
      }
      expect(scrubbed(viaHttp), `${method} as ${actorName(actor)}`).toEqual(scrubbed(direct));
      const text = `${describeOutcome(viaHttp)} as ${actorName(actor)}${viaHttp.ok ? "" : `: ${viaHttp.error.message} ${JSON.stringify(viaHttp.error.details).slice(0, 140)}`}`;
      if (viaHttp.ok) {
        report[method] = text;
        return;
      }
      // The most telling refusal: a validation or state refusal says more than a missing permission.
      const rank = viaHttp.error.code === "permission_denied" ? 1 : 2;
      if (rank >= bestRank) {
        best = text;
        bestRank = rank;
      }
    }
    report[method] = `refused identically: ${best}`;
  });

  it("the adapter answers every call the way the fixture does: the calls it does not make are the demo's and the identity provider's", () => {
    const lines = Object.entries(report)
      .map(([m, r]) => `${m}\t${r}`)
      .join("\n");
    if (process.env["PARITY_REPORT"]) console.log(lines);
    expect(Object.keys(report).sort()).toEqual([...methods].sort());
    // Driven with a valid input, signed in as a role (or the portal's owner, or nobody) the route
    // takes, and answered with the same value: every call but the ones the server does not have
    // (the demo's stand-in, and the sign-in conversation that `buildSignInRedirect` replaces).
    const notOk = Object.entries(report).filter(([, r]) => !r.startsWith("ok as "));
    const expected = methods.filter(
      (m) => OVERSIGHT_ROUTES[m].demoOnly || OVERSIGHT_ROUTES[m].providerSide,
    );
    expect(notOk.map(([m]) => m).sort()).toEqual([...expected].sort());
    expect(expected).toContain("extendSession");
    expect(expected).toContain("beginSignIn");
  });
});
