import {
  ctaLabelFor,
  emptyAudience,
  IN_APP_FORMATS,
  IN_APP_LIMITS,
  inAppActive,
  inAppCopyFor,
  personalise,
  preferenceLine,
  withoutPlaceholders,
  type InAppFormat,
  type InAppSpec,
  type MarketingContent,
  type MarketingLocale,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { notifications, tenancy } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, hitIp } from "#lib/rate-limit";
import { resolveRecipients, type Recipient } from "../../campaigns/services/audiences.service";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import {
  academyName,
  CAMPAIGN_COLUMNS,
  loadCampaign,
  toCampaign,
  type CampaignRecord,
} from "../../campaigns/services/campaigns.service";
import { effectiveFor } from "../../consent/services/consent.service";
import { gate } from "../functions/gate.function";
import { getOrm } from "../../../database/orm";
import { inTenant, me, namesOf, type Caller } from "../../campaigns/services/shared.service";
import { siteOpenTo } from "../../site/services/site-visibility-gate.service";
import { tid } from "../../campaigns/services/tenant-sql.service";
import type {
  InAppCampaignsWire,
  InAppResultsWire,
  MyInAppMessageWire,
  PublicWebsiteBarWire,
} from "../functions/wire.function";

/*
 * In-app messages (row R1-100, ACA-899). A campaign with an `in_app` spec takes one of four
 * formats; this file serves the reads and the engagement marks around them:
 *
 *   GET  /me/marketing/in-app                       the signed-in member's active banner / pop-up
 *   POST /me/marketing/in-app/:sendId/events        seen · clicked · dismissed, on the member's own send
 *   GET  /marketing/in-app                          staff: in-app campaigns and counts per format
 *   GET  /marketing/campaigns/:campaignId/in-app-results   staff: counts only, never a person
 *   GET  /sites/bar?host&locale                     PUBLIC: the academy website's live bar
 *
 * A member sees a message only while they are a guardian or adult athlete here (people's
 * recipient rule: never a minor), without a CRM blocker, with an in-app opt-in in BOTH consent
 * layers (this ledger and notifications' read model), re-checked at every read. The copy is
 * personalised with the member's own first name, the academy and team only (the allow-list):
 * never a child's name. The website bar is public: the academy's own words, no field, no person.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Formats the member's app draws (an inbox card lives in the notification inbox). */
const DRAWN: readonly InAppFormat[] = ["banner", "popup"];
const EVENTS = ["seen", "clicked", "dismissed"] as const;
type InAppEvent = (typeof EVENTS)[number];

/** Per member: engagement marks (an app shows a banner on every Home visit). */
const EVENT_LIMIT = { bucket: "in-app-event", max: 240, windowMs: 3_600_000 };
/** Per IP: the website bar (public, like `/sites/resolve`). */
const BAR_IP = { bucket: "site-bar-ip", max: 600, windowMs: 600_000 };

const localeOf = (l: string | null | undefined): MarketingLocale =>
  l === "ar" || l === "ru" ? l : "en";

const iso = (v: Date | null | undefined) => (v ? new Date(v).toISOString() : null);

/** Showing now: sent (or sending) and inside its window. */
export const inAppLive = (c: Pick<CampaignRecord, "state" | "inApp">, now: Date) =>
  !!c.inApp && (c.state === "sending" || c.state === "sent") && inAppActive(c.inApp, now);

/**
 * The caller as a marketing recipient right now, or null: a guardian or adult athlete of this
 * academy, no CRM blocker, an in-app opt-in in the ledger AND in notifications' layer. Fails
 * closed: if notifications can't answer, nothing is shown.
 */
async function eligibleRecipient(a: Caller, em: EntityManager): Promise<Recipient | null> {
  const [r] = await resolveRecipients({ ...emptyAudience(), userIds: [a.userID] }, a);
  if (!r || r.blocker) return null;
  const ledger = (await effectiveFor(em, [a.userID])).get(a.userID);
  if (ledger?.in_app !== "opt_in") return null;
  try {
    const layer = await notifications.myMarketingConsentLayer();
    if (!layer.optedIn.includes("in_app")) return null;
  } catch {
    return null;
  }
  return r;
}

interface CandidateRow {
  id: string;
  content: MarketingContent;
  in_app: InAppSpec;
}

/** The member's copy: their language, their own first name, the academy and team only. */
export function renderInApp(
  content: MarketingContent,
  spec: InAppSpec,
  locale: MarketingLocale,
  values: { first_name: string; academy_name: string; team_name: string | null },
): Pick<MyInAppMessageWire, "title" | "body" | "cta" | "footnote"> {
  const copy = inAppCopyFor(content, locale) ?? { body: "" };
  const v = { ...values, team_name: values.team_name ?? "" };
  return {
    title: personalise(copy.title ?? "", v)
      .trim()
      .slice(0, IN_APP_LIMITS.title),
    body: personalise(copy.body ?? "", v).trim(),
    cta: spec.cta ? { label: ctaLabelFor(spec.cta, locale), url: spec.cta.url } : null,
    footnote: preferenceLine(locale),
  };
}

/** `GET /me/marketing/in-app?format=` — the member's newest active banner or pop-up, or null. */
export const myInAppMessage = api(
  { expose: true, auth: true, method: "GET", path: "/me/marketing/in-app", sensitive: true },
  async (req: { format?: Query<"format"> }): Promise<{ message: MyInAppMessageWire | null }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      if (req.format && !DRAWN.includes(req.format as InAppFormat))
        throw coded.invalidArgument("marketing_in_app_unknown_format", "format is banner or popup");
      const formats = req.format ? [req.format] : DRAWN;
      return inTenant(a, async (em) => {
        const rows = await em.execute<CandidateRow[]>(
          `SELECT s.id::text AS id, c.content, c.in_app
             FROM sends s JOIN campaigns c ON c.id = s.campaign_id AND c.tenant_id = s.tenant_id
            WHERE s.tenant_id = ?::uuid AND s.user_id = ? AND s.channel = 'in_app'
              AND s.status = 'delivered' AND s.dismissed_at IS NULL
              AND c.state IN ('sending','sent') AND c.in_app IS NOT NULL
              AND c.in_app->>'format' = ANY(?::text[])
            ORDER BY s.sent_at DESC NULLS LAST, s.id DESC LIMIT 20`,
          [tid(em), fromPublicId("user", a.userID), `{${formats.join(",")}}`],
        );
        const now = new Date();
        const pick = rows.find((r) => inAppActive(r.in_app, now));
        if (!pick) return { message: null };
        // Consent and the recipient rule are re-checked at every read (an opt-out hides it at once).
        const who = await eligibleRecipient(a, em);
        if (!who) return { message: null };
        const text = renderInApp(pick.content, pick.in_app, who.locale, {
          first_name: who.firstName,
          academy_name: await academyName(a.tenantID),
          team_name: who.teamName,
        });
        return {
          message: {
            sendId: toPublicId("marketingSend", pick.id),
            format: pick.in_app.format,
            ...text,
            dismissible: pick.in_app.format === "popup" || pick.in_app.dismissible === true,
            locale: who.locale,
            endsAt: pick.in_app.endsAt,
          },
        };
      });
    }),
);

interface InAppEventInputWire extends Idem {
  sendId: string;
  /** seen | clicked | dismissed */
  kind: string;
}

/**
 * `POST /me/marketing/in-app/:sendId/events` — the member's app marks its own message: `seen`
 * counts an impression (first one = opened), `clicked` the button, `dismissed` hides it for good.
 * Only the caller's own send; anyone else's is not found. Counts and times only.
 */
export const recordInAppEvent = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/me/marketing/in-app/:sendId/events",
  },
  async (req: InAppEventInputWire): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      if (!(EVENTS as readonly string[]).includes(req.kind))
        throw coded.invalidArgument(
          "marketing_in_app_unknown_event",
          "kind is seen, clicked or dismissed",
        );
      const kind = req.kind as InAppEvent;
      let sendUuid: string;
      try {
        sendUuid = fromPublicId("marketingSend", req.sendId);
      } catch {
        throw coded.notFound("marketing_in_app_not_found", "message not found");
      }
      await hit(sendLimits, EVENT_LIMIT, `${a.tenantID}:${a.userID}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "inAppEvent",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const [row] = await em.execute<
              { format: string | null; dismissible: boolean | null }[]
            >(
              `SELECT c.in_app->>'format' AS format, (c.in_app->>'dismissible')::boolean AS dismissible
                 FROM sends s JOIN campaigns c ON c.id = s.campaign_id AND c.tenant_id = s.tenant_id
                WHERE s.id = ? AND s.tenant_id = ?::uuid AND s.user_id = ? AND s.channel = 'in_app'
                  AND c.in_app IS NOT NULL`,
              [sendUuid, tid(em), fromPublicId("user", a.userID)],
            );
            if (!row) throw coded.notFound("marketing_in_app_not_found", "message not found");
            if (kind === "dismissed" && row.format === "banner" && row.dismissible === false)
              throw coded.failedPrecondition(
                "marketing_in_app_not_dismissible",
                "This message can't be closed",
              );
            const set =
              kind === "seen"
                ? "impressions = LEAST(impressions + 1, 10000), opened_at = COALESCE(opened_at, now())"
                : kind === "clicked"
                  ? "clicked_at = COALESCE(clicked_at, now()), opened_at = COALESCE(opened_at, now())"
                  : "dismissed_at = COALESCE(dismissed_at, now())";
            await em.execute(
              `UPDATE sends SET ${set}, updated_at = now()
                WHERE id = ? AND tenant_id = ?::uuid AND user_id = ?`,
              [sendUuid, tid(em), fromPublicId("user", a.userID)],
            );
            return { recorded: true };
          }),
      );
    }),
);

// --- staff ---------------------------------------------------------------------------------------

/** `GET /marketing/in-app` — in-app campaigns (newest 200) and live / scheduled / draft per format. */
export const inAppCampaigns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/in-app" },
  async (): Promise<InAppCampaignsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.view", null);
      return inTenant(a, async (em) => {
        const rows = (
          await em.execute<Parameters<typeof toCampaign>[0][]>(
            `SELECT ${CAMPAIGN_COLUMNS} FROM campaigns
              WHERE tenant_id = ?::uuid AND in_app IS NOT NULL
              ORDER BY created_at DESC, id DESC LIMIT 200`,
            [tid(em)],
          )
        ).map(toCampaign);
        const names = await namesOf(rows.map((r) => r.createdBy));
        const now = new Date();
        const items = rows.map((c) => ({
          id: c.id,
          name: c.name,
          format: c.inApp!.format,
          state: c.state,
          live: inAppLive(c, now),
          startsAt: c.inApp!.startsAt,
          endsAt: c.inApp!.endsAt,
          recipients: c.recipients,
          createdByName: names.get(c.createdBy) ?? "A member",
          createdAt: c.createdAt.toISOString(),
        }));
        return {
          formats: IN_APP_FORMATS.map((format) => {
            const of = items.filter((i) => i.format === format);
            return {
              format,
              live: of.filter((i) => i.live).length,
              scheduled: of.filter(
                (i) => i.state === "scheduled" || i.state === "awaiting_approval",
              ).length,
              drafts: of.filter((i) => i.state === "draft").length,
            };
          }),
          items,
        };
      });
    }),
);

/**
 * `GET /marketing/campaigns/:campaignId/in-app-results` — counts only (delivered, seen,
 * impressions, clicks, dismissals). A website bar counts no visitor: nobody is tracked.
 */
export const inAppResults = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/campaigns/:campaignId/in-app-results",
  },
  async ({ campaignId }: { campaignId: string }): Promise<InAppResultsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.view", null);
      return inTenant(a, async (em) => {
        let c: CampaignRecord | null = null;
        try {
          c = await loadCampaign(em, campaignId);
        } catch {
          c = null; // a malformed / foreign id is simply not found
        }
        if (!c?.inApp) throw coded.notFound("marketing_campaign_not_found", "campaign not found");
        const [n] = await em.execute<
          {
            recipients: number;
            delivered: number;
            skipped: number;
            seen: number;
            impressions: number;
            clicked: number;
            dismissed: number;
          }[]
        >(
          `SELECT count(DISTINCT user_id)::int AS recipients,
                  count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
                  count(*) FILTER (WHERE status = 'skipped')::int AS skipped,
                  count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS seen,
                  COALESCE(sum(impressions), 0)::int AS impressions,
                  count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked,
                  count(*) FILTER (WHERE dismissed_at IS NOT NULL)::int AS dismissed
             FROM sends WHERE tenant_id = ?::uuid AND campaign_id = ? AND channel = 'in_app'`,
          [tid(em), fromPublicId("campaign", c.id)],
        );
        return {
          campaignId: c.id,
          format: c.inApp.format,
          state: c.state,
          live: inAppLive(c, new Date()),
          startsAt: c.inApp.startsAt,
          endsAt: c.inApp.endsAt,
          sentAt: iso(c.sentAt),
          recipients: n?.recipients ?? 0,
          delivered: n?.delivered ?? 0,
          skipped: n?.skipped ?? 0,
          seen: n?.seen ?? 0,
          impressions: n?.impressions ?? 0,
          clicked: n?.clicked ?? 0,
          dismissed: n?.dismissed ?? 0,
          countsVisitors: false,
          updatedAt: new Date().toISOString(),
        };
      });
    }),
);

// --- the academy website's bar (public) ----------------------------------------------------------

/**
 * `GET /sites/bar?host=&locale=` — PUBLIC on purpose, like `/sites/resolve`: the live website
 * bar of the academy the host resolves to (the tenant comes from that lookup, never the
 * request), in the asked language. Only the campaign's own words: no personalisation field is
 * ever filled, nobody is targeted, nothing about the visitor is read or stored. `bar` is null
 * when a live site shows nothing; a host that isn't an academy site is `not_found`. Rate-limited
 * per IP. It asks the site's visibility gate first, as every public read of the site does
 * (site-visibility-gate.ts): a site not open to this visitor (coming soon, maintenance, or
 * password without a valid access value, `X-Site-Access`) is `not_found` too, with the same
 * code and message as an unknown host, so a hidden site can't be told from one that isn't there.
 */
export const websiteBar = api(
  { expose: true, auth: false, method: "GET", path: "/sites/bar", sensitive: true },
  async (req: {
    host: Query<"host">;
    locale?: Query<"locale">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<{ bar: PublicWebsiteBarWire | null }> =>
    guard(async () => {
      await hitIp(sendLimits, BAR_IP);
      const host = (req.host ?? "").slice(0, 253);
      const academy = host ? (await tenancy.academyProfile({ siteHost: host })).academy : null;
      // A hidden site answers exactly what an unknown host answers: one error, one code, one message.
      if (!academy || !(await siteOpenTo(academy.id, req.siteAccess?.slice(0, 80)))) {
        throw coded.notFound("marketing_site_not_found", "site not found");
      }
      // The module gate (ACA-2583), from the academy's own answer: with `marketing` off nothing
      // is showing. The website asks on every page view, so this is an empty bar, not a refusal.
      if (!(await gate.moduleOnForAcademy("marketing", academy.id))) return { bar: null };
      const locale = localeOf(req.locale);
      const rows = await withTenant(await getOrm(), { tenantID: academy.id }, (em) =>
        em.execute<{ id: string; content: MarketingContent; in_app: InAppSpec }[]>(
          `SELECT c.id::text AS id, c.content, c.in_app FROM campaigns c
            WHERE c.tenant_id = ?::uuid AND c.state IN ('sending','sent')
              AND c.in_app->>'format' = 'website_bar'
              AND EXISTS (SELECT 1 FROM site_documents d
                           WHERE d.tenant_id = c.tenant_id AND d.published IS NOT NULL)
            ORDER BY COALESCE(c.sent_at, c.updated_at) DESC, c.id DESC LIMIT 20`,
          [tid(em)],
        ),
      );
      const now = new Date();
      const live = rows.find((r) => inAppActive(r.in_app, now));
      if (!live) return { bar: null };
      const copy = inAppCopyFor(live.content, locale);
      return {
        bar: {
          id: toPublicId("campaign", live.id),
          title: withoutPlaceholders(copy?.title ?? ""),
          body: withoutPlaceholders(copy?.body ?? ""),
          cta: live.in_app.cta
            ? { label: ctaLabelFor(live.in_app.cta, locale), url: live.in_app.cta.url }
            : null,
          dismissible: true,
          endsAt: live.in_app.endsAt,
          locale,
          dir: locale === "ar" ? "rtl" : "ltr",
        },
      };
    }),
);
