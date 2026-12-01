import {
  shouldDeliver,
  toNotification,
  type DeliveryPlan,
  type NotificationIntent,
  type Preference,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { identity, people, settings } from "~encore/clients";

import { announce, memberChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { recordChanged } from "../../../../../live/src/infra/topics";
import {
  batchScope,
  chunkReadTargets,
  mapLimit,
  readTogether,
  withBatchScope,
  type ChunkRow,
} from "../functions/batch-reads.function";
import {
  academySwitches,
  aiHintFor,
  channelAvailability,
  deliverIntent,
  deliveryPriority,
  dispatchDue,
  dispatchPaceEntries,
  familyWords,
  loadDefaults,
  mergePreference,
  prefetchMultiAcademy,
  recipientDigits,
  recordNoDevicePushes,
  rememberTenant,
  sandboxNonStaffRecipient,
  timed,
  URGENT_MAX_PRIORITY,
  type DeliverResult,
} from "./core.service";
import { requestDispatch, type DispatchLane } from "./dispatch-request.service";
import { anyProviderPaused, concurrencyFrom } from "./rate-limits.service";
import { DeliveryRow } from "../../../database/entities/entities";
import { hasFamilyCopy } from "../functions/family-copy.function";
import { getOrm } from "../../../database/orm";

/*
 * `emitIntents` delivers a whole request (safety sends its emergency alerts in chunks of 500) in
 * a few reads and writes per chunk instead of about eight steps per recipient:
 *
 *   - what is the same for every intent is read once (the academy's sandbox state, branding,
 *     settings: `batch-reads.ts`);
 *   - what belongs to a recipient is read once for the whole set (preferences, devices, marketing
 *     consent, identity's contacts, people's languages), by the same rules `deliverIntent` reads;
 *   - the inbox rows go in with one multi-row INSERT ... ON CONFLICT (tenant, recipient,
 *     dedupe key) DO NOTHING, the delivery rows with the ORM's batched insert, in one tenant
 *     transaction per chunk of `ROWS_PER_TRANSACTION` intents;
 *   - then, per chunk, the same realtime refresh and `dispatchDue` per notification as before;
 *     a bulk sender (announcements, marketing: `lanes`) instead wakes the dispatch lanes
 *     (dispatcher.ts, ACA-2242), so its call answers once the rows are committed;
 *   - once a chunk is written, what follows does not queue (ACA-2249): its realtime publishes,
 *     its batch reads (addresses and languages, then digits; the emergency pushes' labels) and
 *     its claim start together, and only the sends wait for the reads.
 *
 * Every recipient gets exactly the rows `deliverIntent` writes (the characterisation test
 * `fanout-rows.test.ts` pins them). A message intent keeps the per-recipient path: its hourly
 * email limit takes an advisory lock per thread and reads the delivery rows the previous message
 * just wrote, which a set insert cannot express.
 */

/** Intents per tenant transaction (100 rows x 15 parameters stays far under Postgres' 65,535 parameters). */
export const ROWS_PER_TRANSACTION = 100;
/**
 * Notifications dispatched per group: one claim (`dispatchDue`'s short committed transaction that
 * marks the group's due deliveries `sending`), then each row's own outcome transaction, as every
 * dispatch does (ACA-2120). A failed outcome leaves its row `sending` for the reaper, never
 * `queued`, so the group size is a speed choice only: it sets how many claims a request takes.
 * Ten, not three: with three, 500 alerts took about 167 dispatch rounds and missed the 15 s target
 * (17.4 s, docs/plans/emergency-fanout-option-b-2026-11-17.md, run 2). Fifty since a group sends
 * up to the operator's concurrency at once (ACA-2249): a claim of ten pushes would leave most send
 * slots idle.
 */
const DISPATCH_GROUP = 50;

/** An emergency push (safeguarding, push): the fan-out sends these before any other row (ACA-2249). */
const EMERGENCY_PUSH = deliveryPriority("safeguarding", "push");

/**
 * Dispatch these notifications `DISPATCH_GROUP` at a time: one claim per group (only rows of
 * `maxPriority` or more urgent, when given), then up to `concurrency` sends at once. `ready`: reads
 * the sends need, still running; each claim is made meanwhile and its sends wait for them.
 */
async function dispatchGroups(
  tenantId: string,
  ids: readonly string[],
  now: Date,
  concurrency: number,
  maxPriority?: number,
  ready?: Promise<void>,
): Promise<void> {
  for (let g = 0; g < ids.length; g += DISPATCH_GROUP)
    await dispatchDue(tenantId, {
      notificationIds: ids.slice(g, g + DISPATCH_GROUP),
      now,
      concurrency,
      ...(maxPriority === undefined ? {} : { maxPriority }),
      ...(ready ? { ready } : {}),
    });
}
interface Created extends ChunkRow {
  notificationId: string;
  /** A delivery other than the inbox is due now (not a digest, not deferred). */
  due: boolean;
  /** One of those is urgent (safeguarding, `URGENT_MAX_PRIORITY`): the urgent lane sends it. */
  urgent: boolean;
}
/** Cross-service reads that have no batch API run this many at once, never more. */
const READS_AT_ONCE = 8;

const uuidOf = (userId: string) => fromPublicId("user", userId);
const uuidArray = (ids: string[]) => `{${ids.join(",")}}`;

/**
 * Identity's contacts and people's guardian languages for these recipients, in one call per 500
 * each (the endpoints' own cap), filled into the batch scope. A failed call leaves its map
 * unfilled for those recipients: they are then read one by one, as before.
 */
export async function prefetchPeople(tenantId: string, userIds: readonly string[]): Promise<void> {
  const scope = batchScope(tenantId);
  if (!scope) return;
  const want = [...new Set(userIds)].filter(
    (u) => !scope.contacts?.has(u) || !scope.languages?.has(u),
  );
  const as = { authData: authAs({ tenantID: tenantId, name: "Notifications" }) };
  for (let i = 0; i < want.length; i += 500) {
    const ids = want.slice(i, i + 500);
    await Promise.all([
      identity
        .contacts({ userIds: ids }, as)
        .then((r) => {
          const byUser = new Map(r.contacts.map((c) => [c.userId, c]));
          scope.contacts ??= new Map();
          for (const u of ids) scope.contacts.set(u, byUser.get(u) ?? null);
        })
        .catch(() => undefined),
      people
        .contactLanguages({ userIds: ids }, as)
        .then((r) => {
          const byUser = new Map(r.languages.map((l) => [l.userId, l.language]));
          scope.languages ??= new Map();
          for (const u of ids) scope.languages.set(u, byUser.get(u) ?? null);
        })
        // A failed call leaves the map unfilled, like the contacts above: each recipient's language is
        // then read on its own, so one blip does not store the wrong family wording for the whole chunk.
        .catch(() => undefined),
    ]);
  }
}

/**
 * `appearance.digits` of each recipient, read now: settings' bulk read first (ACA-2242,
 * `memberDigitsInternal`, the same answer as each member's own read, 500 a call), filled into the
 * batch scope; a recipient it did not answer for (or a failed call) is read on its own, a few at a
 * time, as before.
 */
async function warmDigits(tenantId: string, userIds: readonly string[]): Promise<void> {
  const users = [...new Set(userIds)];
  const scope = batchScope(tenantId);
  const want = scope ? users.filter((u) => !scope.digits.has(u)) : [];
  const as = { authData: authAs({ tenantID: tenantId, name: "Notifications" }) };
  for (let i = 0; i < want.length; i += 500) {
    const ids = want.slice(i, i + 500);
    const r = await settings.memberDigitsInternal({ userIds: ids }, as).catch(() => null);
    if (!r) continue;
    for (const m of r.members)
      if (ids.includes(m.userId) && !scope!.digits.has(m.userId))
        scope!.digits.set(m.userId, Promise.resolve(m.digits));
  }
  await mapLimit(users, READS_AT_ONCE, (u) => recipientDigits(tenantId, u));
}

interface Planned {
  index: number;
  intent: NotificationIntent;
  plan: DeliveryPlan;
  words: { title: string; body: string } | null;
  hint: { kind: string; capability: string; recordRef: string | null } | null;
  notificationId: string;
}

/** The inbox rows' multi-row INSERT; what `deliverIntent` inserts for one, repeated. */
const PARAMS_PER_ROW = 15; // 16 columns, the tenant comes from the session variable
function insertNotifications(em: EntityManager, rows: Planned[], now: Date) {
  const values = rows
    .map(
      () =>
        "(?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?::jsonb)",
    )
    .join(",\n       ");
  const params: unknown[] = [];
  for (const r of rows) {
    const n = toNotification(r.words ? { ...r.intent, ...r.words } : r.intent, r.notificationId);
    const inApp = r.plan.decisions.find((d) => d.channel === "in_app");
    params.push(
      fromPublicId("notification", n.id),
      fromPublicId("user", n.recipientUserId),
      n.category,
      n.kind,
      n.title,
      n.body,
      n.athleteId && n.athleteId.startsWith("ath_") ? fromPublicId("athlete", n.athleteId) : null,
      JSON.stringify(n.data ?? {}),
      n.deepLink ? JSON.stringify(n.deepLink) : null,
      JSON.stringify(n.actions),
      n.mandatory,
      inApp?.action === "send",
      r.intent.dedupeKey,
      now.toISOString(),
      r.hint ? JSON.stringify(r.hint) : null,
    );
  }
  if (params.length !== rows.length * PARAMS_PER_ROW)
    throw new Error("fan-out: column count mismatch");
  return em.execute<{ id: string }[]>(
    `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, athlete_id, data, deep_link,
                                actions, mandatory, in_inbox, dedupe_key, created_at, ai)
       VALUES ${values}
       ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) DO NOTHING RETURNING id::text AS id`,
    params,
  );
}

/**
 * One chunk, in one tenant transaction: the reads per recipient set, the decisions (pure
 * `shouldDeliver`), the inbox rows and the delivery rows. Returns the result per row and the
 * notifications this chunk really created.
 */
async function recordChunk(
  tenantId: string,
  rows: {
    index: number;
    intent: NotificationIntent;
    sandboxNonStaff: boolean;
    words: Planned["words"];
    hint: Planned["hint"];
    switches: Awaited<ReturnType<typeof academySwitches>>;
  }[],
  now: Date,
  results: DeliverResult[],
  /** Filled with the existing notification ids of this chunk's duplicates (see below). */
  retried: string[] = [],
): Promise<Created[]> {
  const orm = await getOrm();
  const created: Created[] = [];
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await rememberTenant(em, tenantId);
    const users = [...new Set(rows.map((r) => r.intent.recipientUserId))];
    const defaults = await loadDefaults(em);
    // Preferences: the member's own row over the academy's defaults, one query for the set.
    const own = new Map<string, Partial<Preference>>();
    for (const r of await em.execute<{ user_id: string; preference: never }[]>(
      `SELECT user_id::text AS user_id, preference FROM preferences
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND user_id = ANY(?::uuid[])`,
      [uuidArray(users.map(uuidOf))],
    ))
      own.set(r.user_id, r.preference);
    // Devices: how many live push devices each recipient has.
    const devices = new Map<string, number>();
    for (const r of await em.execute<{ user_id: string; n: number }[]>(
      `SELECT user_id::text AS user_id, count(*)::int AS n FROM push_devices
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND user_id = ANY(?::uuid[]) AND revoked_at IS NULL GROUP BY user_id`,
      [uuidArray(users.map(uuidOf))],
    ))
      devices.set(r.user_id, r.n);
    // Marketing consent (the second layer): only for recipients of a marketing intent.
    const marketers = [
      ...new Set(
        rows.filter((r) => r.intent.category === "marketing").map((r) => r.intent.recipientUserId),
      ),
    ];
    const consent = new Map<string, Partial<Record<string, boolean>>>();
    if (marketers.length)
      for (const r of await em.execute<{ user_id: string; channel: string; value: string }[]>(
        `SELECT user_id::text AS user_id, channel, value FROM marketing_consents
          WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            AND user_id = ANY(?::uuid[])`,
        [uuidArray(marketers.map(uuidOf))],
      )) {
        const m = consent.get(r.user_id) ?? {};
        m[r.channel] = r.value === "opt_in";
        consent.set(r.user_id, m);
      }
    const channelAvailable = await channelAvailability(em);

    const planned: Planned[] = rows.map((r) => {
      const uuid = uuidOf(r.intent.recipientUserId);
      const prefs = mergePreference(defaults, own.get(uuid), r.intent.recipientUserId);
      const plan = shouldDeliver(r.intent, prefs, now, {
        pushPermitted: (devices.get(uuid) ?? 0) > 0,
        // Messages never come here (they keep the per-recipient path): nothing to look up.
        messageEmailRecent: undefined,
        channelAvailable,
        marketingConsent: r.intent.category === "marketing" ? (consent.get(uuid) ?? {}) : undefined,
        sandboxNonStaff: r.sandboxNonStaff,
        urgentAccountIgnoresQuietHours: r.switches?.urgentAccountIgnoresQuietHours,
        academyText: r.switches?.familyInvites,
      });
      return {
        index: r.index,
        intent: r.intent,
        plan,
        words: r.words,
        hint: r.hint,
        notificationId: newPublicId("notification"),
      };
    });

    const inserted = new Set((await insertNotifications(em, planned, now)).map((x) => x.id));
    // A duplicate is usually the producer's retry after an earlier call failed part-way: its inbox
    // row exists, but some of its deliveries may never have been dispatched (follow-up 9). Their ids
    // are handed back so the caller dispatches what is still due; the `sending` claim keeps a row
    // that was already sent, or is being sent, from going out twice.
    const dupes = planned.filter(
      (p) => p.intent.dedupeKey && !inserted.has(fromPublicId("notification", p.notificationId)),
    );
    if (dupes.length)
      for (const r of await em.execute<{ id: string }[]>(
        `SELECT n.id::text AS id
           FROM notifications n
           JOIN jsonb_to_recordset(?::jsonb) AS x(u uuid, k text)
             ON n.recipient_user_id = x.u AND n.dedupe_key = x.k
          WHERE n.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
        [
          JSON.stringify(
            dupes.map((p) => ({ u: uuidOf(p.intent.recipientUserId), k: p.intent.dedupeKey })),
          ),
        ],
      ))
        retried.push(toPublicId("notification", r.id));
    for (const p of planned) {
      const decisions = p.plan.decisions.map((d) => ({
        channel: d.channel,
        action: d.action,
        reason: d.reason,
      }));
      if (!inserted.has(fromPublicId("notification", p.notificationId))) {
        results[p.index] = { notificationId: null, duplicate: true, decisions };
        continue;
      }
      results[p.index] = { notificationId: p.notificationId, duplicate: false, decisions };
      // As `deliverIntent`: whether any row written here is for sending now (not the inbox, not a
      // digest, not deferred); only then is there anything for `dispatchDue` to claim.
      let due = false;
      let urgent = false;
      let emergencyPush = false;
      for (const d of p.plan.decisions) {
        if (d.action === "skip") continue;
        const inbox = d.channel === "in_app";
        const mode =
          d.action === "digest" ? "digest" : d.action === "defer" ? "deferred" : "instant";
        const sendAt = d.sendAt ? new Date(d.sendAt) : now;
        const priority = deliveryPriority(p.intent.category, d.channel);
        if (!inbox && mode !== "digest" && sendAt.getTime() <= now.getTime()) {
          due = true;
          if (priority <= URGENT_MAX_PRIORITY) urgent = true;
          // What the chunk's inline claim (`EMERGENCY_PUSH`) takes: its label is read beforehand.
          if (d.channel === "push" && priority <= EMERGENCY_PUSH) emergencyPush = true;
        }
        em.create(DeliveryRow, {
          id: newPublicId("delivery"),
          tenantId: tenantId as never,
          notificationId: p.notificationId as never,
          recipientUserId: p.intent.recipientUserId as never,
          channel: d.channel,
          mode,
          status: inbox ? "delivered" : "queued",
          attempts: inbox ? [{ at: now.toISOString(), status: "delivered" }] : [],
          providerRef: inbox ? p.notificationId : null,
          sendAt,
          nextRetryAt: null,
          lastError: null,
          createdAt: now,
          updatedAt: now,
          priority,
        });
      }
      created.push({
        notificationId: p.notificationId,
        recipientUserId: p.intent.recipientUserId,
        mails: p.plan.decisions.some((d) => d.channel === "email" && d.action === "send"),
        emergencyPush,
        due,
        urgent,
      });
    }
    // ACA-2251: an emergency alert's push to a member with no working device is written as a
    // skipped push row, so the roll-call shows them "not delivered" (core.ts).
    await recordNoDevicePushes(
      em,
      planned
        .filter((p) => inserted.has(fromPublicId("notification", p.notificationId)))
        .map((p) => ({
          notificationId: p.notificationId,
          recipientUserId: p.intent.recipientUserId,
          category: p.intent.category,
          kind: p.intent.kind,
          data: p.intent.data,
          plan: p.plan,
        })),
      now,
    );
    await em.flush();
  });
  return created;
}

/**
 * Deliver intents of ONE academy (the caller's), in order of arrival per chunk. Same result per
 * intent as `deliverIntent` (the inbox row, the delivery rows, the dispatch), at a few reads and
 * writes per chunk. A malformed recipient or athlete id fails the call before anything is written.
 *
 * `lanes` (a bulk sender: announcements, marketing; ACA-2242): the rows are recorded the same way,
 * but nothing is sent inside the call; the dispatch lanes are woken instead (urgent first), and the
 * one-minute deliveries cron sends anything a lost wake-up left. Without it (`emitIntents`, the
 * emergency fan-out) the rows are dispatched here, in groups, several sends at once: each chunk's
 * emergency pushes as soon as the chunk is written, then every chunk's other rows once all the
 * pushes are out (ACA-2249), unless a provider is paused at that moment: then those rows go to
 * the lanes too. Rows a failed call never dispatched stay `queued` for the deliveries cron.
 *
 * `pushesOnlyInline` (safety's emergency hand-off, ACA-2249): each chunk's emergency pushes are
 * sent here as above, and every other row goes to the lanes (urgent first) instead of being sent
 * in the call. The hand-off sends 1,200 recipients as about 47 calls one after another; with the
 * emails sent inside each call (10 / s at the email provider) the last chunk's pushes went out
 * after about two minutes, with them left to the lanes the calls end once their pushes are out.
 */
export async function deliverIntents(
  tenantId: string,
  intents: readonly NotificationIntent[],
  now = new Date(),
  opts: { lanes?: boolean; pushesOnlyInline?: boolean } = {},
): Promise<DeliverResult[]> {
  // Every id that would throw inside a chunk's transaction is read here, so one malformed intent
  // refuses the call before any write instead of rolling back the other intents of its chunk.
  for (const i of intents) {
    fromPublicId("user", i.recipientUserId);
    if (i.athleteId?.startsWith("ath_")) fromPublicId("athlete", i.athleteId);
  }
  const results: DeliverResult[] = Array.from({ length: intents.length });
  const lanes = new Set<DispatchLane>();
  const out = await withBatchScope(tenantId, async () => {
    const batched: number[] = [];
    const perRecipient: number[] = [];
    // Dispatched after every chunk's emergency pushes (ACA-2249): notification ids, in order.
    const rest: string[] = [];
    let restUrgent = false;
    let concurrency: number | undefined;
    const sendsAtOnce = async () => (concurrency ??= concurrencyFrom(await dispatchPaceEntries()));
    intents.forEach((i, index) => (i.category === "messages" ? perRecipient : batched).push(index));

    for (let at = 0; at < batched.length; at += ROWS_PER_TRANSACTION) {
      const slice = batched.slice(at, at + ROWS_PER_TRANSACTION).map((index) => ({
        index,
        intent: intents[index]!,
      }));
      // Reads outside the transaction, as `deliverIntent` makes them: the same helpers, with the
      // academy's side read once (batch scope) and the per-recipient side a few at a time.
      const prepared = await timed("prepare", async () => {
        const users = [...new Set(slice.map((s) => s.intent.recipientUserId))];
        const nonStaff = new Map<string, boolean>();
        await mapLimit(users, READS_AT_ONCE, async (u) =>
          nonStaff.set(u, await sandboxNonStaffRecipient(tenantId, u)),
        );
        // Only a kind with built-in family wording needs the recipient's language and digits now.
        const familyUsers = slice
          .filter((s) => hasFamilyCopy(s.intent.category, s.intent.kind))
          .map((s) => s.intent.recipientUserId);
        if (familyUsers.length) {
          await prefetchPeople(tenantId, familyUsers);
          await warmDigits(tenantId, familyUsers);
        }
        return mapLimit(slice, READS_AT_ONCE, async (s) => ({
          index: s.index,
          intent: s.intent,
          sandboxNonStaff: nonStaff.get(s.intent.recipientUserId) ?? false,
          hint: await aiHintFor(tenantId, s.intent),
          words: await familyWords(tenantId, s.intent),
          switches: await academySwitches(tenantId, s.intent),
        }));
      });

      const retried: string[] = [];
      const created = await timed("inboxWrite", () =>
        recordChunk(tenantId, prepared, now, results, retried),
      );

      // Their open console and app refetch the inbox and the badge at once (best effort). Not on
      // the sends' path (ACA-2249): the publishes run alongside the reads and the sends, and the
      // chunk waits for them before it ends; a throw still fails the call, once they are done.
      const realtime = timed("realtime", () =>
        mapLimit(created, READS_AT_ONCE, (c) =>
          announce(
            recordChanged.publish(
              memberChange(tenantId, c.recipientUserId, "notification", c.notificationId, "create"),
            ),
          ),
        ),
      ).then(
        () => null,
        (error: unknown) => ({ error }),
      );
      // A bulk sender leaves the sends to the lanes: urgent rows to the urgent lane, the rest (and a
      // retry's earlier rows, whatever they are) to the bulk lane, which takes every due row. So
      // does any sender while a provider is paused (a 429 / throttle, up to 30 s; ACA-2242 read-6):
      // the request answers instead of waiting on it, and the urgent lane still sends at once.
      const toLanes = Boolean(opts.lanes) || anyProviderPaused();
      // The chunk's reads, all at once (ACA-2249), each still one call for the chunk: the mail that
      // goes now needs its recipients' addresses and languages, then the digits of those with an
      // address (an email without one ends "no address" before the digits are asked); the
      // emergency pushes sent here need their labels (V.18). They used to run one after another,
      // and after the claim; now the claim runs meanwhile and only the sends wait for them.
      const { mailed, pushed } = chunkReadTargets(created);
      const ready = timed("reads", () =>
        readTogether([
          async () => {
            if (!mailed.length) return;
            await prefetchPeople(tenantId, mailed);
            const scope = batchScope(tenantId);
            await warmDigits(
              tenantId,
              mailed.filter((u) => scope?.contacts?.get(u)),
            );
          },
          async () => {
            if (!toLanes && pushed.length) await prefetchMultiAcademy(tenantId, pushed);
          },
        ]),
      );
      /** The chunk's reads and publishes are done (neither rejects). */
      const settle = () => timed("tail", () => Promise.all([ready, realtime]));
      /** A publish that threw fails the call, as it did before the publishes ran alongside. */
      const publishFailure = async () => {
        const failed = await realtime;
        if (failed) throw failed.error;
      };
      if (toLanes) {
        await settle();
        await publishFailure();
        for (const c of created) if (c.due) lanes.add(c.urgent ? "urgent" : "bulk");
        if (retried.length) lanes.add("bulk");
        continue;
      }
      // Emergency pushes first (ACA-2249): this chunk's priority-0 rows go out now, several at once.
      // Everything else (its emails and texts, a retry's earlier rows) waits until every chunk's
      // pushes are out, so 1,200 emails paced at the email provider's rate never hold back a push.
      const urgent = created.filter((c) => c.due && c.urgent).map((c) => c.notificationId);
      try {
        if (urgent.length) {
          const sendsAtOnceNow = await sendsAtOnce();
          await timed("dispatch", () =>
            dispatchGroups(tenantId, urgent, now, sendsAtOnceNow, EMERGENCY_PUSH, ready),
          );
        }
      } finally {
        // A failed dispatch still lets the chunk's reads and publishes finish first.
        await settle();
      }
      await publishFailure();
      // The emergency hand-off leaves the rest of the chunk to the lanes, as a bulk sender does: an
      // urgent notification's email or text to the urgent lane, anything else and a retry's earlier
      // rows to the bulk lane. They are woken once the call has committed (below).
      if (opts.pushesOnlyInline) {
        for (const c of created) if (c.due) lanes.add(c.urgent ? "urgent" : "bulk");
        if (retried.length) lanes.add("bulk");
        continue;
      }
      // This chunk's new notifications, then a retry's earlier ones that still have a delivery due.
      rest.push(...created.filter((c) => c.due).map((c) => c.notificationId), ...retried);
      restUrgent ||= urgent.length > 0;
    }

    // The rest of every chunk: the same groups, every due row of each. Should a provider have paused
    // meanwhile (a 429 / throttle), the lanes take them instead of the request waiting, as above.
    if (rest.length) {
      if (anyProviderPaused()) {
        lanes.add("bulk");
        if (restUrgent) lanes.add("urgent");
      } else await dispatchGroups(tenantId, rest, now, await sendsAtOnce());
    }

    // Messages: their per-thread hourly email limit stays on the per-recipient path.
    for (const index of perRecipient)
      results[index] = await deliverIntent(tenantId, intents[index]!, now);
    return results;
  });
  // Committed: wake the lanes (urgent first). A wake-up that is lost loses nothing (the rows stay
  // `queued` for the deliveries cron).
  if (lanes.size) await timed("wake", () => requestDispatch(tenantId, [...lanes]));
  return out;
}
