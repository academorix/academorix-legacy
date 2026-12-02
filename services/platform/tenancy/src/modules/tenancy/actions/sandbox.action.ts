import { workspaceSlugProblem, WORKSPACE_SLUG_MAX } from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import type { TenantThemeInput } from "@academorix/theming";
import { api, type Header } from "encore.dev/api";
import { commerce, iam, identity, settings } from "~encore/clients";

import type { AuditFieldChangeV1 } from "../../../../../audit/src/infra/topics";
import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { authAs, grant } from "#lib/synthetic-auth";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { ScopeConfigRow, TenantRow, type Tenant } from "../../../database/entities/entities";
import { tenantUpdated } from "../../../infra/topics";
import { provisionTenant } from "./internal.action";
import { getOrm } from "../../../database/orm";
import { brandingEntitled, storedTheme, themeWire } from "../../theme/actions/theme.action";
import { readStoredTheme, writeStoredTheme } from "../../theme/services/theme-store.service";
import { loadConfig, tenantById } from "../services/tree.service";

/*
 * Sandbox academy (row 20.28; owner answer 2026-10-17 "Environments"): a live academy may have
 * one sandbox to try things in — a separate tenant (its own id, so RLS keeps it apart) in the
 * same account, created on demand. It never holds a plan row (no billing, no trial sweep), its
 * online payments run on Stripe TEST mode (commerce/stripe.ts `paymentProviderFor`), and its notifications leave the inbox only for staff
 * (notifications/core.ts). The console shows a "Sandbox" banner while you are in one.
 *
 *   GET  /tenancy/sandbox                any member: is this a sandbox, and which is its pair
 *   POST /tenancy/sandbox                `settings.tenant.edit` on a live academy: create (or
 *                                        return) its sandbox; the caller becomes its owner
 *   POST /tenancy/sandbox/copy-to-live   `settings.tenant.edit` on the live academy: copy the
 *                                        sandbox's branding, sports, level labels, settings values
 *                                        (public keys only: never secrets or provider credentials)
 *                                        and plan / price-list definitions to live — never people,
 *                                        invoices, payments, subscriptions or uploaded files
 *
 * Both writes run from the LIVE academy, so the caller's live grants decide; the sandbox is
 * found through the registry (`tenants.sandbox_of`), never from input.
 */

export interface SandboxAcademyWire {
  tenantId: string;
  name: string;
  slug: string;
}

export interface SandboxStatusWire {
  /** The active academy is a sandbox. */
  isSandbox: boolean;
  /** In a sandbox: the live academy it belongs to. */
  live: SandboxAcademyWire | null;
  /** In a live academy: its sandbox, once created. */
  sandbox: SandboxAcademyWire | null;
  /** The caller may create the sandbox and copy its settings to live. */
  canManage: boolean;
}

export type SandboxCopiedPart = "branding" | "sports" | "levelLabels" | "settings" | "plans";

export interface CopyToLiveWire {
  copied: SandboxCopiedPart[];
  /** Branding is left out when the live academy's plan doesn't include it. */
  skipped: SandboxCopiedPart[];
  /** Settings keys written to live (a key the caller can't set, or already equal, is not counted). */
  settingsCopied: number;
  /** Settings keys left out because the caller can't set them on live (plan gate, lock, permission). */
  settingsSkipped: number;
  /** Catalogue definitions created on live; offers live already had are left as they are. */
  plansCopied: number;
  packsCopied: number;
  priceVersionsCopied: number;
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? null;
const academyWire = (t: Tenant): SandboxAcademyWire => ({
  tenantId: t.id,
  name: t.name,
  slug: t.slug,
});

/**
 * The sandbox's workspace slug: `<live>-sandbox`, cut to the slug limit; `attempt` > 0 adds a
 * number when that is taken. Null when no valid slug comes out.
 */
export function sandboxSlug(liveSlug: string, attempt = 0): string | null {
  const suffix = attempt > 0 ? `-sandbox-${attempt + 1}` : "-sandbox";
  const base = liveSlug.slice(0, WORKSPACE_SLUG_MAX - suffix.length).replace(/-+$/, "");
  const slug = `${base}${suffix}`;
  // `-sandbox` is reserved for exactly this (ADR 0014 §2): only the format can disqualify it.
  return workspaceSlugProblem(slug) === "invalid" ? null : slug;
}

/**
 * The theme live gets from the sandbox. An uploaded logo (`fil_…`) belongs to the sandbox's
 * files and live can't read it, so live keeps its own logo there; a URL logo is copied.
 */
export function themeForLive(
  sandbox: TenantThemeInput | null,
  live: TenantThemeInput | null,
): TenantThemeInput | null {
  if (!sandbox) return null;
  const pick = (s: string | null, l: string | null | undefined) =>
    s?.startsWith("fil_") ? (l ?? null) : s;
  return {
    ...sandbox,
    logo: {
      light: pick(sandbox.logo.light, live?.logo.light),
      dark: pick(sandbox.logo.dark, live?.logo.dark),
    },
    favicon: pick(sandbox.favicon, live?.favicon),
  };
}

async function sandboxOf(liveId: string): Promise<Tenant | null> {
  return withGlobal(await getOrm(), (em) => em.findOne(TenantRow, { sandboxOf: liveId as never }));
}

/** The caller's academy, refused when it is itself a sandbox. */
async function liveAcademy(a: AuthData & { tenantID: string }): Promise<Tenant> {
  const t = await withGlobal(await getOrm(), (em) => tenantById(em, a.tenantID));
  if (t.sandboxOf)
    throw coded.failedPrecondition(
      "tenancy_switch_to_live_academy_first",
      "switch to the live academy first",
    );
  return t;
}

/** `GET /tenancy/sandbox` */
export const sandboxStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/sandbox" },
  async (): Promise<SandboxStatusWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const t = await withGlobal(orm, (em) => tenantById(em, a.tenantID));
      if (t.sandboxOf) {
        const live = await withGlobal(orm, (em) =>
          em.findOne(TenantRow, { id: t.sandboxOf as never }),
        );
        return {
          isSandbox: true,
          live: live ? academyWire(live) : null,
          sandbox: null,
          canManage: false,
        };
      }
      const canManage = can(a, "settings.tenant.edit", rootOf(a));
      const sandbox = canManage ? await sandboxOf(t.id) : null;
      return {
        isSandbox: false,
        live: null,
        sandbox: sandbox ? academyWire(sandbox) : null,
        canManage,
      };
    }),
);

/** `POST /tenancy/sandbox` — create the live academy's sandbox, or return the one it has. */
export const createSandbox = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/sandbox" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<SandboxAcademyWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createSandbox",
          key: req.idempotencyKey,
        },
        async () => {
          const live = await liveAcademy(a);
          const existing = await sandboxOf(live.id);
          if (existing) return academyWire(existing);
          const created = await provisionSandbox(a, live);
          await recordAudit(a, a.tenantID, {
            action: "sandbox.created",
            scopePath: rootOf(a) ?? "root",
            target: { type: "settings", id: created.tenantId, label: created.name },
            idempotencyKey: req.idempotencyKey,
          });
          return created;
        },
      );
    }),
);

async function provisionSandbox(
  a: AuthData & { tenantID: string },
  live: Tenant,
): Promise<SandboxAcademyWire> {
  const orm = await getOrm();
  const config = await withTenant(orm, a, (em) => loadConfig(em));
  const name = `${live.name} (Sandbox)`;
  let t: Awaited<ReturnType<typeof provisionTenant>> | null = null;
  let slug = "";
  for (let attempt = 0; !t && attempt < 5; attempt++) {
    slug = sandboxSlug(live.slug, attempt) ?? "";
    if (!slug) break;
    try {
      t = await provisionTenant({
        accountId: live.accountId,
        accountName: name,
        slug,
        name,
        businessType: live.businessType,
        brandColor: live.brandColor,
        reportingCurrency: live.reportingCurrency,
        sports: live.sports,
        // Online payments follow live's flag; a sandbox charges on Stripe test mode only.
        flags: { ...live.flags },
        scopeConfig: config,
        country: live.country ?? null,
        defaultLocale: live.defaultLocale ?? null,
        sandboxOf: live.id,
      });
    } catch (e) {
      // A sandbox raced in (the one-per-academy index refused ours): return it.
      const raced = await sandboxOf(live.id);
      if (raced) return academyWire(raced);
      // The slug is taken: try the next one.
      if ((e as { code?: string })?.code === "already_exists") continue;
      throw e;
    }
  }
  if (!t)
    throw coded.failedPrecondition(
      "tenancy_could_not_find_free_address",
      "couldn't find a free address for the sandbox",
    );

  // Branding as live has it (uploaded logos stay with live's files).
  const liveTheme = storedTheme(await readStoredTheme(live.id, live.theme));
  const sandboxTheme = themeForLive(liveTheme, null);
  await writeStoredTheme(
    t.tenantId,
    sandboxTheme ? { version: 1, ...sandboxTheme } : null,
    a.userID,
  );
  await withTenant(orm, { tenantID: t.tenantId }, async (em) => {
    const row = await tenantById(em, t.tenantId);
    row.logoUrl = live.logoUrl?.startsWith("http") ? live.logoUrl : null;
    await em.flush();
  });

  // The caller owns the sandbox (membership + founder grant), bound by the server.
  const owner = authAs({
    tenantID: t.tenantId,
    userID: a.userID,
    // No `name`: a member's name never rides in AuthData (ACA-2952); callerName reads it.
    grants: [grant("owner", t.rootPath)],
  });
  owner.personID = a.personID;
  await identity.addMembership({
    userId: a.userID,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.grantFounder({ authData: owner });
  return { tenantId: t.tenantId, name, slug };
}

/** `POST /tenancy/sandbox/copy-to-live` — the sandbox's settings onto the live academy. */
export const copySandboxToLive = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/sandbox/copy-to-live",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<CopyToLiveWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "copySandboxToLive",
          key: req.idempotencyKey,
        },
        () => copyToLive(a, req.idempotencyKey),
      );
    }),
);

async function copyToLive(
  a: AuthData & { tenantID: string },
  idempotencyKey: string,
): Promise<CopyToLiveWire> {
  await liveAcademy(a);
  const sandbox = await sandboxOf(a.tenantID);
  if (!sandbox)
    throw coded.notFound("tenancy_this_academy_has_no_sandbox", "this academy has no sandbox");
  const orm = await getOrm();
  const labels = await withTenant(
    orm,
    { tenantID: sandbox.id },
    async (em) => (await em.findOne(ScopeConfigRow, {}))?.labels ?? null,
  );

  const copied: SandboxCopiedPart[] = ["sports"];
  const skipped: SandboxCopiedPart[] = [];
  const changes = await withTenant(orm, a, async (em) => {
    const live = await tenantById(em, a.tenantID);
    const liveTheme = await readStoredTheme(a.tenantID, live.theme);
    const sandboxStored = await readStoredTheme(sandbox.id, sandbox.theme);
    const before = {
      theme: themeWire(liveTheme),
      brandColor: live.brandColor,
      sports: live.sports,
    };
    const theme = themeForLive(storedTheme(sandboxStored), storedTheme(liveTheme));
    let after = liveTheme;
    if (!theme || (await brandingEntitled(em))) {
      after = theme ? { version: 1, ...theme } : null;
      await writeStoredTheme(a.tenantID, after as Record<string, unknown> | null, a.userID);
      live.brandColor = sandbox.brandColor;
      copied.unshift("branding");
    } else skipped.push("branding");
    live.sports = sandbox.sports;
    if (labels) {
      const cfg = await em.findOne(ScopeConfigRow, {});
      if (cfg) {
        cfg.labels = labels;
        cfg.updatedAt = new Date();
        copied.push("levelLabels");
      }
    }
    await em.flush();
    return [
      { field: "theme", before: before.theme, after: themeWire(after), class: "public" },
      { field: "brandColor", before: before.brandColor, after: live.brandColor, class: "public" },
      { field: "sports", before: before.sports, after: live.sports, class: "public" },
    ] satisfies AuditFieldChangeV1[];
  });

  // Settings values and the plan / price list: each is idempotent by itself, so a retry after a
  // failure here finishes the rest. Both run as the caller on the live academy (its grants decide).
  const values = await settings.copyTenantValuesInternal({
    sourceTenantId: sandbox.id,
    idempotencyKey: `${idempotencyKey}:settings`,
  });
  if (values.copied.length > 0) copied.push("settings");
  else skipped.push("settings");
  const catalogue = await commerce.copyCatalogueFromSandbox({
    sourceTenantId: sandbox.id,
    idempotencyKey: `${idempotencyKey}:catalogue`,
  });
  if (catalogue.plans + catalogue.packs > 0) copied.push("plans");
  else skipped.push("plans");

  await recordAudit(a, a.tenantID, {
    action: "sandbox.copied_to_live",
    scopePath: rootOf(a) ?? "root",
    target: { type: "settings", id: a.tenantID, label: "Sandbox → live" },
    changes: [
      ...changes,
      { field: "settings", before: null, after: values.copied.length, class: "public" },
      { field: "plans", before: null, after: catalogue.plans + catalogue.packs, class: "public" },
    ],
    idempotencyKey,
  });
  await tenantUpdated.publish({
    version: 1,
    tenantId: a.tenantID,
    fields: ["theme", "sports", "scopeConfig"],
    occurredAt: new Date().toISOString(),
  });
  return {
    copied,
    skipped,
    settingsCopied: values.copied.length,
    settingsSkipped: values.skipped.length,
    plansCopied: catalogue.plans,
    packsCopied: catalogue.packs,
    priceVersionsCopied: catalogue.priceVersions,
  };
}
