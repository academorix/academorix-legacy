import assert from "node:assert/strict";
import { test } from "node:test";

import {
  academyFilterApplies,
  actorsOf,
  filtersFrom,
  paramsOf,
  queryOf,
  readValue,
} from "../history.function.ts";

test("filters come from the address and survive a round trip", () => {
  const f = filtersFrom(
    new URLSearchParams("source=trail&key=plan&academy=ten_1&actor=usr_2&junk=1"),
  );
  assert.deepEqual(f, { source: "trail", key: "plan", tenantId: "ten_1", actorId: "usr_2" });
  assert.equal(paramsOf(f).toString(), "source=trail&key=plan&academy=ten_1&actor=usr_2");
  assert.equal(paramsOf(filtersFrom(new URLSearchParams(""))).toString(), "source=flags");
});

test("a source the operator may not read falls back to one they may", () => {
  const allowed = ["flags", "settings", "platform"];
  assert.equal(filtersFrom(new URLSearchParams("source=trail"), allowed).source, "flags");
  assert.equal(filtersFrom(new URLSearchParams("source=nonsense")).source, "flags");
  assert.equal(filtersFrom(new URLSearchParams("source=platform"), allowed).source, "platform");
});

test("the academy filter is sent only where a change can belong to an academy", () => {
  assert.equal(academyFilterApplies("flags"), true);
  assert.equal(academyFilterApplies("trail"), true);
  assert.equal(academyFilterApplies("settings"), false);
  assert.equal(academyFilterApplies("platform"), false);
  const f = { key: "", tenantId: "ten_1", actorId: "" };
  assert.deepEqual(queryOf({ ...f, source: "flags" }), { source: "flags", tenantId: "ten_1" });
  assert.deepEqual(queryOf({ ...f, source: "settings" }), { source: "settings" });
  assert.deepEqual(queryOf({ source: "trail", key: "release.*", tenantId: "", actorId: "usr_1" }), {
    source: "trail",
    key: "release.*",
    actorId: "usr_1",
  });
});

test("stored values read as a person would say them", () => {
  assert.deepEqual(readValue(null), { kind: "none", text: "" });
  assert.deepEqual(readValue("null"), { kind: "none", text: "" });
  assert.deepEqual(readValue("true"), { kind: "on", text: "" });
  assert.deepEqual(readValue("false"), { kind: "off", text: "" });
  assert.deepEqual(readValue('"claude-sonnet-5-5"'), { kind: "text", text: "claude-sonnet-5-5" });
  assert.deepEqual(readValue("60000"), { kind: "text", text: "60000" });
  assert.deepEqual(readValue('["support","billing"]'), { kind: "text", text: "support, billing" });
  assert.deepEqual(
    readValue(
      '{"platform":"ios","minimumVersion":"1.2.0","forceUpdateBelow":"1.0.0","updateUrl":null}',
    ),
    { kind: "text", text: "platform: ios · minimumVersion: 1.2.0 · forceUpdateBelow: 1.0.0" },
  );
  // Not JSON: shown as it is, never dropped.
  assert.deepEqual(readValue("set"), { kind: "text", text: "set" });
});

test("the actor choices are the page's distinct actors, by name", () => {
  assert.deepEqual(
    actorsOf([
      { actorId: "usr_b", actorName: "Sam" },
      { actorId: "usr_a", actorName: "Ada" },
      { actorId: "usr_b", actorName: "Sam" },
      { actorId: null, actorName: "" },
      { actorId: "usr_c", actorName: "" },
    ]),
    [
      { id: "usr_a", label: "Ada" },
      { id: "usr_b", label: "Sam" },
      { id: "usr_c", label: "usr_c" },
    ],
  );
});
