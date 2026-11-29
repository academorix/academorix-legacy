import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity, notifications } from "~encore/clients";

import { caller, tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { announce, recordChange } from "../../../../../../lib/realtime/changes";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { idempotencyStore } from "../../../infra/cache";
import { SupportTicketRow } from "../../../database/entities/entities";
import { helpLinks } from "../../help_desk/functions/help-links.function";
import { helpFor, helpPersonasOf } from "../../help_desk/services/help-topics.service";
import { getOrm } from "../../../database/orm";
import { refuseInsideSession, rootPathOf } from "../functions/policy";
import { supportSettings } from "../../support_chat/services/settings-read.service";
import type { HelpWire, SupportTicketWire } from "../functions/wire";

/*
 * In-app help (spec 046, Requirement 6):
 *
 *   GET  /support/help?route=&locale=   help topics for the route (Studio `helpTopic`, cached;
 *                                       ./help-topics.ts) for the caller's personas (from their
 *                                       grants), the Help Centre link and search
 *   POST /support/tickets               contact support → a Support Ticket, the support mailbox
 *                                       notified and the member copied by email
 *
 * A ticket stores what the member typed (free text; PII possible — AGENTS.md) plus surface,
 * route, category, app version and locale. A screenshot is a platform/files reference the member
 * chose to attach, never bytes; the apps warn before attaching one from a medical or
 * safeguarding route (6.4).
 */

export const TICKET_CATEGORIES = [
  "question",
  "problem",
  "billing",
  "account",
  "feature_request",
  "other",
] as const;

const SURFACES = ["console", "mobile"] as const;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;

export const help = api(
  { expose: true, auth: true, method: "GET", path: "/support/help" },
  async (req: { route?: Query<string>; locale?: Query<string> }): Promise<HelpWire> =>
    guard(async () => {
      const a = caller();
      const settings = await supportSettings(a.tenantID);
      const lang: "en" | "ar" | "ru" =
        req.locale === "ar" ? "ar" : req.locale === "ru" ? "ru" : "en";
      const route = (req.route ?? "/").slice(0, 512);
      // No Help Centre address (the default, ACA-2124): no links and no article list.
      const entries = settings.helpCentreUrl.trim()
        ? await helpFor(route, lang, helpPersonasOf(a.grants))
        : [];
      return helpLinks(settings.helpCentreUrl, lang, route, entries);
    }),
);

interface CreateTicketRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  surface: string;
  route: string;
  category: string;
  message: string;
  appVersion: string;
  locale: string;
  /** A platform/files id (`fil_…`) the member attached; omitted = no screenshot. */
  screenshotRef?: string | null;
}

export const createTicket = api(
  { expose: true, auth: true, method: "POST", path: "/support/tickets" },
  async (req: CreateTicketRequest): Promise<SupportTicketWire> =>
    guard(async () => {
      const a = tenantCaller();
      refuseInsideSession(a);
      if (!(SURFACES as readonly string[]).includes(req.surface))
        throw coded.invalidArgument(
          "support_surface_must_be_console_or_mobile",
          "surface must be console or mobile",
        );
      if (!(TICKET_CATEGORIES as readonly string[]).includes(req.category))
        throw coded.invalidArgument("support_unknown_category", "unknown category");
      const message = (req.message ?? "").trim();
      if (message.length < MESSAGE_MIN || message.length > MESSAGE_MAX)
        throw coded.invalidArgument(
          "support_message_must_be_characters",
          `message must be ${MESSAGE_MIN}–${MESSAGE_MAX} characters`,
        );
      if (req.screenshotRef && !/^fil_[0-9a-z]{26}$/.test(req.screenshotRef))
        throw coded.invalidArgument(
          "support_screenshot_must_be_uploaded_file",
          "screenshot must be an uploaded file",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `createTicket:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const id = newPublicId("supportTicket");
          const now = new Date();
          const route = req.route.split("?")[0]!.slice(0, 512);
          await withTenant(await getOrm(), a, async (em) => {
            em.create(SupportTicketRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              userId: a.userID as never,
              surface: req.surface,
              route,
              category: req.category,
              message,
              screenshotRef: req.screenshotRef ?? null,
              appVersion: req.appVersion.slice(0, 64),
              locale: req.locale.slice(0, 16),
              status: "open",
              createdAt: now,
              updatedAt: now,
              assigneeUserId: null,
              closedAt: null,
            });
            await em.flush();
          });
          const scopePath = rootPathOf(a.grantedPaths) ?? "";
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, scopePath, "support_ticket", id, "create"),
            ),
          );
          await notifyTicket({
            id,
            tenantId: a.tenantID,
            userId: a.userID,
            route,
            category: req.category,
            surface: req.surface,
            appVersion: req.appVersion,
            locale: req.locale,
            message,
            screenshot: !!req.screenshotRef,
          });
          return { id, createdAt: now.toISOString(), status: "open" };
        },
      );
    }),
);

/** The support mailbox gets the ticket; the member gets a copy with its id (criterion 6.5). */
async function notifyTicket(t: {
  id: string;
  tenantId: string;
  userId: string;
  route: string;
  category: string;
  surface: string;
  appVersion: string;
  locale: string;
  message: string;
  screenshot: boolean;
}): Promise<void> {
  const settings = await supportSettings(t.tenantId);
  const lines = [
    `Ticket ${t.id}`,
    `Academy ${t.tenantId} · user ${t.userId}`,
    `${t.surface} ${t.appVersion} · ${t.locale} · ${t.route}`,
    `Category: ${t.category}${t.screenshot ? " · screenshot attached" : ""}`,
    "",
    t.message,
  ];
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  try {
    await notifications.sendTransactionalEmail({
      to: settings.mailbox,
      subject: `[${t.category}] Support ticket ${t.id}`,
      text: lines.join("\n"),
      html: lines.map((l) => `<p>${esc(l)}</p>`).join(""),
      idempotencyKey: `support-ticket:${t.id}:mailbox`,
    });
  } catch (e) {
    warn("support: ticket not sent to the mailbox", {
      ticket: t.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  try {
    const { contacts } = await identity.supportContacts({ userIds: [t.userId] });
    const c = contacts[0];
    if (!c) return;
    const loc = c.locale === "ar" ? "ar" : c.locale === "ru" ? "ru" : "en";
    const subject =
      loc === "ar"
        ? `استلمنا طلب الدعم ${t.id}`
        : loc === "ru"
          ? `Мы получили ваш запрос в поддержку ${t.id}`
          : `We received your support request ${t.id}`;
    const body =
      loc === "ar"
        ? `شكراً لتواصلك. رقم طلبك ${t.id}. سنرد عليك عبر البريد الإلكتروني.`
        : loc === "ru"
          ? `Спасибо за обращение. Номер вашего запроса ${t.id}. Мы ответим по электронной почте.`
          : `Thanks for getting in touch. Your request number is ${t.id}. We'll reply by email.`;
    await notifications.sendTransactionalEmail({
      to: c.email,
      subject,
      text: `${body}\n\n${t.message}`,
      html: `<p>${esc(body)}</p><blockquote>${esc(t.message)}</blockquote>`,
      idempotencyKey: `support-ticket:${t.id}:copy`,
    });
  } catch (e) {
    warn("support: ticket copy not sent", {
      ticket: t.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
