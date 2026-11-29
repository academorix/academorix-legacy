import { newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy, webhooks } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { auditRecorded } from "../../../audit/src/infra/topics";
import { deliveryRequested } from "../modules/webhooks/events/delivery-requested.event";
import { endpointUrlProblem, normalizeEvents } from "../modules/webhooks/functions/domain";
import { WebhookDeliveryRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * The order of the steps of this service's endpoints, pinned through what a caller, the delivery
 * queue topic and the audit topic can see:
 *
 *   tenant caller  ->  permission at the academy ROOT  ->  input checks (prepare)
 *                  ->  Idempotency-Key checks and replay lookup  ->  one transaction
 *                  ->  (sendTest, replayDelivery) the delivery is made / queued after the commit
 *                  ->  audit (updateEndpoint, createEndpoint, rotateSecret) ->  answer
 *
 * Permission comes before the input check and before the key; the input check comes before the
 * key (replayDelivery's id check too, updateEndpoint's url and event checks too; the endpoint id
 * of update / sendTest is judged INSIDE the replay, so only after a key); a replay runs nothing
 * (no second row, no second publish, no second audit line); a failure stores nothing. The
 * permission is checked at the academy root, not "anywhere the caller holds it": a grant on a
 * branch alone is refused, on the generated endpoints and on the hand-written ones. sendTest and
 * replayDelivery never audit. The signing secret is answered once and never reaches an audit line.
 * Any change to how these endpoints are built, by hand or by the service generator, must keep
 * every case here green without editing it.
 *
 * Fake data only: example hosts, no name, no date of birth. The delivery queue topic is stubbed
 * (and counted) so the real worker, an https POST, never runs.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("missing_permission", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

/** Every handler is attached in the same tick (`failure` never rejects), so no call is left unhandled. */
const failures = (ps: Promise<unknown>[]) => Promise.all(ps.map(failure));

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const missingKey: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};

const invalidKey: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
  stable: "idempotency_key_invalid",
};

const denied = (permission: "settings.tenant.view" | "settings.tenant.edit"): Stable => ({
  code: "permission_denied",
  message: `missing permission ${permission}`,
  stable: "missing_permission",
});

/** A caller with no grants has no academy root at all: the message names no permission. */
const noRoot: Stable = {
  code: "permission_denied",
  message: "missing permission",
  stable: "missing_permission",
};

const badEndpointId: Stable = {
  code: "invalid_argument",
  message: "not a webhook endpoint id",
  stable: "invalid_id",
};
const badDeliveryId: Stable = {
  code: "invalid_argument",
  message: "not a delivery id",
  stable: "invalid_id",
};
const endpointMissing: Stable = {
  code: "not_found",
  message: "webhook endpoint not found",
  stable: "webhook_endpoint_not_found",
};
const deliveryMissing: Stable = {
  code: "not_found",
  message: "delivery not found",
  stable: "webhook_delivery_not_found",
};
const endpointDisabled: Stable = {
  code: "failed_precondition",
  message: "enable the endpoint first",
  stable: "webhook_endpoint_disabled",
};

const URL_OK = "https://hooks.example.com/order";
const EVENTS = ["invoice.paid"];

interface World {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
  /** A coach: no settings permission at all. */
  coach: AuthData;
  /** The owner role, granted on a branch only: not the academy root. */
  branchOwner: AuthData;
  /** No grants at all, so no root. */
  nobody: AuthData;
}

// One tenant per case, so a list or an audit count never carries another case's rows.
async function world(): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "order group",
    slug: testSlug("whk"),
    name: "order academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "owner" }),
    coach: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)], name: "coach" }),
    branchOwner: authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", `${t.rootPath}.north`)],
      name: "branch owner",
    }),
    nobody: authAs({ tenantID: t.tenantId, grants: [], name: "nobody" }),
  };
}

describe("order of the webhook endpoints' steps", () => {
  const audits = vi.spyOn(auditRecorded, "publish");
  // The live delivery worker would POST to the example host; the queue topic is stubbed and counted.
  const queued = vi.spyOn(deliveryRequested, "publish").mockResolvedValue("msg");

  beforeAll(() => {
    audits.mockClear();
    queued.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
    queued.mockRestore();
  });

  /** The webhooks audit lines this tenant published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.action.startsWith("webhook_endpoint.") &&
          (!action || m.action === action),
      );

  /** The queue publishes of this tenant, oldest first. */
  const publishes = (tenantId: string) =>
    queued.mock.calls.map(([m]) => m).filter((m) => m.tenantId === tenantId);

  const create = (w: World, url = URL_OK, key = idem()) =>
    webhooks.createEndpoint({ idempotencyKey: key, url, events: EVENTS }, { authData: w.owner });

  /** An enabled endpoint of the tenant; the id. */
  const endpointOf = async (w: World, url = URL_OK) => (await create(w, url)).endpoint.id;

  const disable = (w: World, id: string, key = idem()) =>
    webhooks.updateEndpoint({ id, idempotencyKey: key, enabled: false }, { authData: w.owner });

  /** The delivery rows of the tenant, read the way `isolation.test.ts` seeds them. */
  const rows = async (w: World) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.find(WebhookDeliveryRow, {}));

  it("O1 permission is checked before the input and before the key", async () => {
    const w = await world();
    const id = await endpointOf(w);

    // A coach with a bad input and no key is told about the permission, on every write.
    for (const r of await failures([
      webhooks.updateEndpoint(
        { id, idempotencyKey: noKey, url: "http://insecure.example.com/x" },
        { authData: w.coach },
      ),
      webhooks.sendTest({ id: "bad", idempotencyKey: noKey }, { authData: w.coach }),
      webhooks.replayDelivery({ id: "bad", idempotencyKey: noKey }, { authData: w.coach }),
    ]))
      expect(r).toEqual(denied("settings.tenant.edit"));

    // The two reads are judged the same way: the view permission first, then the input.
    expect(await failure(webhooks.listEndpoints({ authData: w.coach }))).toEqual(
      denied("settings.tenant.view"),
    );
    expect(
      await failure(webhooks.listDeliveries({ status: "zzz" }, { authData: w.coach })),
    ).toEqual(denied("settings.tenant.view"));

    // The owner with no key is told about the key (the update's url is fine, the ids are judged later).
    for (const r of await failures([
      webhooks.updateEndpoint({ id, idempotencyKey: noKey, enabled: false }, { authData: w.owner }),
      webhooks.sendTest({ id, idempotencyKey: noKey }, { authData: w.owner }),
    ]))
      expect(r).toEqual(missingKey);

    // Nothing above ran: no audit line for the update, nothing queued, no delivery made.
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(0);
    expect(publishes(w.tenantId)).toHaveLength(0);
    expect((await rows(w)).length).toBe(0);
  });

  it("O2 the permission is checked at the academy root, not anywhere", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const delivery = (
      await webhooks.sendTest({ id, idempotencyKey: idem() }, { authData: w.owner })
    ).deliveryId!;
    const before = { audit: lines(w.tenantId).length, queue: publishes(w.tenantId).length };

    for (const who of [w.branchOwner, w.nobody] as const) {
      const view = who === w.nobody ? noRoot : denied("settings.tenant.view");
      const edit = who === w.nobody ? noRoot : denied("settings.tenant.edit");
      // The owner role granted on a branch holds the permission "somewhere", not at the root:
      // refused on all eight exposed endpoints (a `scope: null` check would admit it). A caller
      // with no grants has no root at all: the refusal names no permission.
      expect(await failure(webhooks.catalog({ authData: who }))).toEqual(view);
      expect(await failure(webhooks.listEndpoints({ authData: who }))).toEqual(view);
      expect(await failure(webhooks.listDeliveries({}, { authData: who }))).toEqual(view);
      for (const r of await failures([
        webhooks.createEndpoint(
          { idempotencyKey: idem(), url: URL_OK, events: EVENTS },
          { authData: who },
        ),
        webhooks.updateEndpoint({ id, idempotencyKey: idem(), enabled: false }, { authData: who }),
        webhooks.rotateSecret({ id, idempotencyKey: idem() }, { authData: who }),
        webhooks.sendTest({ id, idempotencyKey: idem() }, { authData: who }),
        webhooks.replayDelivery({ id: delivery, idempotencyKey: idem() }, { authData: who }),
      ]))
        expect(r).toEqual(edit);
    }

    // The root-scope owner passes, and the refused calls changed nothing.
    expect(await failure(webhooks.catalog({ authData: w.owner }))).toBe("ok");
    expect(await failure(webhooks.listEndpoints({ authData: w.owner }))).toBe("ok");
    expect(lines(w.tenantId)).toHaveLength(before.audit);
    expect(publishes(w.tenantId)).toHaveLength(before.queue);
    const list = await webhooks.listEndpoints({ authData: w.owner });
    expect(list.items.map((i) => [i.id, i.enabled])).toEqual([[id, true]]);
  });

  it("O3 updateEndpoint: the url and the events are judged before the key", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const insecure = "http://insecure.example.com/x";
    const urlProblem = endpointUrlProblem(insecure)!;
    const eventsProblem = normalizeEvents(["nope.nothing"]) as string;
    expect(typeof urlProblem).toBe("string");
    expect(typeof eventsProblem).toBe("string");

    // No key: the url error, not the key error.
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id, idempotencyKey: noKey, url: insecure },
          { authData: w.owner },
        ),
      ),
    ).toEqual({ code: "invalid_argument", message: urlProblem, stable: "webhook_url_invalid" });
    // No key: the events error.
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id, idempotencyKey: noKey, events: ["nope.nothing"] },
          { authData: w.owner },
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: eventsProblem,
      stable: "webhook_events_invalid",
    });
    // Both bad: the url error wins.
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id, idempotencyKey: noKey, url: insecure, events: ["nope.nothing"] },
          { authData: w.owner },
        ),
      ),
    ).toEqual({ code: "invalid_argument", message: urlProblem, stable: "webhook_url_invalid" });

    // The description is judged inside the replay: no key, the key error; with a key, its own error.
    const long = "d".repeat(201);
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id, idempotencyKey: noKey, description: long },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missingKey);
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id, idempotencyKey: idem(), description: long },
          { authData: w.owner },
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "description is at most 200 characters",
      stable: "webhook_description_too_long",
    });
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(0);
  });

  it("O4 the key checks, and the endpoint id is judged inside the replay", async () => {
    const w = await world();
    const id = await endpointOf(w);

    // No key, or a key of the wrong shape.
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id, idempotencyKey: "short", enabled: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(invalidKey);
    expect(
      await failure(webhooks.sendTest({ id, idempotencyKey: "short" }, { authData: w.owner })),
    ).toEqual(invalidKey);
    expect(
      await failure(
        webhooks.replayDelivery(
          { id: newPublicId("webhookDelivery"), idempotencyKey: "short" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(invalidKey);

    // A malformed endpoint id WITHOUT a key: the key error (the id is judged after it) ...
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id: "bad", idempotencyKey: noKey, enabled: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missingKey);
    expect(
      await failure(webhooks.sendTest({ id: "bad", idempotencyKey: noKey }, { authData: w.owner })),
    ).toEqual(missingKey);
    // ... and with a key, the id error.
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id: "bad", idempotencyKey: idem(), enabled: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(badEndpointId);
    expect(
      await failure(
        webhooks.sendTest({ id: "bad", idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(badEndpointId);
    // A well-formed unknown id: not_found.
    const unknown = newPublicId("webhookEndpoint");
    expect(
      await failure(
        webhooks.sendTest({ id: unknown, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(endpointMissing);

    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(0);
    expect(publishes(w.tenantId)).toHaveLength(0);
  });

  it("O5 replayDelivery: the delivery id is judged before the key", async () => {
    const w = await world();
    const unknown = newPublicId("webhookDelivery");

    // A malformed id and no key: the id error (it comes before the key).
    expect(
      await failure(
        webhooks.replayDelivery({ id: "bad", idempotencyKey: noKey }, { authData: w.owner }),
      ),
    ).toEqual(badDeliveryId);
    // A well-formed id and no key: now the key error.
    expect(
      await failure(
        webhooks.replayDelivery({ id: unknown, idempotencyKey: noKey }, { authData: w.owner }),
      ),
    ).toEqual(missingKey);
    // With a key: the delivery is not found.
    expect(
      await failure(
        webhooks.replayDelivery({ id: unknown, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(deliveryMissing);
    expect(publishes(w.tenantId)).toHaveLength(0);
    expect((await rows(w)).length).toBe(0);
  });

  it("O6 listDeliveries: checks in order, the limit clamps, pages run newest first", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const other = await endpointOf(w, "https://hooks.example.com/other");

    // Three bad inputs at once: the endpoint id, then the status, then the cursor.
    const bad = { endpointId: "bad", status: "zzz", cursor: "not-a-cursor" };
    expect(await failure(webhooks.listDeliveries(bad, { authData: w.owner }))).toEqual(
      badEndpointId,
    );
    expect(
      await failure(webhooks.listDeliveries({ ...bad, endpointId: id }, { authData: w.owner })),
    ).toEqual({
      code: "invalid_argument",
      message: "unknown status",
      stable: "webhook_status_unknown",
    });
    expect(
      await failure(
        webhooks.listDeliveries(
          { ...bad, endpointId: id, status: "pending" },
          { authData: w.owner },
        ),
      ),
    ).toEqual({ code: "invalid_argument", message: "invalid cursor", stable: "invalid_cursor" });

    // Three deliveries on one endpoint, one on the other.
    for (let i = 0; i < 3; i++)
      await webhooks.sendTest({ id, idempotencyKey: idem() }, { authData: w.owner });
    await webhooks.sendTest({ id: other, idempotencyKey: idem() }, { authData: w.owner });

    // Limits that are not positive or too big are clamped, not refused.
    for (const limit of [0, -1, 9999])
      expect(await failure(webhooks.listDeliveries({ limit }, { authData: w.owner }))).toBe("ok");
    expect(
      (await webhooks.listDeliveries({ limit: 9999 }, { authData: w.owner })).items,
    ).toHaveLength(4);

    // Pages: newest first, the cursor continues, the last page has no next cursor.
    const first = await webhooks.listDeliveries(
      { endpointId: id, limit: 2 },
      { authData: w.owner },
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await webhooks.listDeliveries(
      { endpointId: id, limit: 2, cursor: first.nextCursor! },
      { authData: w.owner },
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items];
    expect(all.every((d) => d.endpointId === id)).toBe(true);
    expect(new Set(all.map((d) => d.id)).size).toBe(3);
    const times = all.map((d) => d.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it("O7 updateEndpoint: a replay returns the first answer and runs nothing", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const other = await endpointOf(w, "https://hooks.example.com/second");

    const key = idem();
    const first = await disable(w, id, key);
    expect(first).toMatchObject({ id, enabled: false });
    // Re-enable with another key, then replay the first key: the stored answer comes back and the
    // endpoint stays enabled (nothing ran).
    const back = await webhooks.updateEndpoint(
      { id, idempotencyKey: idem(), enabled: true },
      { authData: w.owner },
    );
    expect(back.enabled).toBe(true);
    expect(await disable(w, id, key)).toEqual(first);
    expect(
      (await webhooks.listEndpoints({ authData: w.owner })).items.find((e) => e.id === id)?.enabled,
    ).toBe(true);
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(2);

    // Another actor with the same key is not served the owner's answer: the write runs for them.
    const other2 = authAs({
      tenantID: w.tenantId,
      grants: [grant("owner", w.rootPath)],
      name: "other owner",
    });
    const mine = await webhooks.updateEndpoint(
      { id, idempotencyKey: key, enabled: false },
      { authData: other2 },
    );
    expect(mine.enabled).toBe(false);
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(3);

    // The operation names the endpoint: the same key on another endpoint runs.
    const elsewhere = await disable(w, other, key);
    expect(elsewhere).toMatchObject({ id: other, enabled: false });
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(4);
  });

  it("O8 updateEndpoint audits once per change, with the diff, and never a no-op", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const created = lines(w.tenantId, "webhook_endpoint.created");
    expect(created).toHaveLength(1);

    const key = idem();
    const changed = await webhooks.updateEndpoint(
      { id, idempotencyKey: key, url: "https://hooks.example.com/moved", enabled: false },
      { authData: w.owner },
    );
    expect(changed).toMatchObject({ id, url: "https://hooks.example.com/moved", enabled: false });
    const updated = lines(w.tenantId, "webhook_endpoint.updated");
    expect(updated).toHaveLength(1);
    expect(updated[0]).toMatchObject({
      scopePath: w.rootPath.split(".")[0],
      target: { type: "webhook_endpoint", id },
      idempotencyKey: key,
    });
    expect(updated[0]!.changes).toEqual([
      { field: "url", before: URL_OK, after: "https://hooks.example.com/moved", class: "internal" },
      { field: "status", before: "enabled", after: "disabled", class: "public" },
    ]);

    // A description-only change updates the row and records no line.
    const described = await webhooks.updateEndpoint(
      { id, idempotencyKey: idem(), description: "  for the order test  " },
      { authData: w.owner },
    );
    expect(described.description).toBe("for the order test");
    // `enabled` equal to the current status is no change either.
    await webhooks.updateEndpoint(
      { id, idempotencyKey: idem(), enabled: false },
      { authData: w.owner },
    );
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(1);

    // An events selection is always recorded, even when it equals the current one.
    await webhooks.updateEndpoint(
      { id, idempotencyKey: idem(), events: EVENTS },
      { authData: w.owner },
    );
    const again = lines(w.tenantId, "webhook_endpoint.updated");
    expect(again).toHaveLength(2);
    expect(again[1]!.changes).toEqual([
      { field: "events", before: EVENTS, after: EVENTS, class: "public" },
    ]);

    // A failed call (unknown endpoint) audits nothing and stores nothing: the same key runs again.
    const failKey = idem();
    const unknown = newPublicId("webhookEndpoint");
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id: unknown, idempotencyKey: failKey, enabled: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(endpointMissing);
    expect(
      await failure(
        webhooks.updateEndpoint(
          { id: unknown, idempotencyKey: failKey, enabled: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(endpointMissing);
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(2);
  });

  it("O9 sendTest: the refusal comes before any delivery, one delivery per key, no audit", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const disabled = await endpointOf(w, "https://hooks.example.com/disabled");
    await disable(w, disabled);
    const audited = lines(w.tenantId).length;

    // A disabled endpoint: refused, no delivery row, nothing queued.
    expect(
      await failure(
        webhooks.sendTest({ id: disabled, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(endpointDisabled);
    expect(await rows(w)).toHaveLength(0);
    expect(publishes(w.tenantId)).toHaveLength(0);

    // An enabled one: one pending `webhook.test` delivery, queued once, with the key in its event key.
    const key = idem();
    const sent = await webhooks.sendTest({ id, idempotencyKey: key }, { authData: w.owner });
    expect(sent.deliveryId).toMatch(/^whd_/);
    const made = await rows(w);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      id: sent.deliveryId,
      eventType: "webhook.test",
      eventKey: `webhook.test:${key}`,
      status: "pending",
      attempts: 0,
    });
    expect(publishes(w.tenantId)).toEqual([
      { version: 1, tenantId: w.tenantId, deliveryId: sent.deliveryId },
    ]);

    // The same key again: the same answer, no second row, no second publish.
    expect(await webhooks.sendTest({ id, idempotencyKey: key }, { authData: w.owner })).toEqual(
      sent,
    );
    expect(await rows(w)).toHaveLength(1);
    expect(publishes(w.tenantId)).toHaveLength(1);

    // A new key: a second delivery and a second publish.
    const next = await webhooks.sendTest({ id, idempotencyKey: idem() }, { authData: w.owner });
    expect(next.deliveryId).not.toBe(sent.deliveryId);
    expect(await rows(w)).toHaveLength(2);
    expect(publishes(w.tenantId)).toHaveLength(2);

    // sendTest never audits, on any path.
    expect(lines(w.tenantId)).toHaveLength(audited);
  });

  it("O10 replayDelivery: the copy is made, committed, then queued; a replay runs nothing", async () => {
    const w = await world();
    const id = await endpointOf(w);
    const original = (
      await webhooks.sendTest({ id, idempotencyKey: idem() }, { authData: w.owner })
    ).deliveryId!;
    const originalRow = (await rows(w)).find((r) => r.id === original)!;
    const audited = lines(w.tenantId).length;
    const queuedBefore = publishes(w.tenantId).length;

    // The publish runs AFTER the commit: reading the copy's row from inside the publish finds it.
    const seen: number[] = [];
    queued.mockImplementation(async (m) => {
      const n = await withTenant(await getOrm(), { tenantID: m.tenantId }, (em) =>
        em.count(WebhookDeliveryRow, { id: m.deliveryId as never }),
      );
      seen.push(n);
      return "msg";
    });
    try {
      const key = idem();
      const copy = await webhooks.replayDelivery(
        { id: original, idempotencyKey: key },
        { authData: w.owner },
      );
      expect(copy).toMatchObject({
        endpointId: id,
        messageId: originalRow.messageId,
        eventType: "webhook.test",
        payload: originalRow.payload,
        replayOf: original,
        status: "pending",
        attempts: 0,
      });
      expect(copy.id).not.toBe(original);
      expect((await rows(w)).find((r) => r.id === copy.id)?.eventKey).toBe(
        `${originalRow.eventKey}:replay:${copy.id}`,
      );
      expect(publishes(w.tenantId).slice(queuedBefore)).toEqual([
        { version: 1, tenantId: w.tenantId, deliveryId: copy.id },
      ]);
      expect(seen).toEqual([1]);

      // The same key again: the same copy, no second row, no second publish.
      expect(
        await webhooks.replayDelivery({ id: original, idempotencyKey: key }, { authData: w.owner }),
      ).toEqual(copy);
      expect(await rows(w)).toHaveLength(2);
      expect(publishes(w.tenantId)).toHaveLength(queuedBefore + 1);
    } finally {
      queued.mockResolvedValue("msg");
    }

    // A disabled endpoint: refused, no row, no publish.
    await disable(w, id);
    const count = (await rows(w)).length;
    const published = publishes(w.tenantId).length;
    expect(
      await failure(
        webhooks.replayDelivery({ id: original, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(endpointDisabled);
    expect(await rows(w)).toHaveLength(count);
    expect(publishes(w.tenantId)).toHaveLength(published);

    // replayDelivery never audits (the one line is the update that disabled the endpoint).
    expect(lines(w.tenantId)).toHaveLength(audited + 1);
    expect(lines(w.tenantId, "webhook_endpoint.updated")).toHaveLength(1);
  });

  it("O11 listEndpoints: newest first (by creation time), no secret in any item, only this academy", async () => {
    const w = await world();
    const stranger = await world();
    const a = await endpointOf(w, "https://hooks.example.com/a");
    const b = await endpointOf(w, "https://hooks.example.com/b");
    await endpointOf(stranger, "https://hooks.example.com/stranger");

    const list = await webhooks.listEndpoints({ authData: w.owner });
    expect(list.items.map((i) => i.id).sort()).toEqual([a, b].sort());
    const made = list.items.map((i) => i.createdAt);
    expect([...made].sort().reverse()).toEqual(made);
    for (const item of list.items) {
      expect(Object.keys(item).sort()).toEqual(
        ["createdAt", "description", "enabled", "events", "id", "updatedAt", "url"].sort(),
      );
      expect(JSON.stringify(item)).not.toContain("whsec_");
    }
  });

  it("O12 createEndpoint and rotateSecret (hand-written): the secret is answered once and never audited", async () => {
    const w = await world();

    // Input order: permission, then the url, the events, the description, THEN the key.
    const insecure = "http://insecure.example.com/x";
    expect(
      await failure(
        webhooks.createEndpoint(
          { idempotencyKey: noKey, url: insecure, events: EVENTS },
          { authData: w.coach },
        ),
      ),
    ).toEqual(denied("settings.tenant.edit"));
    expect(
      await failure(
        webhooks.createEndpoint(
          { idempotencyKey: noKey, url: insecure, events: EVENTS },
          { authData: w.owner },
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: endpointUrlProblem(insecure)!,
      stable: "webhook_url_invalid",
    });
    expect(
      await failure(
        webhooks.createEndpoint(
          { idempotencyKey: noKey, url: URL_OK, events: [] },
          { authData: w.owner },
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: normalizeEvents([]) as string,
      stable: "webhook_events_invalid",
    });
    expect(
      await failure(
        webhooks.createEndpoint(
          { idempotencyKey: noKey, url: URL_OK, events: EVENTS, description: "d".repeat(201) },
          { authData: w.owner },
        ),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "description is at most 200 characters",
      stable: "webhook_description_too_long",
    });
    expect(
      await failure(
        webhooks.createEndpoint(
          { idempotencyKey: noKey, url: URL_OK, events: EVENTS },
          { authData: w.owner },
        ),
      ),
    ).toEqual(missingKey);
    expect(lines(w.tenantId)).toHaveLength(0);

    // The secret is answered once; a retry with the same key gets the same endpoint and no secret.
    const key = idem();
    const first = await create(w, URL_OK, key);
    expect(first.secret).toMatch(/^whsec_/);
    const retry = await create(w, URL_OK, key);
    expect(retry.endpoint).toEqual(first.endpoint);
    expect(retry.secret).toBeNull();
    const made = lines(w.tenantId, "webhook_endpoint.created");
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      scopePath: w.rootPath.split(".")[0],
      target: { type: "webhook_endpoint", id: first.endpoint.id },
      idempotencyKey: key,
    });
    expect(made[0]!.changes).toEqual([
      { field: "url", after: URL_OK, class: "internal" },
      { field: "events", after: EVENTS, class: "public" },
    ]);

    // rotateSecret: the id check is inside the replay (no key: the key error), a new secret is
    // answered once, the audit line carries no change and no secret.
    expect(
      await failure(
        webhooks.rotateSecret({ id: "bad", idempotencyKey: noKey }, { authData: w.owner }),
      ),
    ).toEqual(missingKey);
    expect(
      await failure(
        webhooks.rotateSecret({ id: "bad", idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toEqual(badEndpointId);
    const rotateKey = idem();
    const id = first.endpoint.id;
    const rotated = await webhooks.rotateSecret(
      { id, idempotencyKey: rotateKey },
      { authData: w.owner },
    );
    expect(rotated.secret).toMatch(/^whsec_/);
    expect(rotated.secret).not.toBe(first.secret);
    const again = await webhooks.rotateSecret(
      { id, idempotencyKey: rotateKey },
      { authData: w.owner },
    );
    expect(again.endpoint).toEqual(rotated.endpoint);
    expect(again.secret).toBeNull();
    const turned = lines(w.tenantId, "webhook_endpoint.secret_rotated");
    expect(turned).toHaveLength(1);
    expect(turned[0]).toMatchObject({ target: { type: "webhook_endpoint", id }, changes: [] });

    // No audit line holds a secret, sealed or not.
    const text = JSON.stringify(lines(w.tenantId));
    expect(text).not.toContain("whsec_");
    expect(text).not.toContain(first.secret!);
    expect(text).not.toContain(rotated.secret!);
  });

  it("O13 catalog: the six event types, for the viewer, not for a coach", async () => {
    const w = await world();
    const { events } = await webhooks.catalog({ authData: w.owner });
    expect(events.map((e) => e.type).sort()).toEqual(
      [
        "athlete.registered",
        "attendance.submitted",
        "invoice.issued",
        "invoice.paid",
        "invoice.voided",
        "webhook.test",
      ].sort(),
    );
    expect(events.every((e) => e.version === 1)).toBe(true);
    expect(await failure(webhooks.catalog({ authData: w.coach }))).toEqual(
      denied("settings.tenant.view"),
    );
  });
});
