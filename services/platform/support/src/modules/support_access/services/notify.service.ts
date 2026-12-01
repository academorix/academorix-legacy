// Academorix file contract:
// Purpose: Sends the grantor their notice (email and in-app) on every create, enter, revoke and expiry of a grant, best effort and deduplicated.
// Boundary: what notify.service declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { warn } from "encore.dev/log";
import { accounts as identity, notifications } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import type { AnyGrant } from "../../support/services/store.service";

/*
 * Notices to the Grantor (criterion 2.6): every create, enter, revoke and expiry, by email and
 * in-app, with the event, the time and — for "entered" — the operator's display name. One per
 * event: the dedupe / idempotency keys are the grant id + event (+ session for "entered").
 *
 * Best effort: a notification failure is logged (no address, no body) and never undoes the grant
 * change it reports. The in-app notice needs an academy (the grant's, or for an account grant the
 * academy it was granted from); without one the email alone is sent.
 */

export type GrantEvent = "created" | "entered" | "revoked" | "expired";

const COPY: Record<
  "en" | "ar" | "ru",
  Record<GrantEvent, (op: string | null, at: string) => { title: string; body: string }>
> = {
  en: {
    created: (_o, at) => ({
      title: "Support access granted",
      body: `You gave Academorix support access until ${at}. You can revoke it at any time from Help & support.`,
    }),
    entered: (op, at) => ({
      title: "Support is looking at your account",
      body: `${op ?? "An Academorix support agent"} started a support session at ${at}. Every action is recorded.`,
    }),
    revoked: (_o, at) => ({
      title: "Support access revoked",
      body: `Support access ended at ${at}. Any open support session was closed.`,
    }),
    expired: (_o, at) => ({
      title: "Support access expired",
      body: `Support access ended at ${at}, as planned. Any open support session was closed.`,
    }),
  },
  ar: {
    created: (_o, at) => ({
      title: "تم منح صلاحية الدعم",
      body: `منحت فريق دعم Academorix صلاحية الوصول حتى ${at}. يمكنك إلغاؤها في أي وقت من المساعدة والدعم.`,
    }),
    entered: (op, at) => ({
      title: "فريق الدعم يطّلع على حسابك",
      body: `بدأ ${op ?? "أحد موظفي دعم Academorix"} جلسة دعم في ${at}. يتم تسجيل كل إجراء.`,
    }),
    revoked: (_o, at) => ({
      title: "تم إلغاء صلاحية الدعم",
      body: `انتهت صلاحية الدعم في ${at}. وأُغلقت أي جلسة دعم مفتوحة.`,
    }),
    expired: (_o, at) => ({
      title: "انتهت صلاحية الدعم",
      body: `انتهت صلاحية الدعم في ${at} كما هو مخطط. وأُغلقت أي جلسة دعم مفتوحة.`,
    }),
  },
  ru: {
    created: (_o, at) => ({
      title: "Доступ службы поддержки предоставлен",
      body: `Вы предоставили службе поддержки Academorix доступ до ${at}. Вы можете отозвать его в любое время в разделе «Помощь и поддержка».`,
    }),
    entered: (op, at) => ({
      title: "Служба поддержки просматривает ваш аккаунт",
      body: `${op ?? "Агент службы поддержки Academorix"} начал сеанс поддержки в ${at}. Все действия записываются.`,
    }),
    revoked: (_o, at) => ({
      title: "Доступ службы поддержки отозван",
      body: `Доступ службы поддержки закончился в ${at}. Все открытые сеансы поддержки были закрыты.`,
    }),
    expired: (_o, at) => ({
      title: "Доступ службы поддержки истёк",
      body: `Доступ службы поддержки закончился в ${at} по расписанию. Все открытые сеансы поддержки были закрыты.`,
    }),
  },
};

/** Exported for tests: the notice for one event. */
export function grantNotice(
  event: GrantEvent,
  locale: string | null,
  operatorName: string | null,
  at: Date,
): { title: string; body: string } {
  const lang: "en" | "ar" | "ru" = locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en";
  const when = at.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  return COPY[lang][event](operatorName, when);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function notifyGrantor(
  g: AnyGrant,
  event: GrantEvent,
  opts: { operatorName?: string | null; sessionId?: string | null; at?: Date } = {},
): Promise<void> {
  const at = opts.at ?? new Date();
  const key = `support:${g.id}:${event}${opts.sessionId ? `:${opts.sessionId}` : ""}`;
  let locale: string | null = null;
  try {
    const { contacts } = await identity.supportContacts({ userIds: [g.grantorUserId] });
    const c = contacts[0];
    locale = c?.locale ?? null;
    if (c) {
      const n = grantNotice(event, locale, opts.operatorName ?? null, at);
      await notifications.sendTransactionalEmail({
        to: c.email,
        subject: n.title,
        html: `<p>${escapeHtml(n.body)}</p>`,
        text: n.body,
        idempotencyKey: key,
      });
    }
  } catch (e) {
    warn("support: grant email not sent", {
      event,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (!g.tenantId) return;
  try {
    const n = grantNotice(event, locale, opts.operatorName ?? null, at);
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "account",
            kind: "support_access",
            dedupeKey: key,
            recipientUserId: g.grantorUserId,
            athleteId: null,
            title: n.title,
            body: n.body,
            data: { grantId: g.id, event },
          },
        ],
      },
      { authData: authAs({ tenantID: g.tenantId, name: "Academorix support" }) },
    );
  } catch (e) {
    warn("support: grant in-app notice not delivered", {
      event,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
