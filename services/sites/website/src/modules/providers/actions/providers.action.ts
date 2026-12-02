import { withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { sameJson } from "../../site_control/functions/canonical.function";
import {
  addChange,
  operatorToRead,
  operatorToWrite,
  reasonOf,
  trail,
} from "../../site_control/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { ChangeRow, ProviderRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  OWNER_STATUS,
  PROVIDER_GROUPS,
  PROVIDERS,
  ownerDisagreements,
  productStatus,
  providerDef,
  subprocessorOf,
  SUBPROCESSOR_FROM_CODE,
  type ProductStatus,
} from "../functions/provider-catalogue.function";
import {
  locationSourceOf,
  type LocationSourceWire,
} from "../functions/provider-locations.function";
import {
  LOCATION_MAX,
  PURPOSE_MAX,
  WORDING_MAX,
  cleanLocaleText,
  localeTextProblems,
  providerProblems,
  type LocaleText,
} from "../functions/provider-rule.function";
import { changeWire, type ChangeWire } from "../../promotions/actions/promotions.action";

/*
 * Providers, operator side. Reads: every operator. `setWebsiteProvider`: `website` + step-up + a reason.
 * The product status is LOCKED: it is read from the code (the integrations catalogue, or a status
 * declared in provider-catalogue.ts next to the code that proves it) and no endpoint writes it.
 * An operator edits the site fields only: show on site, wording per language, and the
 * subprocessor facts (flag, processing location, purpose per language) that feed the trust pages.
 */

export interface ProviderWire {
  key: string;
  name: string;
  group: string;
  /** The product's own status. Locked: from the code. */
  productStatus: ProductStatus;
  /** Where the status comes from: "integrations:<id>" (the domain catalogue) or "declared in code". */
  statusSource: string;
  /** The owner's rule (2026-11-15) for this provider, where one was given. */
  ownerRule: ProductStatus | "never_shown" | null;
  /** True where the code's status differs from the owner's rule (the code wins; Ops shows the gap). */
  disagreesWithOwner: boolean;
  showOnSite: boolean;
  wording: LocaleText;
  /** The effective flag: locked to the code's answer where `subprocessorLock` is set. */
  subprocessor: boolean;
  /** `never` (owner rule) or `from_code` (a managed account the code proves): not editable. Null = the operator decides. */
  subprocessorLock: "never" | "from_code" | null;
  /** What proves a locked value. */
  subprocessorEvidence: string | null;
  processingLocation: string | null;
  /**
   * Where `processingLocation` was read (ACA-1088): the provider's pages and the day they were read, while
   * the row still says exactly that text. Null for a location an operator wrote, or none at all.
   */
  locationSource: LocationSourceWire | null;
  purpose: LocaleText;
  changedBy: string | null;
  changedAt: string | null;
}

type Row = {
  showOnSite: boolean;
  wording: LocaleText;
  subprocessor: boolean;
  processingLocation: string | null;
  purpose: LocaleText;
  changedBy: unknown;
  changedAt: Date;
};

function wire(def: (typeof PROVIDERS)[number], r: Row | undefined): ProviderWire {
  const status = productStatus(def);
  const owner = OWNER_STATUS[def.key] ?? null;
  return {
    key: def.key,
    name: def.name,
    group: def.group,
    productStatus: status,
    statusSource: def.integration ? `integrations:${def.integration}` : "declared in code",
    ownerRule: owner,
    disagreesWithOwner: owner !== null && owner !== "never_shown" && owner !== status,
    showOnSite: r?.showOnSite ?? false,
    wording: r?.wording ?? {},
    subprocessor: subprocessorOf(def.key, r?.subprocessor),
    subprocessorLock: SUBPROCESSOR_FROM_CODE[def.key]?.lock ?? null,
    subprocessorEvidence: SUBPROCESSOR_FROM_CODE[def.key]?.evidence ?? null,
    processingLocation: r?.processingLocation ?? null,
    locationSource: locationSourceOf(def.key, r?.processingLocation),
    purpose: r?.purpose ?? {},
    changedBy: (r?.changedBy as string | null | undefined) ?? null,
    changedAt: r ? r.changedAt.toISOString() : null,
  };
}

export const websiteProviders = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/website/operator/providers" },
  async (): Promise<{
    groups: string[];
    providers: ProviderWire[];
    disagreements: { key: string; code: ProductStatus; owner: string }[];
    canEdit: boolean;
  }> =>
    guard(async () => {
      const o = await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) => em.find(ProviderRow, {}));
      const by = new Map(rows.map((r) => [r.key, r as unknown as Row]));
      return {
        groups: [...PROVIDER_GROUPS],
        providers: PROVIDERS.map((d) => wire(d, by.get(d.key))),
        disagreements: ownerDisagreements(),
        canEdit: o.canEdit,
      };
    }),
);

export interface ProviderInput {
  showOnSite?: boolean;
  wording?: LocaleText;
  subprocessor?: boolean;
  processingLocation?: string | null;
  purpose?: LocaleText;
}

export const setWebsiteProvider = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/website/operator/providers/:key",
  },
  async (
    req: ProviderInput & { idempotencyKey: Header<"Idempotency-Key">; key: string; reason: string },
  ): Promise<ProviderWire> =>
    guard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = reasonOf(req.reason);
      const def = providerDef(req.key);
      if (!def) throw coded.notFound("website_not_found", "no provider with that key");
      const problems = [
        ...localeTextProblems(req.wording, "wording", WORDING_MAX),
        ...localeTextProblems(req.purpose, "purpose", PURPOSE_MAX),
        ...(req.showOnSite !== undefined && typeof req.showOnSite !== "boolean"
          ? ["showOnSite is true or false"]
          : []),
        ...(req.subprocessor !== undefined && typeof req.subprocessor !== "boolean"
          ? ["subprocessor is true or false"]
          : []),
        ...(req.processingLocation && [...req.processingLocation].length > LOCATION_MAX
          ? [`processingLocation is at most ${LOCATION_MAX} characters`]
          : []),
      ];
      if (problems.length)
        throw coded.invalidArgument("website_provider_invalid", problems.join("; "));
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `setWebsiteProvider:${o.userId}:${req.key}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            let r = await em.findOne(ProviderRow, { key: req.key });
            const now = new Date();
            if (!r)
              r = em.create(ProviderRow, {
                key: req.key,
                showOnSite: false,
                wording: {},
                subprocessor: false,
                processingLocation: null,
                purpose: {},
                changedBy: null,
                changedAt: now,
              } as never);
            const fact = SUBPROCESSOR_FROM_CODE[req.key];
            if (fact && req.subprocessor !== undefined && req.subprocessor !== fact.value)
              throw coded.invalidArgument(
                "website_provider_invalid",
                fact.lock === "never"
                  ? `${def.name} is never a subprocessor of ours (${fact.evidence}); this cannot be changed here.`
                  : `${def.name} is a subprocessor of ours: the product code sends through our own account (${fact.evidence}). This cannot be changed here.`,
              );
            const next = {
              showOnSite: req.showOnSite ?? r.showOnSite,
              wording: req.wording !== undefined ? cleanLocaleText(req.wording) : r.wording,
              subprocessor: subprocessorOf(req.key, req.subprocessor ?? r.subprocessor),
              processingLocation:
                req.processingLocation !== undefined
                  ? req.processingLocation?.trim() || null
                  : (r.processingLocation ?? null),
              purpose: req.purpose !== undefined ? cleanLocaleText(req.purpose) : r.purpose,
            };
            const subs = providerProblems(next);
            if (subs.length)
              throw coded.invalidArgument("website_provider_invalid", subs.join("; "));
            const same = sameJson;
            const fields = (Object.keys(next) as (keyof typeof next)[]).filter(
              (k) => !same(next[k], k === "processingLocation" ? (r![k] ?? null) : r![k]),
            );
            Object.assign(r, next);
            r.changedBy = o.userId as never;
            r.changedAt = now;
            addChange(em, o.userId, {
              subject: "provider",
              key: req.key,
              action: "set",
              fields,
              reason,
            });
            await em.flush();
            await trail(o, { subject: "provider", key: req.key, action: "set", fields });
            return wire(def, r as unknown as Row);
          }),
      );
    }),
);

export const websiteProviderHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/providers-history",
  },
  async (req: { key?: Query<string> }): Promise<{ changes: (ChangeWire & { key: string })[] }> =>
    guard(async () => {
      await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(
          ChangeRow,
          { subject: "provider", ...(req.key ? { subjectKey: req.key } : {}) },
          { orderBy: { at: "desc" }, limit: 500 },
        ),
      );
      return { changes: rows.map((c) => ({ ...changeWire(c), key: c.subjectKey })) };
    }),
);
