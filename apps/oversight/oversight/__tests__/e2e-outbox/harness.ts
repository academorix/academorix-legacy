/*
 * The page of the two-tab outbox journey (run.mjs): the inspector app's own outbox pieces, put together the way
 * `src/components/inspector-outbox/inspector-outbox.tsx` puts them together (the encrypted device vault, the Web Locks leader, the
 * BroadcastChannel signal, the engine), with two differences: an item is sent to the journey's counting server
 * (`POST /__outbox/send`) instead of through the contract, so the server can say how many sends reached it, and
 * the official's device key is worked out on the page from their id (the server gives the real one).
 *
 * The official is signed in as `?owner=<id>`: the outbox is keyed by the official, and two tabs of one official
 * share one store, which is what the journey checks. Nothing here is imported by the app.
 */
import { importDeviceKey } from "@academorix/oversight-api/device-vault";

import {
  createOutboxEngine,
  type OutboxEngine,
} from "../../src/functions/outbox-engine.function.ts";
import { createLeader, createTabSignal } from "../../src/functions/outbox-leader.function.ts";
import { openInspectorVault, vaultStore } from "../../src/functions/outbox-vault.function.ts";
import type { OutboxDraft } from "../../src/functions/outbox.function.ts";

interface HarnessState {
  ready: boolean;
  leader: boolean;
  online: boolean;
  states: string[];
}

declare global {
  interface Window {
    outboxHarness: {
      state(): HarnessState;
      enqueue(count: number, tag: string): Promise<number>;
      idle(): Promise<void>;
    };
  }
}

const params = new URLSearchParams(location.search);
const ownerId = params.get("owner") ?? "off_journey";
const tab = params.get("tab") ?? "tab";

let engine: OutboxEngine | null = null;
const tabName = `academorix-oversight-outbox:${ownerId}`;
const tabs = createTabSignal({
  channel: new BroadcastChannel(tabName),
  onChanged: () => void engine?.refresh(),
});
const leader = createLeader({
  locks: navigator.locks,
  name: tabName,
  onChange: (isLeader) => {
    if (isLeader) void engine?.refresh();
  },
});

const draftOf = (tag: string, n: number): OutboxDraft => ({
  id: `itm_${tag}_${n}`,
  ownerId,
  inspectionId: "insp_journey",
  key: `key_${tag}_${n}`,
  subject: { academyId: "aca_journey", academyName: { en: "Sample academy" } },
  payload: { kind: "start" },
});

/** The journey's stand-in for `getInspectorDeviceKey`: the same 32 bytes for the same official in every tab. */
async function journeyKey() {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`outbox-journey:${ownerId}`)),
  );
  const key = btoa(String.fromCharCode(...digest))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const now = Date.now();
  return importDeviceKey({
    keyId: `dk_journey_${ownerId}`,
    key,
    officialId: ownerId,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 43_200_000).toISOString(),
  });
}

async function boot(): Promise<void> {
  const vault = openInspectorVault(window.localStorage, await journeyKey());
  const persistent = vault.persisted;
  const store = vaultStore(vault, {
    onNotKept: () => engine?.storageLost(),
    ...(navigator.locks ? { locks: navigator.locks } : {}),
  });
  engine = createOutboxEngine({
    store,
    ownerId,
    persistent,
    leader,
    onWritten: tabs.notify,
    async send(item, _items, signal) {
      const res = await fetch("/__outbox/send", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": item.key },
        body: JSON.stringify({ key: item.key, tab }),
        signal,
      });
      if (!res.ok) throw new Error(`send answered ${res.status}`);
    },
    async probe() {
      const res = await fetch("/__outbox/probe", { cache: "no-store" });
      if (!res.ok) throw new Error(`probe answered ${res.status}`);
    },
    browserOnline: () => navigator.onLine,
  });
  await engine.init();
  const changed = () => engine?.browserChanged();
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  leader.start();
}

window.outboxHarness = {
  state: () => {
    const snap = engine?.getSnapshot();
    return {
      ready: snap?.ready ?? false,
      leader: leader.isLeader(),
      online: snap?.online ?? false,
      states: (snap?.items ?? []).map((i) => i.state),
    };
  },
  async enqueue(count, tag) {
    if (!engine) throw new Error("The outbox is not open yet.");
    const drafts = Array.from({ length: count }, (_, n) => draftOf(tag, n));
    const items = await engine.enqueue({ drafts });
    return items.length;
  },
  idle: () => engine?.idle() ?? Promise.resolve(),
};

void boot();
