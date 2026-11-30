import { fromPublicId } from "@academorix/db";
import { emailLocale, renderEmail } from "@academorix/emails";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { notifications, tenancy } from "~encore/clients";

import {
  erasureCertificateIssued,
  type ErasureCertificateIssuedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import type { DeletionContact } from "../../account/services/account-deletion-mail.service";
import { db } from "../../../infra/database";

/*
 * The certificate of erasure email (ACA-854): once an erased academy's certificate exists, the
 * owner recorded at closing gets a seven-day signed link to it (never an attachment), at their
 * own address, read here so the address never leaves identity. Account mail from Academorix
 * (`academy: null`): the academy's own branding was erased with it. An anonymised address is
 * never mailed. The send is deduped per academy; a lookup failure throws so Pub/Sub retries,
 * a provider refusal is logged (status only).
 */

const firstName = (name: string) => name.trim().split(/\s+/)[0] || null;

export async function onErasureCertificateIssued(m: ErasureCertificateIssuedV1): Promise<boolean> {
  if (m.version !== 1) return false;
  const to = await db.queryRow<DeletionContact>`
    SELECT email, name, locale FROM "user" WHERE id = ${fromPublicId("user", m.ownerUserId)}`;
  if (!to?.email || to.email.endsWith("@invalid.academorix.com")) return false;
  const link = await tenancy.certificateLinkForOwner({
    tenantId: m.tenantId,
    ownerUserId: m.ownerUserId,
  });
  const mail = await renderEmail("event-notice", {
    academy: null,
    kind: "erasure_certificate_issued",
    recipientFirstName: firstName(to.name),
    url: link.url,
    detail: m.keptUntil.slice(0, 10),
    locale: emailLocale(to.locale),
  });
  const r = await notifications.sendTransactionalEmail({
    to: to.email,
    ...mail,
    idempotencyKey: `erasure-certificate:${m.tenantId}`,
  });
  // The status only, never the address. The console download stays for the owner.
  if (r.status !== "sent") warn("erasure certificate email not sent", { status: r.status });
  return r.status === "sent";
}

export const _erasureCertificateMail = new Subscription(
  erasureCertificateIssued,
  "identity-erasure-certificate-mail",
  {
    handler: async (m) => {
      await onErasureCertificateIssued(m);
    },
  },
);
