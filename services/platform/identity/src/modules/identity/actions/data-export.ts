import { randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { avatarConfigWire, storedAvatar } from "@academorix/domain";
import { emailLocale, renderEmail } from "@academorix/emails";
import { api, type Header } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { Bucket } from "encore.dev/storage/objects";
import {
  commerce,
  medical,
  messaging,
  notifications,
  people,
  settings,
  tenancy,
} from "~encore/clients";

import { caller } from "../../../../../../lib/authz";
import { currentRegion } from "../../../../../../lib/env-config";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../infra/database";
import {
  accountDataExportRequested,
  type AccountDataExportRequestedV1,
} from "../../../infra/topics";
import { activeMembershipsOf } from "../services/membership-store";

/*
 * Account data export (spec 057 V.30): `POST /identity/me/data-export` queues a copy of
 * everything the platform holds about the member; identity's own job builds one JSON file
 * (account, sign-in methods, academies, settings, and per academy people's records about them
 * and the children they guard), stores it in the private `account-exports` bucket and emails a
 * signed link that expires (`privacy.dataExport.linkHours`, default 72 h). One request per
 * `privacy.dataExport.cooldownHours` (default 24 h). The user always comes from AuthData; the
 * file and the link are never logged; a daily job deletes each file when its link expires.
 *
 * Per academy the file also carries the member's messages (messaging: sent and received), the
 * invoices and payments they are the payer of (commerce) and the medical card + profile of the
 * athletes they guard (medical: never clinical notes; audited there as `record.exported`).
 *
 * shortcut: notifications stay out of the file (the inbox is short-lived and delivery logs are
 * staff records); add a section here when notifications grows an account-export internal read.
 */

export const accountExports = new Bucket("account-exports", { public: false, versioned: false });

export const COOLDOWN_KEY = "privacy.dataExport.cooldownHours";
export const LINK_KEY = "privacy.dataExport.linkHours";
const DEFAULTS = { cooldownHours: 24, linkHours: 72 } as const;
const HOUR = 3_600_000;

export interface DataExportStatusWire {
  /** The last request, or null when the member never asked. */
  last: {
    requestedAt: string;
    status: ExportStatus;
    /** When the emailed link stops working (sent only). */
    expiresAt: string | null;
  } | null;
  /** The earliest time another request is accepted (null = now). */
  nextAllowedAt: string | null;
}

const int = (v: unknown, min: number, max: number, dflt: number) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : dflt;

/** The platform's export policy; the defaults while the Settings Service can't answer. */
async function policy(): Promise<{ cooldownHours: number; linkHours: number }> {
  try {
    const set = await settings.effectiveInternal({ scope: "user" });
    const v = (k: string) => set.entries.find((e) => e.key === k)?.value;
    return {
      cooldownHours: int(v(COOLDOWN_KEY), 1, 720, DEFAULTS.cooldownHours),
      linkHours: int(v(LINK_KEY), 1, 168, DEFAULTS.linkHours),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Pure: when the next request is allowed after `last` (null = now). */
export function nextAllowed(last: Date | null, cooldownHours: number, now: Date): Date | null {
  if (!last) return null;
  const next = new Date(last.getTime() + cooldownHours * HOUR);
  return next > now ? next : null;
}

type ExportStatus = "queued" | "sent" | "failed" | "expired";

interface Row {
  id: string;
  requested_at: Date;
  status: ExportStatus;
  expires_at: Date | null;
}

async function lastOf(userUuid: string): Promise<Row | null> {
  return db.queryRow<Row>`
    SELECT id, requested_at, status, expires_at FROM account_data_exports
     WHERE user_id = ${userUuid}::uuid ORDER BY requested_at DESC LIMIT 1`;
}

function statusOf(last: Row | null, cooldownHours: number, now: Date): DataExportStatusWire {
  const next = nextAllowed(last?.requested_at ?? null, cooldownHours, now);
  return {
    last: last
      ? {
          requestedAt: last.requested_at.toISOString(),
          status: last.status,
          expiresAt: last.expires_at?.toISOString() ?? null,
        }
      : null,
    nextAllowedAt: next?.toISOString() ?? null,
  };
}

/** `GET /identity/me/data-export` — the member's last request and when they may ask again. */
export const dataExportStatus = api(
  { expose: true, auth: true, method: "GET", path: "/identity/me/data-export" },
  async (): Promise<DataExportStatusWire> =>
    guard(async () => {
      const a = caller();
      const { cooldownHours } = await policy();
      return statusOf(await lastOf(fromPublicId("user", a.userID)), cooldownHours, new Date());
    }),
);

/**
 * `POST /identity/me/data-export` — queue a copy of the member's data, emailed as a signed link
 * to their account address. Refused (`resource_exhausted`) inside the cooldown.
 */
export const requestDataExport = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/data-export" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<DataExportStatusWire> =>
    guard(async () => {
      const a = caller();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `requestDataExport:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const userUuid = fromPublicId("user", a.userID);
          const { cooldownHours, linkHours } = await policy();
          const now = new Date();
          const id = randomUUID();
          // One insert guarded by the cooldown, so two racing requests can't both pass.
          const inserted = await db.queryRow<{ id: string }>`
            INSERT INTO account_data_exports (id, user_id, requested_at, status)
            SELECT ${id}::uuid, ${userUuid}::uuid, ${now}, 'queued'
             WHERE NOT EXISTS (
               SELECT 1 FROM account_data_exports
                WHERE user_id = ${userUuid}::uuid
                  AND requested_at > ${new Date(now.getTime() - cooldownHours * HOUR)})
            RETURNING id`;
          if (!inserted)
            throw coded.resourceExhausted(
              "identity_you_can_ask_for_one_copy",
              `You can ask for one copy of your data every ${cooldownHours} hours`,
            );
          await accountDataExportRequested.publish({
            version: 1,
            exportId: id,
            userId: a.userID,
            linkHours,
            requestedAt: now.toISOString(),
          });
          return statusOf(await lastOf(userUuid), cooldownHours, now);
        },
      );
    }),
);

// --- the job -------------------------------------------------------------------------------------

/** Build the export document for one member (exported for tests). */
export async function buildAccountExport(userId: string, exportId: string) {
  const userUuid = fromPublicId("user", userId);
  const user = await db.queryRow<{
    name: string;
    preferredName: string | null;
    avatarChoice: string | null;
    avatar: unknown;
    email: string;
    emailVerified: boolean;
    phoneNumber: string | null;
    locale: string | null;
    createdAt: Date;
  }>`
    SELECT name, "preferredName", "avatarChoice", "avatar", email, "emailVerified", "phoneNumber", locale, "createdAt"
      FROM "user" WHERE id = ${userUuid}`;
  if (!user) return null;
  const sessions = await db.query<{ createdAt: Date; expiresAt: Date; userAgent: string | null }>`
    SELECT "createdAt", "expiresAt", "userAgent" FROM "session" WHERE "userId" = ${userUuid}
     ORDER BY "createdAt" DESC`;
  const passkeys = await db.query<{ name: string | null; createdAt: Date | null }>`
    SELECT name, "createdAt" FROM "passkey" WHERE "userId" = ${userUuid}`;
  const signInMethods = await db.query<{ providerId: string; createdAt: Date }>`
    SELECT "providerId", "createdAt" FROM "account" WHERE "userId" = ${userUuid}`;
  const collect = async <T>(rows: AsyncGenerator<T>) => {
    const out: T[] = [];
    for await (const r of rows) out.push(r);
    return out;
  };
  const memberships = await activeMembershipsOf(userId);
  const summaries = memberships.length
    ? new Map(
        (await tenancy.tenantSummaries({ ids: memberships.map((m) => m.tenantId) })).tenants.map(
          (t) => [t.id, t],
        ),
      )
    : new Map<string, { name: string; dataRegion: string }>();
  const academies = [];
  for (const m of memberships) {
    const part = { tenantId: m.tenantId, userId, exportId };
    // A failure in any part fails the job (Pub/Sub retries): never a silently partial export.
    const [records, messages, payments, medicalRecords] = await Promise.all([
      people.accountExportInternal(part),
      messaging.accountExportInternal(part),
      commerce.accountExportInternal(part),
      medical.accountExportInternal(part),
    ]);
    academies.push({
      academy: {
        id: m.tenantId,
        name: summaries.get(m.tenantId)?.name ?? null,
        // ADR 0046: where this academy's data lives.
        dataRegion: summaries.get(m.tenantId)?.dataRegion ?? null,
      },
      membership: { personas: [...m.personas], joinedAt: m.createdAt.toISOString() },
      ...records,
      messages,
      payments,
      medical: medicalRecords,
    });
  }
  const { entries } = await settings.userExportInternal({ userId });
  return {
    format: "academorix.account-export",
    version: 1,
    generatedAt: new Date().toISOString(),
    // ADR 0046: accounts are per region; this account and the data below are held in this region.
    dataRegion: currentRegion().id,
    account: {
      id: userId,
      name: user.name,
      preferredName: user.preferredName,
      avatar: avatarConfigWire(storedAvatar(user.avatar, user.avatarChoice)),
      email: user.email,
      emailVerified: user.emailVerified,
      phone: user.phoneNumber,
      language: user.locale,
      createdAt: user.createdAt.toISOString(),
    },
    signIn: {
      methods: (await collect(signInMethods)).map((r) => ({
        method: r.providerId,
        addedAt: r.createdAt.toISOString(),
      })),
      passkeys: (await collect(passkeys)).map((p) => ({
        name: p.name,
        addedAt: p.createdAt?.toISOString() ?? null,
      })),
      sessions: (await collect(sessions)).map((s) => ({
        startedAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        device: s.userAgent,
      })),
    },
    settings: entries,
    academies,
  };
}

function formatAt(at: Date, locale: string): string {
  const f = new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  return `${f.format(at)} UTC`;
}

/** Handler of `identity-account-data-export` (exported for tests: Pub/Sub isn't delivered there). */
export async function onDataExportRequested(m: AccountDataExportRequestedV1): Promise<void> {
  const row = await db.queryRow<{ status: string }>`
    SELECT status FROM account_data_exports WHERE id = ${m.exportId}::uuid`;
  // A redelivery after the mail went out does nothing.
  if (!row || row.status !== "queued") return;
  try {
    const doc = await buildAccountExport(m.userId, m.exportId);
    if (!doc) {
      await db.exec`UPDATE account_data_exports SET status = 'failed', completed_at = now()
                     WHERE id = ${m.exportId}::uuid`;
      return;
    }
    // Each delivery writes its own object: two concurrent deliveries (the topic redelivers, the
    // handler is idempotent) never share a key, so a late loser can't re-create a file the winner
    // stored and the purge already deleted.
    const key = `${fromPublicId("user", m.userId)}/${m.exportId}/${randomUUID()}.json`;
    await accountExports.upload(key, Buffer.from(JSON.stringify(doc, null, 2)), {
      contentType: "application/json",
    });
    const ttl = m.linkHours * 3600;
    const { url } = await accountExports.signedDownloadUrl(key, { ttl });
    const expiresAt = new Date(Date.now() + ttl * 1000);
    // Claim the export before mailing, only from queued: one delivery wins; a loser deletes its
    // own file and mails nothing (the link in the one email always points at the stored file).
    const won = await db.queryRow<{ id: string }>`
      UPDATE account_data_exports
         SET status = 'sent', object_key = ${key}, expires_at = ${expiresAt}, completed_at = now()
       WHERE id = ${m.exportId}::uuid AND status = 'queued'
      RETURNING id::text AS id`;
    if (!won) {
      await accountExports.remove(key).catch(() => undefined);
      return;
    }
    try {
      const locale = emailLocale(doc.account.language);
      const mail = await renderEmail("data-export-ready", {
        firstName: (doc.account.preferredName ?? doc.account.name).trim().split(/\s+/)[0] ?? null,
        url,
        expiresAt: formatAt(expiresAt, locale),
        locale,
      });
      await notifications.sendTransactionalEmail({
        to: doc.account.email,
        ...mail,
        idempotencyKey: `data-export:${m.exportId}`,
      });
    } catch (e) {
      // Not mailed: back to queued (unless the purge got there first) so the retry builds again.
      await db.exec`
        UPDATE account_data_exports
           SET status = 'queued', object_key = NULL, expires_at = NULL, completed_at = NULL
         WHERE id = ${m.exportId}::uuid AND status = 'sent' AND object_key = ${key}`;
      await accountExports.remove(key).catch(() => undefined);
      throw e;
    }
  } catch (e) {
    // Never the address, the link or the file: the export id and the error only.
    error("account data export failed", {
      exportId: m.exportId,
      error: e instanceof Error ? e.message : String(e),
    });
    throw e; // Pub/Sub retries; the row stays queued until a try succeeds.
  }
}

export const _dataExports = new Subscription(
  accountDataExportRequested,
  "identity-account-data-export",
  { handler: onDataExportRequested, maxConcurrency: 2 },
);

/** Daily: delete each export file once its link has expired. */
export async function purgeExpiredExports(now = new Date()): Promise<{ purged: number }> {
  const due: { id: string; object_key: string }[] = [];
  for await (const r of db.query<{ id: string; object_key: string }>`
    SELECT id::text AS id, object_key FROM account_data_exports
     WHERE object_key IS NOT NULL AND expires_at < ${now}`)
    due.push(r);
  for (const r of due) {
    try {
      await accountExports.remove(r.object_key);
    } catch (e) {
      warn("export file already gone", { exportId: r.id, error: String(e) });
    }
    await db.exec`UPDATE account_data_exports SET object_key = NULL, status = 'expired'
                   WHERE id = ${r.id}::uuid`;
  }
  return { purged: due.length };
}

export const purgeExpiredExportsNow = api(
  { expose: false, method: "POST", path: "/internal/identity/data-exports/purge" },
  async (): Promise<{ purged: number }> => purgeExpiredExports(),
);
