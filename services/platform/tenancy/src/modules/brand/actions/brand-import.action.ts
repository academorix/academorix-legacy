import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, type RateLimitRule } from "#lib/rate-limit";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import {
  brandDomain,
  brandProposal,
  type BrandImportProposal,
} from "../functions/brand-import-rule.function";
import { fetchBrandLogo } from "../functions/brand-logo.function";
import {
  brandLogoHop,
  brandProvider,
  BrandProviderError,
} from "../services/brand-provider.service";
import { brandImportCounters, idempotencyStore } from "../../../infra/cache";

/*
 * `POST /tenancy/branding/import-preview` (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 12):
 * an owner / admin (`settings.tenant.edit`) types the academy's public website and gets back a
 * PROPOSAL of its brand — name, logos, colours, fonts — read by the brand provider (context.dev).
 * Nothing is saved: the branding settings page applies what the person keeps through its own
 * hooks (that UI belongs to the branding page's owner and is not wired here).
 *
 * - Off unless the operator's `branding.import.contextDev` is on: off, the endpoint answers
 *   `not_found` exactly like a route that doesn't exist, and nothing is sent anywhere.
 * - The platform AI kill switch (`ai.engine`, trusted only when read from the flag store, so it
 *   fails closed) holds here too: context.dev is outside the UAE like the model providers, so the
 *   one per-environment switch stops both.
 * - Only the bare public domain goes to the provider (brand-import-rule.ts `brandDomain`);
 *   Academorix never fetches the website itself, so no address the person types is opened here.
 * - Every field the provider returns is re-checked (`brandProposal`); logos are https URLs on
 *   the provider's side (the branding page copies a kept logo into our own storage).
 * - 10 previews per academy per hour; `Idempotency-Key` replays; audited with the domain only.
 */

export const BRAND_IMPORT_FLAG = "branding.import.contextDev";
/** The platform AI kill switch (platform/ai `platformAiOn`). */
const AI_ENGINE_FLAG = "ai.engine";
export const BRAND_IMPORT_NOT_CONFIGURED = "Brand import isn't set up yet: set the brand by hand";
export const BRAND_IMPORT_FAILED =
  "We couldn't read that website's brand. Try again, or set the brand by hand";
export const BRAND_IMPORT_BAD_SITE = "Enter the academy's public website, like youracademy.com";

const RULE: RateLimitRule = { bucket: "brand-import", max: 10, windowMs: 60 * 60_000 };

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? null;

export type BrandImportPreviewWire = BrandImportProposal;

/** The operator's brand import flag AND the platform AI kill switch (store answers only). */
async function brandImportOn(): Promise<boolean> {
  const [importFlag, platform] = await Promise.all([
    config.capabilityFlag({ key: BRAND_IMPORT_FLAG }),
    config.capabilityFlag({ key: AI_ENGINE_FLAG }),
  ]);
  return importFlag.on && platform.on && platform.source === "store";
}

export const brandImportPreview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/branding/import-preview",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** The academy's public website ("youracademy.com" or a full address). */
    website: string;
  }): Promise<BrandImportPreviewWire> =>
    guard(async () => {
      // Off: exactly as before the feature (no such route), before anything else is looked at.
      if (!(await brandImportOn())) throw coded.notFound("tenancy_not_found", "not found");
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      const domain = brandDomain(req.website ?? "");
      if (!domain)
        throw withCode(
          APIError.invalidArgument(BRAND_IMPORT_BAD_SITE).withDetails({
            fields: [{ field: "website", message: "invalid" }],
          }),
          "tenancy_brand_import_bad_site",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "brandImportPreview",
          key: req.idempotencyKey,
        },
        async () => {
          const provider = brandProvider();
          if (!provider)
            throw coded.failedPrecondition(
              "tenancy_brand_import_not_configured",
              BRAND_IMPORT_NOT_CONFIGURED,
            );
          await hit(brandImportCounters, RULE, a.tenantID);
          let proposal: BrandImportProposal;
          try {
            const found = await provider.lookup(domain);
            proposal = brandProposal(domain, found.retrieve, found.styleguide);
          } catch (e) {
            warn("brand import: provider failed", {
              provider: provider.name,
              status: e instanceof BrandProviderError ? e.status : null,
            });
            throw APIError.unavailable(BRAND_IMPORT_FAILED);
          }
          await recordAudit(a, a.tenantID, {
            action: "branding.import_previewed",
            scopePath: rootOf(a) ?? "root",
            target: { type: "settings", id: "branding", label: domain },
            idempotencyKey: req.idempotencyKey,
          });
          return proposal;
        },
      );
    }),
);

export const BRAND_IMPORT_LOGO_REFUSED =
  "We couldn't copy that website's logo. Download it from your website and upload it here";

/**
 * `POST /tenancy/branding/import-logo` (safety finding #26): copy the website's logo into the
 * academy's own files, from the server. The member's browser never opens the provider's logo
 * address (it would hand a third party their IP and browser, and that address may serve
 * anything). Same gates as the preview (flag + `ai.engine`, `settings.tenant.edit`, a public
 * domain, the rate limit); the server asks the provider again for the domain's logo — it never
 * fetches an address the client sends — and downloads it under `brand-logo.ts`'s rules (https,
 * public addresses on every hop, ≤ 2 MB, PNG / JPEG / WebP by their bytes). The copy is a
 * `brand_logo` file of the caller's, unattached, exactly like an upload: it is attached (and goes
 * public) only when the theme is saved with it. Answers the stored file id.
 */
export const brandImportLogo = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/branding/import-logo",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    /** The academy's public website, as given to the preview. */
    website: string;
  }): Promise<{ fileId: string }> =>
    guard(async () => {
      if (!(await brandImportOn())) throw coded.notFound("tenancy_not_found", "not found");
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      const domain = brandDomain(req.website ?? "");
      if (!domain)
        throw withCode(
          APIError.invalidArgument(BRAND_IMPORT_BAD_SITE).withDetails({
            fields: [{ field: "website", message: "invalid" }],
          }),
          "tenancy_brand_import_bad_site",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "brandImportLogo",
          key: req.idempotencyKey,
        },
        async () => {
          const provider = brandProvider();
          if (!provider)
            throw coded.failedPrecondition(
              "tenancy_brand_import_not_configured",
              BRAND_IMPORT_NOT_CONFIGURED,
            );
          await hit(brandImportCounters, RULE, a.tenantID);
          let logoUrl: string | null;
          try {
            const found = await provider.lookup(domain);
            const p = brandProposal(domain, found.retrieve, found.styleguide);
            logoUrl = p.logoUrl ?? p.logoDarkUrl;
          } catch (e) {
            warn("brand import: provider failed", {
              provider: provider.name,
              status: e instanceof BrandProviderError ? e.status : null,
            });
            throw APIError.unavailable(BRAND_IMPORT_FAILED);
          }
          const got = logoUrl
            ? await fetchBrandLogo(logoUrl, brandLogoHop())
            : ({ ok: false, reason: "unreachable" } as const);
          if (!got.ok) {
            // The reason only (never the address: it names a third party's host).
            warn("brand import: logo not copied", { reason: logoUrl ? got.reason : "no_logo" });
            throw coded.failedPrecondition(
              "tenancy_brand_import_logo_refused",
              BRAND_IMPORT_LOGO_REFUSED,
            );
          }
          const { file } = await files.storeGenerated({
            purpose: "brand_logo",
            ownerId: "",
            name: got.name,
            mime: got.mime,
            base64: got.bytes.toString("base64"),
          });
          await recordAudit(a, a.tenantID, {
            action: "branding.import_logo_copied",
            scopePath: rootOf(a) ?? "root",
            target: { type: "settings", id: "branding", label: domain },
            idempotencyKey: req.idempotencyKey,
          });
          return { fileId: file.id };
        },
      );
    }),
);
