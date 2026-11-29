import { toPublicId, withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { documents, notifications, people, safety, tenancy } from "~encore/clients";

import { openDevSeedAllowed } from "../../../../../lib/seed/policy";
import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import { authAs, grant } from "../../../../../lib/synthetic-auth";
import { knownTenants } from "../../modules/notifications/services/core";
import { AnnouncementRow } from "../entities/entities";
import { getOrm } from "../orm";
import { coded } from "../../../../../lib/errors";

/*
 * `POST /dev/seed-ops` — open, local / development only (not_found elsewhere, staging included);
 * `seedOpsDemo` — the same, private, for the demo-world run (tenancy/demo-run.ts). After
 * `/dev/seed`, give every seeded academy a little operations history so the console's
 * notification / safety / documents screens and the contract recordings have rows: a pinned
 * announcement (sent) and a scheduled one, a document record near expiry, a consent form sent
 * for signature, and an authorised pickup person. Idempotent: an academy that already has an
 * announcement is left alone. Every write goes through the real endpoints (their permissions,
 * events, notifications and audit). No real person's data: names are invented.
 */

const DAY = 86_400_000;
const key = (t: string, what: string) => `seed-ops-${t.slice(4, 30)}-${what}`;
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function seedTenant(tenantId: string): Promise<boolean> {
  const orm = await getOrm();
  const state = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    announcements: await em.count(AnnouncementRow, {}),
    links: await em.execute<{ athlete_id: string; user_id: string }[]>(
      `SELECT athlete_id::text AS athlete_id, user_id::text AS user_id FROM guardian_links
        ORDER BY updated_at LIMIT 20`,
    ),
  }));
  if (state.announcements > 0 || state.links.length === 0) return false;
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: tenantId }) });
  const owner = { authData: authAs({ tenantID: tenantId, grants: [grant("owner", root.path)] }) };
  const link = state.links[0]!;
  const athleteId = toPublicId("athlete", link.athlete_id);
  const guardianId = toPublicId("user", link.user_id);
  const guardian = {
    authData: authAs({
      tenantID: tenantId,
      userID: guardianId,
      grants: [grant("parent_guardian", root.path)],
      name: "Seed guardian",
    }),
  };
  const now = Date.now();

  await notifications.sendAnnouncement(
    {
      idempotencyKey: key(tenantId, "ann-welcome"),
      audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
      channels: ["in_app", "email"],
      title: "Welcome to the new season",
      body: "Training starts next week. Check the schedule in the app and RSVP for each session.",
      pinned: true,
      sendAt: null,
    },
    owner,
  );
  await notifications.sendAnnouncement(
    {
      idempotencyKey: key(tenantId, "ann-kit"),
      audience: { scopeIds: [], teamIds: [], personas: ["guardian", "coach"] },
      channels: ["in_app"],
      title: "Kit collection day",
      body: "Collect this season's kit from the front desk on Saturday morning.",
      pinned: false,
      sendAt: new Date(now + 5 * DAY).toISOString(),
    },
    owner,
  );

  // A record near expiry (people → document-changed → the documents queue).
  await people
    .addDocument(
      {
        athleteId,
        idempotencyKey: key(tenantId, "doc-passport"),
        type: "passport",
        label: null,
        number: "P0000001",
        issuedOn: isoDate(now - 700 * DAY),
        expiresOn: isoDate(now + 20 * DAY),
      },
      owner,
    )
    .catch((e) => warn("seed-ops: document skipped", { error: String(e) }));

  const template = await documents.saveDocumentTemplate(
    {
      idempotencyKey: key(tenantId, "tpl-photo"),
      kind: "consent",
      title: "Photo and video consent",
      body:
        "I agree that the academy may take photos and short videos of my child during sessions " +
        "and matches, and use them in the academy's own newsletters and social channels.",
      validForMonths: 12,
      requiredForRegistration: false,
    },
    owner,
  );
  await documents
    .sendForSignature(
      {
        idempotencyKey: key(tenantId, "sig-photo"),
        templateId: template.id,
        athleteIds: [athleteId],
        dueOn: isoDate(now + 14 * DAY),
      },
      owner,
    )
    .catch((e) => warn("seed-ops: signature request skipped", { error: String(e) }));

  await safety
    .savePickupPerson(
      {
        idempotencyKey: key(tenantId, "pickup-grandparent"),
        athleteId,
        name: "Aisha Rahman",
        relationship: "grandparent",
        phone: null,
        photoRef: null,
        validFrom: isoDate(now),
        validUntil: null,
        days: null,
      },
      guardian,
    )
    .catch((e) => warn("seed-ops: pickup person skipped", { error: String(e) }));
  return true;
}

async function seedOpsFor(tenants: readonly string[]): Promise<{ seeded: number }> {
  let seeded = 0;
  for (const t of tenants) {
    try {
      if (await seedTenant(t)) seeded++;
    } catch (e) {
      warn("seed-ops: academy skipped", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return { seeded };
}

export const seedOps = api(
  { expose: true, auth: false, method: "POST", path: "/dev/seed-ops" },
  async (): Promise<{ seeded: number }> => {
    // Open seed: local / development only (services/lib/seed/policy.ts); a 404 elsewhere.
    if (!openDevSeedAllowed(appMeta().environment))
      throw coded.notFound("notifications_not_found", "not found");
    return seedOpsFor(await knownTenants());
  },
);

/** Private: the demo-world run's operations step for the demo tenants it names. */
export const seedOpsDemo = api(
  { expose: false, method: "POST", path: "/internal/notifications/demo/seed-ops" },
  async (req: { tenantIds: string[] }): Promise<{ seeded: number }> => {
    assertDemoSeedAllowed();
    return seedOpsFor(req.tenantIds);
  },
);
