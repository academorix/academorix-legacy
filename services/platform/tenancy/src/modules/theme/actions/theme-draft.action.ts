import { withTenant } from "@academorix/db";
import { readTenantTheme, type TenantThemeInput } from "@academorix/theming";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { TenantThemeInputWire } from "#lib/contracts/tenancy";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { brandColorOf } from "../../brand/functions/brand-color.function";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import {
  BRANDING_NOT_IN_PLAN,
  brandingEntitled,
  checkedTheme,
  themeWire,
  toWire,
  writeTheme,
} from "./theme.action";
import { readThemeState, writeThemeDraft } from "../services/theme-store.service";
import { tenantById } from "../../tenancy/services/tree.service";

/*
 * The staged theme of the Website editor's Brand tab (plan sites-builder-2026-11-12 §7.2, review
 * F7). Brand changes made in the editor wait here and go live with the website's one Publish, so
 * an editor can try a brand on the draft site without repainting the console, the app, emails
 * and invoices on every keystroke.
 *
 *   GET    /tenancy/theme/draft     the staged theme, the published brand's version, canEdit
 *   PATCH  /tenancy/theme/draft     stage a theme: `settings.tenant.edit` + `academyBranding`, the
 *                                   same validation as PATCH /tenancy/theme; idempotent; audited once
 *                                   per editing session (first stage, or after 30 min idle / a clear)
 *   DELETE /tenancy/theme/draft     discard it; audited
 *   applyThemeDraft (internal)      called by marketing's Publish AS THE CALLER: re-checks the
 *                                   permission, the plan and the base version, then writes through
 *                                   `writeTheme` (the PATCH /tenancy/theme path); idempotent on the
 *                                   publish key; clears the draft
 *
 * `baseVersion` is the published brand's Setting Values row version. The editor sends back the one
 * it read; a save on the old Branding page in between moves it, and the stage or apply is
 * `aborted` instead of silently overwriting that save. Everything here needs `sites.builder`.
 * Tenant and user come from AuthData, never from the request.
 */

type Caller = AuthData & { tenantID: string };

export interface ThemeDraftWire {
  /** The staged theme, or null when nothing is staged. */
  draft: TenantThemeInputWire | null;
  /** The published brand's version: send it back with the next PATCH. */
  baseVersion: number;
  /** The caller may stage and publish brand changes (`settings.tenant.edit` + `academyBranding`). */
  canEdit: boolean;
  /** A draft exists and the published brand changed after it was staged (Publish would refuse it). */
  stale: boolean;
}

/** What `branding.themeDraft` holds. `base` is the published brand when it was staged. */
interface StoredDraft {
  version: 1;
  theme: TenantThemeInputWire;
  baseVersion: number;
  base: TenantThemeInputWire | null;
  /** ISO time of the last stage in this editing session (absent on drafts staged before it). */
  stagedAt?: string;
}

/** A pause this long ends an editing session (the website draft's rule: marketing SESSION_GAP_MS). */
const SESSION_GAP_MS = 30 * 60_000;

/**
 * Whether a stage opens a new editing session and so is audited (pure; exported for tests): the
 * first stage, the first after the draft was cleared by a Publish, apply or discard (no draft
 * left), and the first after 30 minutes without a stage. The console stages after 600 ms of quiet,
 * so a session would otherwise write a row per pause.
 */
export function startsStagingSession(
  prev: Pick<StoredDraft, "stagedAt"> | null,
  now = Date.now(),
): boolean {
  if (!prev?.stagedAt) return true;
  const last = Date.parse(prev.stagedAt);
  return !Number.isFinite(last) || now - last > SESSION_GAP_MS;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The stored draft, or null for nothing staged (or a value this version can't read). */
export function readDraft(raw: unknown): StoredDraft | null {
  if (!isObject(raw) || raw.version !== 1 || !isObject(raw.theme)) return null;
  if (!Number.isSafeInteger(raw.baseVersion) || (raw.baseVersion as number) < 0) return null;
  return {
    version: 1,
    theme: raw.theme as unknown as TenantThemeInputWire,
    baseVersion: raw.baseVersion as number,
    base: isObject(raw.base) ? (raw.base as unknown as TenantThemeInputWire) : null,
    ...(typeof raw.stagedAt === "string" ? { stagedAt: raw.stagedAt } : {}),
  };
}

/**
 * JSON with every object's keys sorted. The draft's `base` comes back from the Settings Service's
 * jsonb column, which reorders keys, while the published theme is rebuilt in `toWire`'s order:
 * a plain `JSON.stringify` would call two equal themes different, so every draft over a saved
 * brand would read as stale and Publish would refuse it.
 */
export const canonicalJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    isObject(x)
      ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0)))
      : x,
  );

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "tenancy_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

/** The published brand (wire), its version and the staged draft of the caller's academy. */
async function state(a: Caller) {
  const legacy = await withTenant(
    await getOrm(),
    a,
    async (em) => (await tenantById(em, a.tenantID)).theme,
  );
  const s = await readThemeState(a.tenantID, legacy);
  return { published: themeWire(s.theme), version: s.version, draft: readDraft(s.draft) };
}

/** The academy's plan includes branding (and its capability flag is on); unreadable = no. */
async function entitled(a: Caller): Promise<boolean> {
  return withTenant(await getOrm(), a, (em) => brandingEntitled(em)).catch((e: unknown) => {
    warn("tenancy: branding entitlement unreadable", {
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  });
}

const mayEdit = async (a: Caller) => can(a, "settings.tenant.edit", null) && (await entitled(a));

function wire(
  s: Awaited<ReturnType<typeof state>>,
  canEdit: boolean,
  draft = s.draft,
): ThemeDraftWire {
  return {
    draft: draft?.theme ?? null,
    baseVersion: s.version,
    canEdit,
    stale: !!draft && (draft.baseVersion !== s.version || !same(draft.base, s.published)),
  };
}

/**
 * A newly staged uploaded logo or favicon (`fil_…`) must be an academy logo upload. It is only
 * checked here: attaching it (which makes it readable by every member and copies it to the
 * public brand bucket) waits for the apply at Publish, through `writeTheme`.
 */
async function checkLogos(next: TenantThemeInput | null, prev: TenantThemeInputWire | null) {
  const known = new Set([prev?.logo.light, prev?.logo.dark, prev?.favicon]);
  const fresh = [
    ...new Set([next?.logo.light, next?.logo.dark, next?.favicon].filter((v): v is string => !!v)),
  ].filter((v) => v.startsWith("fil_") && !known.has(v));
  if (!fresh.length) return;
  const { files: info } = await files.fileInfo({ fileIds: fresh });
  if (info.length !== fresh.length || info.some((f) => f.purpose !== "brand_logo"))
    throw withCode(
      APIError.invalidArgument("logo must be an uploaded academy logo").withDetails({
        findings: [{ code: "BRAND_TENANT_LOGO_INVALID", subject: "logo", expected: null }],
        fields: [{ field: "logo", message: "BRAND_TENANT_LOGO_INVALID" }],
      }),
      "tenancy_logo_must_be_uploaded_academy_logo",
    );
}

/** Who may see the staged brand: the website's editors and the brand's editors. */
function reader(): Caller {
  const a = tenantCaller();
  if (!can(a, "settings.tenant.edit", null)) requirePermission(a, "site.content.edit", null);
  return a;
}

/** `GET /tenancy/theme/draft` */
export const themeDraft = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/theme/draft" },
  async (): Promise<ThemeDraftWire> =>
    guard(async () => {
      const a = reader();
      await requireBuilder();
      const [s, edit] = await Promise.all([state(a), mayEdit(a)]);
      return wire(s, edit);
    }),
);

export interface StageThemeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  theme: TenantThemeInputWire;
  /** The `baseVersion` the editor read. */
  baseVersion: number;
}

const DRAFT_LABEL = "Branding (staged)";

/** `PATCH /tenancy/theme/draft` — stage a theme for the next website Publish. */
export const stageThemeDraft = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/tenancy/theme/draft" },
  async (req: StageThemeRequest): Promise<ThemeDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      await requireBuilder();
      if (!(await entitled(a)))
        throw coded.failedPrecondition("tenancy_branding_not_in_plan", BRANDING_NOT_IN_PLAN);
      if (!isObject(req.theme))
        throw coded.invalidArgument("tenancy_theme_is_not_object", "theme is not an object");
      // The PATCH /tenancy/theme rules; a staged baseline is kept as the values sent (the apply
      // checks again and stores the baseline as null, as that endpoint does).
      const input = checkedTheme(req.theme);
      const staged = toWire(input ?? readTenantTheme(req.theme))!;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "stageThemeDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const s = await state(a);
          if (req.baseVersion !== s.version)
            throw coded.aborted(
              "tenancy_brand_changed_reload_and_try_again",
              "The brand changed on the Branding page — reload and try again",
            );
          await checkLogos(input, s.draft?.theme ?? s.published);
          const draft: StoredDraft = {
            version: 1,
            theme: staged,
            baseVersion: s.version,
            base: s.published,
            stagedAt: new Date().toISOString(),
          };
          const opensSession = startsStagingSession(s.draft);
          await writeThemeDraft(a.tenantID, { ...draft }, a.userID);
          // No audit per staged edit: one per editing session (as the website draft's).
          if (opensSession)
            await recordAudit(a, a.tenantID, {
              action: "settings.updated",
              scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
              target: { type: "settings", id: a.tenantID, label: DRAFT_LABEL },
              changes: [
                {
                  field: "themeDraft",
                  before: s.draft?.theme ?? null,
                  after: staged,
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return wire(s, true, draft);
        },
      );
    }),
);

/** `DELETE /tenancy/theme/draft` — discard the staged theme (always allowed to brand editors). */
export const discardThemeDraft = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/tenancy/theme/draft" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<ThemeDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      await requireBuilder();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "discardThemeDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const s = await state(a);
          if (s.draft) {
            await writeThemeDraft(a.tenantID, null, a.userID);
            await recordAudit(a, a.tenantID, {
              action: "settings.updated",
              scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
              target: { type: "settings", id: a.tenantID, label: DRAFT_LABEL },
              changes: [
                { field: "themeDraft", before: s.draft.theme, after: null, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          }
          return wire(s, await mayEdit(a), null);
        },
      );
    }),
);

export interface ApplyThemeDraftRequest {
  /** The website Publish's Idempotency-Key: a retried Publish applies the brand once. */
  idempotencyKey: string;
}

export interface ApplyThemeDraftResponse {
  /** false: nothing was staged (nothing changed). */
  applied: boolean;
}

/**
 * Internal, AS THE CALLER (marketing's website Publish, plan §7.2 step 2): the staged theme goes
 * live through the same write as `PATCH /tenancy/theme`, then the draft is cleared. Tenancy
 * decides: permission, plan, flag and base version are checked here, never trusted from marketing.
 * `aborted` when the published brand changed after the theme was staged (the draft is kept).
 */
export const applyThemeDraft = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/theme/apply-draft" },
  async (req: ApplyThemeDraftRequest): Promise<ApplyThemeDraftResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      await requireBuilder();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "applyThemeDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const s = await state(a);
          if (!s.draft) return { applied: false };
          if (s.draft.baseVersion !== s.version || !same(s.draft.base, s.published))
            throw coded.aborted(
              "tenancy_brand_changed_after_staged",
              "The brand changed on the Branding page after it was staged — review it and publish again",
            );
          // Checked again: the font list or the rules may have changed since it was staged.
          const input = checkedTheme(s.draft.theme);
          if (input && !(await entitled(a)))
            throw coded.failedPrecondition("tenancy_branding_not_in_plan", BRANDING_NOT_IN_PLAN);
          await writeTheme(a, input, req.idempotencyKey);
          // The brand is live now: say so even if the clear fails. A leftover draft then reads
          // as stale (its base moved) and is discarded or restaged; it can never apply twice.
          await writeThemeDraft(a.tenantID, null, a.userID).catch((e: unknown) =>
            warn("tenancy: applied theme draft not cleared", {
              error: e instanceof Error ? e.message : String(e),
            }),
          );
          return { applied: true };
        },
      );
    }),
);

export interface PreviewThemeDraftResponse {
  /**
   * What the editor's preview overlays on the live brand, or null (nothing staged, the staged
   * brand is stale, or the caller couldn't publish it). `brandColor` is `#RRGGBB`, null when the
   * staged theme has no primary colour. Logos are the staged refs: the reader (marketing) only
   * ever shows one that is already public.
   */
  draft: { theme: TenantThemeInputWire; brandColor: string | null } | null;
}

/**
 * Internal, AS THE CALLER (marketing's `GET /sites/preview`, as the preview token's member): the
 * staged brand Publish would produce for them. Read-only and decided here with the same checks as
 * `applyThemeDraft` (permission, flag, plan, a current base version); anything that would stop
 * the apply answers `{ draft: null }` instead of an error, so the preview just shows the live
 * brand. Tenant and user come from AuthData.
 */
export const previewThemeDraft = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/theme/preview-draft" },
  async (_req: { purpose?: "site-preview" }): Promise<PreviewThemeDraftResponse> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.edit", null)) return { draft: null };
      if (!(await config.capabilityFlag({ key: "sites.builder" })).on) return { draft: null };
      if (!(await entitled(a))) return { draft: null };
      const s = await state(a);
      if (!s.draft) return { draft: null };
      if (s.draft.baseVersion !== s.version || !same(s.draft.base, s.published))
        return { draft: null };
      const theme = s.draft.theme;
      return {
        draft: {
          theme,
          brandColor: theme.primary ? brandColorOf({ brandColor: "", theme }) || null : null,
        },
      };
    }),
);
