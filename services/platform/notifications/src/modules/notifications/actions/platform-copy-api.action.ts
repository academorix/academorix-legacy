import { uuidv7, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import {
  COPY_CHANNELS,
  COPY_LOCALES,
  fill,
  isCatalogueKey,
  variablesOf,
} from "../services/copy.service";
import { checkSave } from "./copy-api.action";
import { NO_EMAIL_OVERRIDE } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { clearPlatformCopyCache } from "../functions/platform-copy.function";
import { fixedTextWording } from "../services/quota.service";
import { NOTIFICATION_TEMPLATES } from "../functions/templates.function";

/*
 * The platform's default wording from the operator's side (HARDCODED-SCAN-PLAN move 7). Internal:
 * the Support Service checks the Operator Flag, the second factor, the roster's `platform_config`,
 * the step-up and the reason, records the operator trail and passes the operator's id. Nothing
 * here is exposed.
 *
 *   POST /internal/ops/notifications/platform-copy                          the catalogue, with what is set
 *   POST /internal/ops/notifications/platform-copy/:key/:locale             one key in one language, per channel
 *   PUT  /internal/ops/notifications/platform-copy/:key/:locale/:channel/draft      save the draft
 *   POST .../:channel/discard      drop the draft
 *   POST .../:channel/publish      publish the draft: academies without their own copy get it
 *   POST .../:channel/withdraw     back to the code's text for this language and channel
 *
 * Same words, limits and exclusions as an academy's copy (`checkSave`, copy-api.ts): a variable
 * the key does not allow, a too long text, an email the privacy rules fix and SMS / WhatsApp
 * wording that is never metered are refused. Every version is kept; the newest non-draft one per
 * language and channel decides (platform-copy.ts). An academy's own published copy always wins.
 */

const hasSubject = (c: string) => c === "push" || c === "email";

export interface PlatformCopyVersionWire {
  version: number;
  status: "draft" | "published" | "withdrawn";
  subject: string | null;
  body: string;
  changeNote: string;
  editedBy: string;
  editedAt: string;
  publishedBy: string | null;
  publishedAt: string | null;
  /** The text filled with the sample values (what a recipient would read). */
  preview: { subject: string | null; body: string };
}

export interface PlatformCopyChannelWire {
  channel: string;
  hasSubject: boolean;
  /** False where the wording is fixed (`fixedReason` says why); the rest of the row is read-only. */
  editable: boolean;
  fixedReason: "email_fixed" | "text_fixed" | null;
  draft: PlatformCopyVersionWire | null;
  /** The version academies without their own copy get now; null = the code's text. */
  published: PlatformCopyVersionWire | null;
  /** Published and withdrawn versions, newest first (at most ten). */
  history: PlatformCopyVersionWire[];
}

export interface PlatformCopyDetailWire {
  key: string;
  locale: string;
  name: string;
  description: string;
  variables: { name: string; sample: string }[];
  channels: PlatformCopyChannelWire[];
}

export interface PlatformCopyOverviewWire {
  templates: {
    key: string;
    category: string;
    name: string;
    description: string;
    channels: string[];
    /** Language and channel pairs served from a platform version now. */
    served: number;
    /** Language and channel pairs with a draft waiting. */
    drafts: number;
  }[];
}

interface Row {
  channel: string;
  version: number;
  status: "draft" | "published" | "withdrawn";
  subject: string | null;
  body: string;
  change_note: string;
  edited_by: string;
  edited_at: Date | string;
  published_by: string | null;
  published_at: Date | string | null;
}

const COLUMNS = `channel, version, status, subject, body, change_note, edited_by, edited_at,
  published_by, published_at`;

function fixedReason(key: string, channel: string): "email_fixed" | "text_fixed" | null {
  if (channel === "email" && NO_EMAIL_OVERRIDE.has(key)) return "email_fixed";
  if (fixedTextWording(key, channel)) return "text_fixed";
  return null;
}

function target(key: string, locale: string, channel?: string) {
  if (!isCatalogueKey(key))
    throw coded.notFound("notifications_template_not_found", "template not found");
  if (!(COPY_LOCALES as readonly string[]).includes(locale))
    throw coded.invalidArgument("notifications_unsupported_language", "unsupported language");
  if (channel !== undefined && !(COPY_CHANNELS as readonly string[]).includes(channel))
    throw coded.invalidArgument("notifications_unsupported_channel", "unsupported channel");
}

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

function versionOf(r: Row, key: string): PlatformCopyVersionWire {
  const samples = variablesOf(key);
  return {
    version: r.version,
    status: r.status,
    subject: r.subject,
    body: r.body,
    changeNote: r.change_note,
    editedBy: r.edited_by,
    editedAt: iso(r.edited_at)!,
    publishedBy: r.published_by,
    publishedAt: iso(r.published_at),
    preview: {
      subject: r.subject ? fill(r.subject, samples) : null,
      body: fill(r.body, samples),
    },
  };
}

async function detail(
  em: EntityManager,
  key: string,
  locale: string,
): Promise<PlatformCopyDetailWire> {
  const rows = await em.execute<Row[]>(
    `SELECT ${COLUMNS} FROM platform_copy_versions WHERE key = ? AND locale = ?
      ORDER BY channel, version DESC`,
    [key, locale],
  );
  const t = NOTIFICATION_TEMPLATES.find((x) => x.key === key)!;
  return {
    key,
    locale,
    name: t.name,
    description: t.description,
    variables: Object.entries(variablesOf(key)).map(([name, sample]) => ({ name, sample })),
    channels: COPY_CHANNELS.map((channel) => {
      const mine = rows.filter((r) => r.channel === channel);
      const draft = mine.find((r) => r.status === "draft");
      const settled = mine.filter((r) => r.status !== "draft");
      const newest = settled[0];
      const reason = fixedReason(key, channel);
      return {
        channel,
        hasSubject: hasSubject(channel),
        editable: reason === null,
        fixedReason: reason,
        draft: draft ? versionOf(draft, key) : null,
        published: newest?.status === "published" ? versionOf(newest, key) : null,
        history: settled.slice(0, 10).map((r) => versionOf(r, key)),
      };
    }),
  };
}

export const opsPlatformCopy = api(
  { expose: false, method: "POST", path: "/internal/ops/notifications/platform-copy" },
  async (): Promise<PlatformCopyOverviewWire> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ key: string; locale: string; channel: string; status: string }[]>(
          `SELECT key, locale, channel, status FROM platform_copy_versions
            ORDER BY key, locale, channel, version DESC`,
        ),
      );
      const served = new Map<string, number>();
      const drafts = new Map<string, number>();
      const seen = new Set<string>();
      for (const r of rows) {
        if (r.status === "draft") {
          drafts.set(r.key, (drafts.get(r.key) ?? 0) + 1);
          continue;
        }
        const pair = `${r.key}|${r.locale}|${r.channel}`;
        if (seen.has(pair)) continue; // an older version of a pair already decided
        seen.add(pair);
        if (r.status === "published") served.set(r.key, (served.get(r.key) ?? 0) + 1);
      }
      return {
        templates: NOTIFICATION_TEMPLATES.map((t) => ({
          key: t.key,
          category: t.category,
          name: t.name,
          description: t.description,
          channels: COPY_CHANNELS.filter((c) => fixedReason(t.key, c) === null),
          served: served.get(t.key) ?? 0,
          drafts: drafts.get(t.key) ?? 0,
        })),
      };
    }),
);

export const opsPlatformCopyOne = api(
  { expose: false, method: "POST", path: "/internal/ops/notifications/platform-copy/:key/:locale" },
  async (req: { key: string; locale: string }): Promise<PlatformCopyDetailWire> =>
    guard(async () => {
      target(req.key, req.locale);
      return withGlobal(await getOrm(), (em) => detail(em, req.key, req.locale));
    }),
);

export interface SavePlatformCopyDraftRequest {
  key: string;
  locale: string;
  channel: string;
  subject?: string | null;
  body: string;
  /** Why the wording changes, 10 to 500 characters (kept with the version). */
  changeNote: string;
  /** usr_… the operator, set by the Support Service from its own session. */
  operatorId: string;
}

export const opsSavePlatformCopyDraft = api(
  {
    expose: false,
    method: "PUT",
    path: "/internal/ops/notifications/platform-copy/:key/:locale/:channel/draft",
  },
  async (req: SavePlatformCopyDraftRequest): Promise<PlatformCopyDetailWire> =>
    guard(async () => {
      target(req.key, req.locale, req.channel);
      const note = (req.changeNote ?? "").trim();
      if (note.length < 10 || note.length > 500)
        throw coded.invalidArgument(
          "notifications_message_is_empty",
          "say what changed, 10 to 500 characters",
        );
      // The same checks as an academy's copy: words, limits, the fixed-wording exclusions.
      const { subject, body } = checkSave({
        key: req.key,
        locale: req.locale,
        channel: req.channel,
        status: "draft",
        subject: req.subject,
        body: req.body,
      });
      return withGlobal(await getOrm(), async (em) => {
        const [waiting] = await em.execute<{ version: number }[]>(
          `SELECT version FROM platform_copy_versions
            WHERE key = ? AND locale = ? AND channel = ? AND status = 'draft' FOR UPDATE`,
          [req.key, req.locale, req.channel],
        );
        if (waiting)
          await em.execute(
            `UPDATE platform_copy_versions
                SET subject = ?, body = ?, change_note = ?, edited_by = ?, edited_at = now()
              WHERE key = ? AND locale = ? AND channel = ? AND version = ? AND status = 'draft'`,
            [
              subject,
              body,
              note,
              req.operatorId,
              req.key,
              req.locale,
              req.channel,
              waiting.version,
            ],
          );
        else {
          const [top] = await em.execute<{ v: number }[]>(
            `SELECT COALESCE(max(version), 0)::int AS v FROM platform_copy_versions
              WHERE key = ? AND locale = ? AND channel = ?`,
            [req.key, req.locale, req.channel],
          );
          await em.execute(
            `INSERT INTO platform_copy_versions
               (id, key, locale, channel, version, status, subject, body, change_note, edited_by)
             VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`,
            [
              uuidv7(),
              req.key,
              req.locale,
              req.channel,
              Number(top!.v) + 1,
              subject,
              body,
              note,
              req.operatorId,
            ],
          );
        }
        return detail(em, req.key, req.locale);
      });
    }),
);

export interface PlatformCopyChannelRequest {
  key: string;
  locale: string;
  channel: string;
  operatorId: string;
}

export const opsDiscardPlatformCopyDraft = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/ops/notifications/platform-copy/:key/:locale/:channel/discard",
  },
  async (req: PlatformCopyChannelRequest): Promise<PlatformCopyDetailWire> =>
    guard(async () => {
      target(req.key, req.locale, req.channel);
      return withGlobal(await getOrm(), async (em) => {
        await em.execute(
          `DELETE FROM platform_copy_versions
            WHERE key = ? AND locale = ? AND channel = ? AND status = 'draft'`,
          [req.key, req.locale, req.channel],
        );
        return detail(em, req.key, req.locale);
      });
    }),
);

export const opsPublishPlatformCopy = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/ops/notifications/platform-copy/:key/:locale/:channel/publish",
  },
  async (req: PlatformCopyChannelRequest & { version: number }): Promise<PlatformCopyDetailWire> =>
    guard(async () => {
      target(req.key, req.locale, req.channel);
      const out = await withGlobal(await getOrm(), async (em) => {
        const [draft] = await em.execute<{ subject: string | null; body: string }[]>(
          `SELECT subject, body FROM platform_copy_versions
            WHERE key = ? AND locale = ? AND channel = ? AND version = ? AND status = 'draft'
            FOR UPDATE`,
          [req.key, req.locale, req.channel, req.version],
        );
        if (!draft)
          throw coded.failedPrecondition(
            "notifications_platform_copy_not_a_draft",
            "that version is no longer a waiting draft: reload the page",
          );
        // Checked again at publish: the rules may have moved since the draft was saved.
        checkSave({
          key: req.key,
          locale: req.locale,
          channel: req.channel,
          status: "published",
          subject: draft.subject,
          body: draft.body,
        });
        await em.execute(
          `UPDATE platform_copy_versions
              SET status = 'published', published_by = ?, published_at = now()
            WHERE key = ? AND locale = ? AND channel = ? AND version = ? AND status = 'draft'`,
          [req.operatorId, req.key, req.locale, req.channel, req.version],
        );
        return detail(em, req.key, req.locale);
      });
      clearPlatformCopyCache();
      return out;
    }),
);

export const opsWithdrawPlatformCopy = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/ops/notifications/platform-copy/:key/:locale/:channel/withdraw",
  },
  async (req: PlatformCopyChannelRequest): Promise<PlatformCopyDetailWire> =>
    guard(async () => {
      target(req.key, req.locale, req.channel);
      const out = await withGlobal(await getOrm(), async (em) => {
        const [last] = await em.execute<
          { version: number; status: string; subject: string | null; body: string }[]
        >(
          `SELECT version, status, subject, body FROM platform_copy_versions
            WHERE key = ? AND locale = ? AND channel = ? AND status <> 'draft'
            ORDER BY version DESC LIMIT 1 FOR UPDATE`,
          [req.key, req.locale, req.channel],
        );
        if (!last || last.status !== "published")
          throw coded.failedPrecondition(
            "notifications_platform_copy_nothing_to_withdraw",
            "no platform wording is being served for this language and channel",
          );
        const [top] = await em.execute<{ v: number }[]>(
          `SELECT max(version)::int AS v FROM platform_copy_versions
            WHERE key = ? AND locale = ? AND channel = ?`,
          [req.key, req.locale, req.channel],
        );
        // A withdrawal is a new version that keeps the last text for the record.
        await em.execute(
          `INSERT INTO platform_copy_versions
             (id, key, locale, channel, version, status, subject, body, change_note, edited_by,
              published_by, published_at)
           VALUES (?, ?, ?, ?, ?, 'withdrawn', ?, ?, ?, ?, ?, now())`,
          [
            uuidv7(),
            req.key,
            req.locale,
            req.channel,
            Number(top!.v) + 1,
            last.subject,
            last.body,
            "Withdrawn: back to the code's wording.",
            req.operatorId,
            req.operatorId,
          ],
        );
        return detail(em, req.key, req.locale);
      });
      clearPlatformCopyCache();
      return out;
    }),
);
