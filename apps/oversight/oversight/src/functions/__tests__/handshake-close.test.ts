import assert from "node:assert/strict";
import { test } from "node:test";

// The demo's simulated proofs: a production build has none (`src/functions/demo/device-proofs.function.ts`).
import "../demo/device-proofs.function.ts";

import type { VisitChecklist } from "@academorix/oversight-api";

import { closeDraft } from "../outbox-draft.function.ts";
import {
  enqueueDraft,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";
import { writeFor } from "../outbox-send.function.ts";

/*
 * The academy's part of the sign-off travels through the outbox with the close: what it did (`receipt`), who stood for
 * it and, when it signed on the inspector's phone, `handPhone` (the weakest form). Nothing of it is sent when it was
 * not given, so the older close is unchanged.
 */

let counter = 0;
const env = { ownerId: "o1", newId: () => `id${(counter += 1)}-abcdef` };
const checklist = {
  inspection: { id: "v1", academy: { id: "a1", name: { en: "Elite" } } },
} as unknown as VisitChecklist;
const subject = { academyId: "a1", academyName: { en: "Elite" } as never };

function queued(payload: OutboxPayload): OutboxItem[] {
  counter += 1;
  const draft: OutboxDraft = {
    id: `q${counter}`,
    ownerId: "o1",
    inspectionId: "v1",
    key: `key-${counter}`,
    subject,
    payload,
  };
  return enqueueDraft([], draft, counter, 1000).items;
}

test("a close that gives only the older signature is as it was", () => {
  const set = closeDraft(env, checklist, { signature: "signed", key: "k1" });
  assert.deepEqual(set.drafts[0]!.payload, { kind: "close", signature: "signed" });
});

test("the academy's receipt, its representative and the hand-the-phone flag are kept in the close item", () => {
  const set = closeDraft(env, checklist, {
    signature: "signed",
    receipt: "received",
    representative: { role: "manager", displayName: "Layla Hassan" },
    handPhone: true,
    key: "k2",
  });
  assert.deepEqual(set.drafts[0]!.payload, {
    kind: "close",
    signature: "signed",
    receipt: "received",
    representative: { role: "manager", displayName: "Layla Hassan" },
    handPhone: true,
  });
});

test("refusing to sign is a receipt of its own and carries no hand-phone flag", () => {
  const set = closeDraft(env, checklist, { signature: "declined", receipt: "refused", key: "k3" });
  const payload = set.drafts[0]!.payload;
  assert.equal(payload.kind, "close");
  assert.equal("handPhone" in payload, false);
  assert.equal("representative" in payload, false);
});

test("the send is the one closeVisit call with what the academy did, and the flag only when it is true", () => {
  const items = queued({
    kind: "close",
    signature: "signed",
    receipt: "received",
    representative: { role: "owner", displayName: "Omar Saleh" },
    handPhone: true,
  });
  const item = items[items.length - 1]!;
  assert.deepEqual(writeFor(item, items), {
    call: "closeVisit",
    input: {
      inspectionId: "v1",
      signature: "signed",
      receipt: "received",
      representative: { role: "owner", displayName: "Omar Saleh" },
      handPhone: true,
      idempotencyKey: item.key,
    },
  });
  const plain = queued({ kind: "close", signature: "declined", receipt: "declined" });
  const sent = writeFor(plain[plain.length - 1]!, plain);
  assert.ok(sent);
  assert.equal("handPhone" in (sent.input as object), false);
  assert.equal((sent.input as { receipt?: string }).receipt, "declined");
});
