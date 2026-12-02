import { InvalidInputError, parseId } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import type { AssistantBlockWire } from "../../chat/functions/blocks.function";
import { idempotencyStore } from "../../../infra/cache";
import { specialTerms } from "../../capabilities/functions/checks.function";
import {
  AiFeedbackRow,
  AssistantMessageRow,
  AssistantThreadRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { AssistantChannel } from "../../ai_consent/functions/security/channel-rules";
import type { NewThreadMessage, ThreadStore } from "../functions/thread-turns.function";
import { cleanTitle, NEW_CHAT, THREAD_TITLE_MAX, threadTitle } from "../functions/title.function";

/*
 * Saved conversations (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 6, §2.7), behind
 * `ai.threads`. The chat socket (protocol v2) writes a thread per conversation through
 * `threadStore` (thread-turns.ts holds the rules); these endpoints let the owner list, reopen,
 * rename and delete their own threads. Another person's thread — in this academy or another —
 * answers not_found (the owner filter, plus RLS on the tenant).
 *
 * With `ai.threads` off nothing is written; the list is empty and a thread reads as not_found.
 * Deleting stays possible whatever the flag says: it is the person's own data.
 *
 * Nothing special-category is stored: the assistant never receives it, a question holding such
 * words is stored as an empty placeholder, and a title with such words is refused.
 *
 * Per-child AI consent (C9) holds for what is kept too: every message carries the athletes its
 * turn read (`athlete_ids`), and before a conversation goes back to the model, is opened or
 * listed, the children's current consent is read from safety and the messages of a child without
 * a yes are deleted (`forgetWithdrawn`). If consent can't be read, those messages are left out.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const THREADS_FLAG = "ai.threads";
const LIST_DEFAULT = 20;
const LIST_MAX = 50;

/** `ai.threads` for the caller (false when the flag can't be read). */
export async function threadsFlag(a?: Caller): Promise<boolean> {
  try {
    return (await config.capabilityFlag({ key: THREADS_FLAG }, a ? { authData: a } : undefined)).on;
  } catch {
    return false;
  }
}

// Strictly increasing timestamps in this process, so a turn's messages keep their order.
let lastAt = 0;
function nextAt(): Date {
  const n = Math.max(Date.now(), lastAt + 1);
  lastAt = n;
  return new Date(n);
}

const ownThread = (em: EntityManager, a: Caller, id: string) =>
  tryFromPublicId("aiThread", id) ? em.findOne(AssistantThreadRow, { id, userId: a.userID }) : null;

/** The locale a title was written in, by its script (for the neutral title). */
export function titleLocale(title: string): "en" | "ar" | "ru" {
  if (/\p{Script=Arabic}/u.test(title)) return "ar";
  if (/\p{Script=Cyrillic}/u.test(title)) return "ru";
  return "en";
}

/**
 * After messages were deleted (retention, a withdrawn consent): a title drawn from a question
 * (never one the owner typed) becomes the oldest question left, or the neutral title. Flushed
 * by the caller.
 */
export async function refreshQuestionTitle(
  em: EntityManager,
  t: InferEntity<typeof AssistantThreadRow>,
): Promise<void> {
  if (t.titleSource !== "question" && t.titleSource !== "model") return;
  const q = await em.findOne(
    AssistantMessageRow,
    { threadId: t.id, role: "user", kind: "message", status: "done", text: { $ne: "" } },
    { orderBy: { createdAt: "asc" } },
  );
  const locale = titleLocale(t.title);
  const title = q ? threadTitle(q.text, locale) : NEW_CHAT[locale]!;
  if (title !== t.title || t.titleSource !== "question")
    em.assign(t, { title, titleSource: "question" });
}

/**
 * C9 for saved conversations: delete the caller's messages (in one thread, or all of theirs)
 * that read a child whose AI consent is no longer a yes, and refresh the titles they gave.
 * Returns how many were deleted; throws when consent can't be read (callers then leave every
 * tagged message out).
 */
export async function forgetWithdrawn(a: Caller, threadId?: string): Promise<number> {
  const orm = await getOrm();
  const tagged = await withTenant(orm, a, (em) =>
    em.find(
      AssistantMessageRow,
      { userId: a.userID, ...(threadId ? { threadId } : {}) },
      { fields: ["id", "threadId", "athleteIds"] },
    ),
  ).then((rows) => rows.filter((m) => (m.athleteIds ?? []).length));
  if (!tagged.length) return 0;
  const ids = [...new Set(tagged.flatMap((m) => m.athleteIds as string[]))];
  const allowed = await aiAllowedAthletes(ids, a);
  const doomed = tagged.filter((m) => (m.athleteIds as string[]).some((x) => !allowed.has(x)));
  if (!doomed.length) return 0;
  return withTenant(orm, a, async (em) => {
    const n = await em.nativeDelete(AssistantMessageRow, {
      id: { $in: doomed.map((m) => m.id) },
      userId: a.userID,
    });
    const threads = await em.find(AssistantThreadRow, {
      id: { $in: [...new Set(doomed.map((m) => m.threadId))] },
      userId: a.userID,
    });
    for (const t of threads) await refreshQuestionTitle(em, t);
    await em.flush();
    return n;
  });
}

/** `forgetWithdrawn`, fail-closed: false when consent couldn't be read (leave tagged ones out). */
async function consentChecked(a: Caller, threadId?: string): Promise<boolean> {
  try {
    await forgetWithdrawn(a, threadId);
    return true;
  } catch {
    return false;
  }
}

export interface ThreadStoreOptions {
  /**
   * ACA-2717: the chat channel the conversations are held on. A channel's store creates its
   * conversations with that channel (a channel transcript, 90 days at most) and finds only that
   * channel's; absent = the app's store, exactly as before.
   */
  channel?: AssistantChannel;
}

/** The Postgres ThreadStore for one caller (their own threads in their active academy). */
export function threadStore(a: Caller, opts: ThreadStoreOptions = {}): ThreadStore {
  const tx = async <T>(fn: (em: EntityManager) => Promise<T>) => withTenant(await getOrm(), a, fn);
  /** The caller's thread, and on a channel's store only one held on that channel. */
  const own = async (em: EntityManager, threadId: string) => {
    const t = await ownThread(em, a, threadId);
    return t && (!opts.channel || t.channel === opts.channel) ? t : null;
  };
  return {
    create: (title) =>
      tx(async (em) => {
        // The retention job and member erasure visit every tenant listed here.
        await em.execute(
          "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
          [fromPublicId("tenant", a.tenantID)],
        );
        const at = nextAt();
        const row = em.create(AssistantThreadRow, {
          id: newPublicId("aiThread"),
          tenantId: a.tenantID,
          userId: a.userID,
          title,
          titleSource: "question",
          channel: opts.channel ?? null,
          createdAt: at,
          updatedAt: at,
          lastMessageAt: at,
        });
        await em.flush();
        return { id: row.id, title: row.title };
      }),

    find: (threadId) =>
      tx(async (em) => {
        const t = await own(em, threadId);
        return t ? { id: t.id, title: t.title, sample: t.sample === true } : null;
      }),

    markSample: (threadId) =>
      tx(async (em) => {
        const t = await own(em, threadId);
        if (!t || t.sample) return;
        em.assign(t, { sample: true });
        await em.flush();
      }),

    history: async (threadId, limit, beforeId) => {
      // C9: a withdrawn child's messages are deleted before anything goes back to the model.
      const checked = await consentChecked(a, threadId);
      return tx(async (em) => {
        let before: Date | null = null;
        if (beforeId) {
          const m = await em.findOne(AssistantMessageRow, { id: beforeId, threadId });
          if (!m) return [];
          before = m.createdAt;
        }
        const rows = await em.find(
          AssistantMessageRow,
          {
            threadId,
            userId: a.userID,
            kind: "message",
            status: "done",
            ...(before ? { createdAt: { $lt: before } } : {}),
          },
          { orderBy: { createdAt: "desc" }, limit },
        );
        return rows
          .reverse()
          .filter((r) => r.text && (checked || !(r.athleteIds ?? []).length))
          .map((r) => ({
            role: r.role === "user" ? ("user" as const) : ("assistant" as const),
            text: r.text,
          }));
      });
    },

    lastQuestion: (threadId) =>
      tx(async (em) => {
        const m = await em.findOne(
          AssistantMessageRow,
          { threadId, userId: a.userID, role: "user", kind: "message" },
          { orderBy: { createdAt: "desc" } },
        );
        return m
          ? {
              id: m.id,
              text: m.text,
              status: m.status,
              attachmentIds: (m.attachmentIds ?? []).map(String),
            }
          : null;
      }),

    dropAfter: (threadId, messageId) =>
      tx(async (em) => {
        const m = await em.findOne(AssistantMessageRow, { id: messageId, threadId });
        if (!m) return;
        await em.nativeDelete(AssistantMessageRow, {
          threadId,
          userId: a.userID,
          createdAt: { $gt: m.createdAt },
        });
      }),

    append: (threadId, m: NewThreadMessage) =>
      tx(async (em) => {
        const t = await own(em, threadId);
        if (!t) throw coded.notFound("assistant_conversation_not_found", "conversation not found");
        const at = nextAt();
        const row = em.create(AssistantMessageRow, {
          id: newPublicId("aiMessage"),
          tenantId: a.tenantID,
          threadId: t.id,
          userId: a.userID,
          role: m.role,
          kind: m.kind,
          text: m.status === "done" ? m.text : "",
          blocks: m.blocks ?? null,
          status: m.status,
          toolNames: m.toolNames ?? [],
          draftId: m.draftId ?? null,
          callId: m.callId || null,
          createdAt: at,
          athleteIds: [...new Set(m.athleteIds ?? [])],
          attachmentIds: [...new Set(m.attachmentIds ?? [])],
        });
        em.assign(t, { lastMessageAt: at, updatedAt: at });
        await em.flush();
        return row.id;
      }),

    tagTurn: (threadId, questionId, athleteIds) =>
      tx(async (em) => {
        if (!athleteIds.length) return;
        const q = await em.findOne(AssistantMessageRow, {
          id: questionId,
          threadId,
          userId: a.userID,
        });
        if (!q) return;
        const turn = await em.find(AssistantMessageRow, {
          threadId,
          userId: a.userID,
          createdAt: { $gte: q.createdAt },
        });
        for (const m of turn) {
          const next = [...new Set([...((m.athleteIds as string[]) ?? []), ...athleteIds])].sort();
          if (next.length !== (m.athleteIds ?? []).length) em.assign(m, { athleteIds: next });
        }
        await em.flush();
      }),

    retitle: (threadId, title) =>
      tx(async (em) => {
        const t = await own(em, threadId);
        // A rename by the owner (title_source "user") always wins over a model title.
        if (!t || t.titleSource !== "question") return false;
        em.assign(t, { title, titleSource: "model", updatedAt: nextAt() });
        await em.flush();
        return true;
      }),
  };
}

// --- endpoints ------------------------------------------------------------------------------------

export interface AssistantThreadSummaryWire {
  id: string;
  title: string;
  updatedAt: string;
  lastMessageAt: string;
  messageCount: number;
}

export interface AssistantThreadWire {
  id: string;
  title: string;
  /** question | model | user */
  titleSource: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantThreadMessageWire {
  id: string;
  /** user | assistant */
  role: string;
  /** message | ask | answer */
  kind: string;
  /** Empty unless done (a refused question, a held / failed / cancelled answer). */
  text: string;
  blocks: AssistantBlockWire[] | null;
  /** done | held | refused | failed | cancelled */
  status: string;
  toolNames: string[];
  /** The answer's AI draft (thumbs up / down use the drafts feedback endpoint). */
  draftId: string | null;
  /** The caller's verdict on that draft, if any. */
  feedback: string | null;
  createdAt: string;
}

const cursorOf = (t: { lastMessageAt: Date; id: string }) =>
  Buffer.from(`${t.lastMessageAt.toISOString()}|${t.id}`, "utf8").toString("base64url");

function parseThreadCursor(v: string | undefined): { at: Date; id: string } | null {
  if (!v) return null;
  const bad = () =>
    new InvalidInputError("cursor is not valid; restart the list from the first page");
  if (v.length > 200) throw bad();
  const [iso, id] = Buffer.from(v, "base64url").toString("utf8").split("|");
  const at = new Date(iso ?? "");
  if (Number.isNaN(at.getTime()) || !id || !tryFromPublicId("aiThread", id)) throw bad();
  return { at, id };
}

const threadWire = (t: {
  id: string;
  title: string;
  titleSource: string;
  createdAt: Date;
  updatedAt: Date;
}): AssistantThreadWire => ({
  id: t.id,
  title: t.title,
  titleSource: t.titleSource,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

/** GET /assistant/threads — the caller's own threads, most recent first. */
export const assistantThreads = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/threads", sensitive: true },
  async (q: {
    limit?: Query<number, "limit">;
    before?: Query<string, "before">;
  }): Promise<{ threads: AssistantThreadSummaryWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      const limit = Math.min(Math.max(1, Math.trunc(q.limit ?? LIST_DEFAULT)), LIST_MAX);
      const before = parseThreadCursor(q.before);
      if (!(await threadsFlag())) return { threads: [], nextCursor: null };
      await consentChecked(a); // C9: titles from a withdrawn child's questions go too
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          AssistantThreadRow,
          {
            userId: a.userID,
            ...(before
              ? {
                  $or: [
                    { lastMessageAt: { $lt: before.at } },
                    { lastMessageAt: before.at, id: { $lt: before.id } },
                  ],
                }
              : {}),
          },
          { orderBy: { lastMessageAt: "desc", id: "desc" }, limit: limit + 1 },
        );
        const page = rows.slice(0, limit);
        const counts = new Map<string, number>();
        if (page.length) {
          const ids = page.map((t) => fromPublicId("aiThread", t.id));
          const n = await em.execute<{ thread_id: string; n: number }[]>(
            `SELECT thread_id::text AS thread_id, count(*)::int AS n FROM assistant_messages
              WHERE tenant_id = ?::uuid AND thread_id IN (${ids.map(() => "?::uuid").join(", ")})
              GROUP BY thread_id`,
            [fromPublicId("tenant", a.tenantID), ...ids],
          );
          for (const r of n) counts.set(toPublicId("aiThread", r.thread_id), r.n);
        }
        return {
          threads: page.map((t) => ({
            id: t.id,
            title: t.title,
            updatedAt: t.updatedAt.toISOString(),
            lastMessageAt: t.lastMessageAt.toISOString(),
            messageCount: counts.get(t.id) ?? 0,
          })),
          nextCursor: rows.length > limit ? cursorOf(page[page.length - 1]!) : null,
        };
      });
    }),
);

/** GET /assistant/threads/:id — one of the caller's threads with its messages, oldest first. */
export const assistantThread = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/threads/:id", sensitive: true },
  async ({
    id,
  }: {
    id: string;
  }): Promise<{ thread: AssistantThreadWire; messages: AssistantThreadMessageWire[] }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      parseId("aiThread", id);
      if (!(await threadsFlag()))
        throw coded.notFound("assistant_conversation_not_found", "conversation not found");
      // C9: a withdrawn child's messages are deleted before the conversation is shown again.
      const checked = tryFromPublicId("aiThread", id) ? await consentChecked(a, id) : true;
      return withTenant(await getOrm(), a, async (em) => {
        const t = await ownThread(em, a, id);
        if (!t) throw coded.notFound("assistant_conversation_not_found", "conversation not found");
        const msgs = (
          await em.find(
            AssistantMessageRow,
            { threadId: t.id, userId: a.userID },
            { orderBy: { createdAt: "asc" } },
          )
        ).filter((m) => checked || !(m.athleteIds ?? []).length);
        const draftIds = [...new Set(msgs.map((m) => m.draftId).filter((d): d is string => !!d))];
        const verdicts = new Map<string, string>();
        if (draftIds.length)
          for (const f of await em.find(AiFeedbackRow, {
            draftId: { $in: draftIds },
            actorId: a.userID,
          }))
            verdicts.set(f.draftId, f.verdict);
        return {
          thread: threadWire(t),
          messages: msgs.map((m) => ({
            id: m.id,
            role: m.role,
            kind: m.kind,
            text: m.text,
            blocks: m.blocks ?? null,
            status: m.status,
            toolNames: [...(m.toolNames ?? [])],
            draftId: m.draftId ?? null,
            feedback: m.draftId ? (verdicts.get(m.draftId) ?? null) : null,
            createdAt: m.createdAt.toISOString(),
          })),
        };
      });
    }),
);

interface RenameRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** 1–80 characters. */
  title: string;
}

/** PATCH /assistant/threads/:id — the owner renames their thread. */
export const renameAssistantThread = api(
  { expose: true, auth: true, method: "PATCH", path: "/assistant/threads/:id", sensitive: true },
  async (req: RenameRequest): Promise<AssistantThreadWire> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      parseId("aiThread", req.id);
      const title = cleanTitle(typeof req.title === "string" ? req.title : "");
      if (!title || [...title].length > THREAD_TITLE_MAX)
        throw coded.invalidArgument(
          "assistant_give_conversation_name_of_1_to_characters",
          `Give the conversation a name of 1 to ${THREAD_TITLE_MAX} characters`,
        );
      if (specialTerms(title).length)
        throw coded.invalidArgument(
          "assistant_leave_out_health_or_safeguarding_details",
          "Leave out health or safeguarding details",
        );
      if (!(await threadsFlag()))
        throw coded.notFound("assistant_conversation_not_found", "conversation not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "renameAssistantThread",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const t = await ownThread(em, a, req.id);
            if (!t)
              throw coded.notFound("assistant_conversation_not_found", "conversation not found");
            em.assign(t, { title, titleSource: "user", updatedAt: nextAt() });
            await em.flush();
            return threadWire(t);
          }),
      );
    }),
);

/** DELETE /assistant/threads/:id — the owner deletes their thread and its messages. */
export const deleteAssistantThread = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/assistant/threads/:id" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ deleted: boolean }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      parseId("aiThread", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "deleteAssistantThread",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            const t = await ownThread(em, a, req.id);
            if (!t)
              throw coded.notFound("assistant_conversation_not_found", "conversation not found");
            await em.nativeDelete(AssistantMessageRow, { threadId: t.id, userId: a.userID });
            await em.nativeDelete(AssistantThreadRow, { id: t.id, userId: a.userID });
            return { deleted: true };
          }),
      );
    }),
);
