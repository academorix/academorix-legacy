import assert from "node:assert/strict";
import { test } from "node:test";

import { applyUpdate, registerWorker, updateOfferedOn, watchForUpdate } from "../pwa.function.ts";
import {
  announceUpdate,
  pendingUpdate,
  resetUpdate,
  subscribeUpdate,
} from "../update-ready.function.ts";

type Listener = () => void;
const worker = (state = "installing") => {
  const listeners: Listener[] = [];
  return {
    state,
    posted: [] as unknown[],
    addEventListener: (_type: string, l: Listener) => void listeners.push(l),
    postMessage(message: unknown) {
      this.posted.push(message);
    },
    fire: () => listeners.forEach((l) => l()),
  };
};
const registration = (
  over: {
    waiting?: ReturnType<typeof worker> | null;
    installing?: ReturnType<typeof worker> | null;
  } = {},
) => {
  const listeners: Listener[] = [];
  return {
    waiting: over.waiting ?? null,
    installing: over.installing ?? null,
    addEventListener: (_type: string, l: Listener) => void listeners.push(l),
    found: () => listeners.forEach((l) => l()),
  };
};
const container = (controlled: boolean) => {
  const listeners: Listener[] = [];
  return {
    controller: controlled ? ({} as ServiceWorker) : null,
    addEventListener: (_type: string, l: Listener) => void listeners.push(l),
    changed: () => listeners.forEach((l) => l()),
  };
};
// The fakes carry only what the watch reads; the cast says so once.
const asReg = (r: unknown) => r as Parameters<typeof watchForUpdate>[0];
const asBox = (c: unknown) => c as Parameters<typeof watchForUpdate>[1];

test("the notice is offered on every page except inside the inspector's app", () => {
  for (const page of ["/", "/alerts", "/reports/x", "/inspection", "/inspectors"])
    assert.equal(updateOfferedOn(page), true, page);
  for (const page of ["/inspector", "/inspector/", "/inspector/visits/INS-1"])
    assert.equal(updateOfferedOn(page), false, page);
});

test("a worker already waiting under a controlled page is an update", () => {
  let said = 0;
  watchForUpdate(
    asReg(registration({ waiting: worker("installed") })),
    asBox(container(true)),
    () => said++,
  );
  assert.equal(said, 1);
});

test("the first install of a page's worker is not an update", () => {
  let said = 0;
  watchForUpdate(
    asReg(registration({ waiting: worker("installed") })),
    asBox(container(false)),
    () => said++,
  );
  assert.equal(said, 0);
  const installing = worker("installing");
  const reg = registration({ installing });
  watchForUpdate(asReg(reg), asBox(container(false)), () => said++);
  reg.found();
  installing.state = "installed";
  installing.fire();
  assert.equal(said, 0);
});

test("a worker found later says so once it is installed, and not before", () => {
  let said = 0;
  const installing = worker("installing");
  const reg = registration({ installing });
  watchForUpdate(asReg(reg), asBox(container(true)), () => said++);
  reg.found();
  installing.fire();
  assert.equal(said, 0);
  installing.state = "installed";
  installing.fire();
  assert.equal(said, 1);
});

test("applying asks the waiting worker to take over and reloads when it has", () => {
  const waiting = worker("installed");
  const box = container(true);
  let reloads = 0;
  applyUpdate({ waiting: waiting as unknown as ServiceWorker }, asBox(box), () => reloads++);
  assert.deepEqual(waiting.posted, [{ type: "SKIP_WAITING" }]);
  assert.equal(reloads, 0);
  box.changed();
  assert.equal(reloads, 1);
});

test("registering hands the caller an apply function only when an update waits", async () => {
  const reg = registration({ waiting: worker("installed") });
  const box = { ...container(true), register: async () => reg };
  let apply: (() => void) | null = null;
  const asked = await registerWorker({
    production: true,
    buildId: "b1",
    secure: true,
    navigator: { serviceWorker: box as unknown as ServiceWorkerContainer },
    onUpdateReady: (a) => (apply = a),
  });
  assert.equal(asked, true);
  assert.equal(typeof apply, "function");

  let called = false;
  const quiet = { ...container(true), register: async () => registration() };
  await registerWorker({
    production: true,
    buildId: "b1",
    secure: true,
    navigator: { serviceWorker: quiet as unknown as ServiceWorkerContainer },
    onUpdateReady: () => (called = true),
  });
  assert.equal(called, false);
});

test("the store keeps the waiting update and tells its listeners", () => {
  resetUpdate();
  assert.equal(pendingUpdate(), null);
  let heard = 0;
  const off = subscribeUpdate(() => heard++);
  const apply = () => undefined;
  announceUpdate(apply);
  assert.equal(pendingUpdate(), apply);
  assert.equal(heard, 1);
  off();
  announceUpdate(apply);
  assert.equal(heard, 1);
  resetUpdate();
});
