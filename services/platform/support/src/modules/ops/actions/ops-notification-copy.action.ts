import { api, type Header } from "encore.dev/api";
import { identity, notifications } from "~encore/clients";

import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { capabilitiesOf, operatorWith } from "../../operator_roster/services/authority.service";
import { logOperatorAction, operatorFor } from "../../support/actions/operator-console.action";
import { validReason } from "../../support/functions/policy.function";

/*
 * Ops > Notification wording (HARDCODED-SCAN-PLAN move 7): the platform's default wording for a
 * catalogue notification, the layer between an academy's own copy and the code's text. The
 * notifications service owns the versions (`platform-copy-api.ts`); this is the operator's gate in
 * front of it: every operator reads, the roster's `platform_config` writes (a fresh second factor
 * and a reason), and anyone without it gets `not_found`. One operator may draft and publish: the
 * wording of a notice is operational, not legal (the starter policies, which are, need a second
 * operator). Every write is in the operator trail (key, language, channel, version, note; never
 * the text).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface OperatorCopyVersionWire {
  version: number;
  status: "draft" | "published" | "withdrawn";
  subject: string | null;
  body: string;
  changeNote: string;
  editedBy: string;
  editedByName: string;
  editedAt: string;
  publishedBy: string | null;
  publishedByName: string;
  publishedAt: string | null;
  preview: { subject: string | null; body: string };
}

export interface OperatorCopyChannelWire {
  channel: string;
  hasSubject: boolean;
  editable: boolean;
  fixedReason: "email_fixed" | "text_fixed" | null;
  draft: OperatorCopyVersionWire | null;
  published: OperatorCopyVersionWire | null;
  history: OperatorCopyVersionWire[];
}

export interface OperatorCopyDetailWire {
  key: string;
  locale: string;
  name: string;
  description: string;
  variables: { name: string; sample: string }[];
  channels: OperatorCopyChannelWire[];
  /** The caller may write (roster `platform_config`); the server re-checks. */
  canEdit: boolean;
}

export interface OperatorCopyOverviewWire {
  templates: {
    key: string;
    category: string;
    name: string;
    description: string;
    channels: string[];
    served: number;
    drafts: number;
  }[];
  canEdit: boolean;
}

type Detail = Awaited<ReturnType<typeof notifications.opsPlatformCopyOne>>;
type NVersion = NonNullable<Detail["channels"][number]["draft"]>;

async function namesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { users } = await identity.userDirectory({ userIds: unique }).catch(() => ({ users: [] }));
  return new Map(users.map((u) => [u.userId, u.name]));
}

async function shown(d: Detail, canEdit: boolean): Promise<OperatorCopyDetailWire> {
  const all: NVersion[] = d.channels.flatMap((c) =>
    [c.draft, c.published, ...c.history].filter((v): v is NVersion => v !== null),
  );
  const names = await namesOf(
    all.flatMap((v) => [v.editedBy, ...(v.publishedBy ? [v.publishedBy] : [])]),
  );
  const v = (x: NVersion | null): OperatorCopyVersionWire | null =>
    x
      ? {
          ...x,
          editedByName: names.get(x.editedBy) ?? "",
          publishedByName: x.publishedBy ? (names.get(x.publishedBy) ?? "") : "",
        }
      : null;
  return {
    key: d.key,
    locale: d.locale,
    name: d.name,
    description: d.description,
    variables: d.variables,
    canEdit,
    channels: d.channels.map((c) => ({
      channel: c.channel,
      hasSubject: c.hasSubject,
      editable: c.editable,
      fixedReason: c.fixedReason,
      draft: v(c.draft),
      published: v(c.published),
      history: c.history.map((h) => v(h)!),
    })),
  };
}

const canWrite = async (userID: string) =>
  (await capabilitiesOf(userID)).includes("platform_config");

export const operatorNotificationCopy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/notification-copy",
  },
  async (): Promise<OperatorCopyOverviewWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      const o = await notifications.opsPlatformCopy();
      return { templates: o.templates, canEdit: await canWrite(a.userID) };
    }),
);

export const operatorNotificationCopyOne = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/notification-copy/:key/:locale",
  },
  async (req: { key: string; locale: string }): Promise<OperatorCopyDetailWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      return shown(await notifications.opsPlatformCopyOne(req), await canWrite(a.userID));
    }),
);

interface DraftWrite extends Idem {
  key: string;
  locale: string;
  channel: string;
  subject?: string | null;
  body: string;
  /** Why the wording changes, 10 to 500 characters: kept with the version and in the operator trail. */
  changeNote: string;
}

export const saveOperatorNotificationCopyDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/notification-copy/:key/:locale/:channel/draft",
  },
  async (req: DraftWrite): Promise<OperatorCopyDetailWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const note = validReason(req.changeNote);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `copyDraft:${a.userID}:${req.key}:${req.locale}:${req.channel}`,
          key: req.idempotencyKey,
        },
        async () => {
          const d = await notifications.opsSavePlatformCopyDraft({
            key: req.key,
            locale: req.locale,
            channel: req.channel,
            subject: req.subject ?? null,
            body: req.body,
            changeNote: note,
            operatorId: a.userID,
          });
          await logOperatorAction(
            a,
            null,
            "notification_copy.draft_saved",
            `${req.key} ${req.locale} ${req.channel}: ${note}`,
            { key: `notification_copy.${req.key}` },
          );
          return shown(d, true);
        },
      );
    }),
);

interface ChannelWrite extends Idem {
  key: string;
  locale: string;
  channel: string;
  reason: string;
}

export const discardOperatorNotificationCopyDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/notification-copy/:key/:locale/:channel/discard",
  },
  async (req: ChannelWrite): Promise<OperatorCopyDetailWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const reason = validReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `copyDiscard:${a.userID}:${req.key}:${req.locale}:${req.channel}`,
          key: req.idempotencyKey,
        },
        async () => {
          const d = await notifications.opsDiscardPlatformCopyDraft({
            key: req.key,
            locale: req.locale,
            channel: req.channel,
            operatorId: a.userID,
          });
          await logOperatorAction(
            a,
            null,
            "notification_copy.draft_discarded",
            `${req.key} ${req.locale} ${req.channel}: ${reason}`,
            { key: `notification_copy.${req.key}` },
          );
          return shown(d, true);
        },
      );
    }),
);

export const publishOperatorNotificationCopy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/notification-copy/:key/:locale/:channel/publish",
  },
  async (req: ChannelWrite & { version: number }): Promise<OperatorCopyDetailWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const reason = validReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `copyPublish:${a.userID}:${req.key}:${req.locale}:${req.channel}:${req.version}`,
          key: req.idempotencyKey,
        },
        async () => {
          const d = await notifications.opsPublishPlatformCopy({
            key: req.key,
            locale: req.locale,
            channel: req.channel,
            version: req.version,
            operatorId: a.userID,
          });
          await logOperatorAction(
            a,
            null,
            "notification_copy.published",
            `${req.key} ${req.locale} ${req.channel} version ${req.version}: ${reason}`,
            { key: `notification_copy.${req.key}`, after: { version: req.version } },
          );
          return shown(d, true);
        },
      );
    }),
);

export const withdrawOperatorNotificationCopy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/notification-copy/:key/:locale/:channel/withdraw",
  },
  async (req: ChannelWrite): Promise<OperatorCopyDetailWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const reason = validReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `copyWithdraw:${a.userID}:${req.key}:${req.locale}:${req.channel}`,
          key: req.idempotencyKey,
        },
        async () => {
          const d = await notifications.opsWithdrawPlatformCopy({
            key: req.key,
            locale: req.locale,
            channel: req.channel,
            operatorId: a.userID,
          });
          await logOperatorAction(
            a,
            null,
            "notification_copy.withdrawn",
            `${req.key} ${req.locale} ${req.channel}: ${reason}`,
            { key: `notification_copy.${req.key}` },
          );
          return shown(d, true);
        },
      );
    }),
);
