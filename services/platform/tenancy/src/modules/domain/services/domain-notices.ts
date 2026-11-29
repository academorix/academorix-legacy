import { createHash } from "node:crypto";

import { withGlobal } from "@academorix/db";
import { emailLocale, renderEmail, type EmailLocale } from "@academorix/emails";
import { warn } from "encore.dev/log";
import { iam, identity, notifications } from "~encore/clients";

import { envConfig } from "../../../../../../lib/env-config";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The mail about an academy's own domain (boards EditorDomain, EditorHubDomain): the DNS steps on
 * request ("Send these steps by email"), "it is live" once, and "needs attention" when a live
 * domain's daily check finds a problem. The template is `domain-status` (@academorix/emails).
 *
 * The mail carries public DNS entries only: no secret, no person's name. Recipients are members of
 * the academy named by their user ids (read from identity per send, never stored) or an address the
 * caller typed. A delivery problem is logged (kind, never an address) and never thrown: the change
 * is already made. One mail per `dedupe`, so a provider retry does not send twice.
 *
 * It imports no runtime value from domains.ts (which imports it): callers pass the facts.
 */

export type DomainMailKind = "steps" | "live" | "attention";

export interface DomainMailFacts {
  hostname: string;
  purpose: "console" | "website" | "hub";
  records: readonly { type: "TXT" | "CNAME"; name: string; value: string }[];
  /** Attention: what was found at the routing name. */
  found?: string | null;
  certificateProblem?: boolean;
  /** Attention: the day the domain stops opening if nothing changes. */
  opensUntil?: Date | null;
  freeAddress?: string | null;
}

export interface DomainMailTo {
  /** `usr_…` ids: their addresses are read from identity for this send. */
  userIds?: readonly string[];
  /** Addresses typed by the caller (already validated). */
  emails?: readonly string[];
}

const DUBAI = "Asia/Dubai";

/** `28 Nov 2026` in Dubai time, in the mail's language. */
export function noticeDay(d: Date, locale: EmailLocale): string {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en-GB", {
    dateStyle: "medium",
    timeZone: DUBAI,
  }).format(d);
}

/** Where the mail's button goes: the hub's website page, or Settings, Domains. */
export function manageUrl(purpose: DomainMailFacts["purpose"]): string {
  return new URL(
    purpose === "hub" ? "/website" : "/settings/domains",
    envConfig().consoleUrl,
  ).toString();
}

async function localeOf(tenantId: string): Promise<EmailLocale> {
  try {
    const t = await withGlobal(await getOrm(), (em) =>
      em.findOne(TenantRow, { id: tenantId as never }),
    );
    return emailLocale(t?.defaultLocale);
  } catch {
    return "en";
  }
}

async function addressesOf(to: DomainMailTo): Promise<string[]> {
  const out = new Set((to.emails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean));
  const ids = [...new Set(to.userIds ?? [])];
  if (ids.length) {
    try {
      const { users } = await identity.userDirectory({ userIds: ids });
      for (const u of users) if (u.email) out.add(u.email.trim().toLowerCase());
    } catch (e) {
      warn("tenancy: domain mail recipients not read", {
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return [...out];
}

/**
 * Send one domain mail. `dedupe` names this one fact ("live:<domain id>", "attention:<domain
 * id>:<day>"). Answers the addresses it went to (for the caller's masked reply); never throws.
 */
export async function mailDomainNotice(
  kind: DomainMailKind,
  tenantId: string,
  facts: DomainMailFacts,
  to: DomainMailTo,
  dedupe: string,
): Promise<string[]> {
  const sent: string[] = [];
  try {
    const locale = await localeOf(tenantId);
    const addresses = await addressesOf(to);
    for (const address of addresses) {
      const mail = await renderEmail("domain-status", {
        kind,
        hostname: facts.hostname,
        purpose: facts.purpose,
        records: facts.records,
        found: facts.found ?? null,
        certificateProblem: facts.certificateProblem === true,
        opensUntil: facts.opensUntil ? noticeDay(facts.opensUntil, locale) : null,
        freeAddress: facts.freeAddress ?? null,
        manageUrl: manageUrl(facts.purpose),
        locale,
      });
      try {
        const r = await notifications.sendTransactionalEmail({
          to: address,
          ...mail,
          idempotencyKey: createHash("sha256")
            .update(`domain-status:${dedupe}:${address}`)
            .digest("hex"),
        });
        // The endpoint answers a status for a provider refusal or a bounce instead of throwing: those
        // two never reached the person and are not reported to the caller (its "none sent" guard reads
        // this). "skipped" is a send left out on purpose (a demo-world address, no provider on a
        // developer's machine; a missing key in a cloud environment is "failed"): nobody is waiting
        // for it, so it counts as handled.
        if (r.status === "sent" || r.status === "skipped") sent.push(address);
        else
          warn("tenancy: domain mail not delivered", {
            kind,
            status: r.status,
            emailDomain: address.split("@")[1] ?? "",
          });
      } catch (e) {
        warn("tenancy: domain mail not delivered", {
          kind,
          emailDomain: address.split("@")[1] ?? "",
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
  } catch (e) {
    warn("tenancy: domain mail not made", {
      kind,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
  return sent;
}

/**
 * Who is told that a domain needs attention or was taken out of service: everyone who holds
 * `settings.tenant.edit` NOW (the member who added the domain may have left or lost the right),
 * plus the member who added it while they still hold it. Logs a warning when nobody is left.
 */
export async function domainNoticeRecipients(tenantId: string): Promise<string[]> {
  try {
    const r = await iam.permissionHolders(
      { permission: "settings.tenant.edit" },
      { authData: authAs({ tenantID: tenantId, name: "Domains" }) },
    );
    const ids = [...new Set(r.holders.map((h) => h.userId))];
    if (ids.length === 0)
      warn("tenancy: a custom domain needs attention and nobody holds settings.tenant.edit", {
        tenant: tenantId,
      });
    return ids;
  } catch (e) {
    warn("tenancy: the holders of settings.tenant.edit were not read for a domain notice", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
}

/** `s•••@example.com`: enough to recognise the address, not to learn it. */
export function maskAddress(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 1 ? "••••" : `${email[0]}•••${email.slice(at)}`;
}
