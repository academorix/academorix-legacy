import type { InvoicingEntityView, ZatcaProfile } from "@academorix/api";
import { notify } from "@/components/platform";
import {
  useAdminOrders,
  useInvoicingSettings,
  useUpdateZatcaProfile,
  useZatcaPreview,
} from "@academorix/api/react";
import { parseZatcaQr, ZATCA_QR_TAGS, type OrderId } from "@academorix/domain";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo, useState } from "react";

import { useLabel, useT } from "@/lib/i18n";

import type { FieldValue } from "../crud/types";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
} from "../settings/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { Bound, fieldErrors, humanize, money, useCommerceToasts } from "./kit";

/*
 * Settings → Invoicing & tax (/settings/invoicing): the business entities that issue
 * invoices (regime, masked VAT / CR, what's missing), which entity each organization
 * and branch invoices through (own or inherited), numbering, the ZATCA (FATOORA)
 * profile of the Saudi entity (national address, prefix, ICV that only goes up,
 * simplified vs standard, onboarding state read-only), and a ZATCA preview for a SAR
 * order with its QR decoded tag by tag.
 */

const TITLE = "Invoicing & tax";
const camel = (s: string) => s.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/** QR tag number → [catalog key suffix, English fallback]. */
const TAG_NAME: Record<number, readonly [string, string]> = Object.fromEntries(
  Object.entries(ZATCA_QR_TAGS).map(([k, v]) => [
    v,
    [k, humanize(k.replace(/([A-Z])/g, "_$1").toLowerCase())] as const,
  ]),
);

function Warn({ items, label }: { items: readonly string[]; label: string }) {
  const t = useT();
  if (!items.length)
    return (
      <p className="type-small flex items-center gap-1.5 text-success">
        <CircleCheck aria-hidden className="size-3.5" />
        {t("console.commerce.settings.invoicing.warn.complete", { label })}
      </p>
    );
  return (
    <div
      className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
      role="note"
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <TriangleExclamation aria-hidden className="size-3.5" />
        {t("console.commerce.settings.invoicing.warn.missing", { label })}
      </p>
      <ul className="mt-1 list-disc ps-5">
        {items.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

function EntityRow({ e }: { e: InvoicingEntityView }) {
  const t = useT();
  return (
    <li className="space-y-2 border-t border-separator px-4 py-3 first:border-t-0 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{e.entity.legalName}</span>
        <Chip size="sm" variant="soft">
          <Chip.Label>
            {e.regime.name} · {pct(e.regime.rateBps)}
          </Chip.Label>
        </Chip>
        {e.regime.eInvoicing ? (
          <Chip color="accent" size="sm" variant="soft">
            <Chip.Label>
              {e.regime.eInvoicing === "zatca"
                ? "ZATCA"
                : t("console.commerce.settings.invoicing.uaeEInvoicing")}
            </Chip.Label>
          </Chip>
        ) : null}
        <span className="type-small ms-auto text-muted">
          {e.entity.country} ·{" "}
          {t.dynamic(
            `console.commerce.settings.invoicing.entityStatus.${camel(e.entity.status)}`,
            humanize(e.entity.status),
          )}
        </span>
      </div>
      <dl className="type-small grid grid-cols-2 gap-x-6 gap-y-1">
        <div>
          <dt className="text-muted">{e.regime.taxNumberLabel}</dt>
          <dd className="type-data">{e.vatNumberMasked || "—"}</dd>
        </div>
        <div>
          <dt className="text-muted">{t("console.commerce.settings.invoicing.cr")}</dt>
          <dd className="type-data">{e.crNumberMasked || "—"}</dd>
        </div>
      </dl>
      <Warn items={e.missing} label={t("console.commerce.settings.invoicing.taxDetails")} />
    </li>
  );
}

// --- ZATCA profile form ---------------------------------------------------------------------------

type Z = Record<string, FieldValue>;

const toForm = (p: ZatcaProfile): Z => ({
  enabled: p.enabled,
  defaultKind: p.defaultKind,
  invoicePrefix: p.invoicePrefix,
  nextIcv: p.nextIcv,
  street: p.address.street,
  buildingNumber: p.address.buildingNumber,
  additionalNumber: p.address.additionalNumber ?? "",
  district: p.address.district,
  city: p.address.city,
  postalCode: p.address.postalCode,
});

const blankProfile = (entityId: string): ZatcaProfile => ({
  entityId,
  enabled: false,
  defaultKind: "simplified",
  address: {
    street: "",
    buildingNumber: "",
    district: "",
    city: "",
    postalCode: "",
    country: "SA",
  },
  invoicePrefix: "INV",
  nextIcv: 1,
  onboarding: "not_started",
});

function fromForm(base: ZatcaProfile, v: Z): ZatcaProfile {
  const s = (k: string) => String(v[k] ?? "").trim();
  return {
    ...base,
    enabled: v.enabled === true,
    defaultKind: v.defaultKind === "standard" ? "standard" : "simplified",
    invoicePrefix: s("invoicePrefix").toUpperCase(),
    nextIcv: typeof v.nextIcv === "number" ? v.nextIcv : base.nextIcv,
    address: {
      street: s("street"),
      buildingNumber: s("buildingNumber"),
      district: s("district"),
      city: s("city"),
      postalCode: s("postalCode"),
      country: "SA",
      ...(s("additionalNumber") ? { additionalNumber: s("additionalNumber") } : {}),
    },
  };
}

const ONBOARDING: Record<ZatcaProfile["onboarding"], string> = {
  not_started: "Not started",
  compliance_csid: "Compliance CSID issued",
  production_csid: "Production CSID — live",
};

function ZatcaCard({ entity, editable }: { entity: InvoicingEntityView; editable: boolean }) {
  const t = useT();
  const { errorText } = useCommerceToasts();
  const update = useUpdateZatcaProfile();
  const base = entity.zatca ?? blankProfile(entity.entity.id);
  const baseline = useMemo(() => toForm(base), [base]);
  const [draft, setDraft] = useState<Z>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const values = { ...baseline, ...draft };
  const dirty = Object.keys(draft).some((k) => draft[k] !== baseline[k]);

  const localErrors = () => {
    const e: Record<string, string> = {};
    if (!/^[A-Z0-9]{2,6}$/.test(String(values.invoicePrefix ?? "").toUpperCase()))
      e.invoicePrefix = t("console.commerce.settings.invoicing.error.prefix");
    if (typeof values.nextIcv !== "number" || values.nextIcv < base.nextIcv)
      e.nextIcv = t("console.commerce.settings.invoicing.error.icv", { current: base.nextIcv });
    if (!/^\d{4}$/.test(String(values.buildingNumber ?? "")))
      e.buildingNumber = t("console.commerce.settings.invoicing.error.digits", { count: 4 });
    if (!/^\d{5}$/.test(String(values.postalCode ?? "")))
      e.postalCode = t("console.commerce.settings.invoicing.error.digits", { count: 5 });
    return e;
  };

  const save = async () => {
    const e = localErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await update.mutateAsync({ profile: fromForm(base, values) });
      setDraft({});
      notify.success(t("console.commerce.settings.invoicing.toast.saved"));
    } catch (err) {
      const fe = fieldErrors(err);
      const mapped: Record<string, string> = {};
      for (const [k, m] of Object.entries(fe)) mapped[k.replace(/^address\./, "")] = m;
      setErrors(mapped);
      notify.danger(t("console.commerce.settings.invoicing.toast.couldntSave"), {
        description: errorText(err),
      });
    }
  };

  return (
    <SettingsCard
      helper={t("console.commerce.settings.invoicing.zatca.helper", {
        entity: entity.entity.legalName,
      })}
      title={t("console.commerce.settings.invoicing.zatca.title")}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="type-label text-muted">
            {t("console.commerce.settings.invoicing.zatca.onboarding")}
          </span>
          <Chip
            color={base.onboarding === "production_csid" ? "success" : "default"}
            size="sm"
            variant="soft"
          >
            <Chip.Label>
              {t.dynamic(
                `console.commerce.settings.invoicing.onboarding.${camel(base.onboarding)}`,
                ONBOARDING[base.onboarding],
              )}
            </Chip.Label>
          </Chip>
        </div>
        <Warn
          items={entity.zatcaMissing}
          label={t("console.commerce.settings.invoicing.zatca.readiness")}
        />
        <SettingsFields
          disabled={!editable}
          errors={errors}
          fields={[
            {
              name: "enabled",
              label: t("console.commerce.settings.invoicing.field.enabled"),
              kind: "switch",
              wide: true,
            },
            {
              name: "defaultKind",
              label: t("console.commerce.settings.invoicing.field.defaultKind"),
              kind: "select",
              options: [
                {
                  id: "simplified",
                  label: t("console.commerce.settings.invoicing.field.simplified"),
                },
                { id: "standard", label: t("console.commerce.settings.invoicing.field.standard") },
              ],
            },
            {
              name: "invoicePrefix",
              label: t("console.commerce.settings.invoicing.field.prefix"),
              kind: "text",
              placeholder: t("console.commerce.settings.invoicing.field.prefixPlaceholder"),
            },
            {
              name: "nextIcv",
              label: t("console.commerce.settings.invoicing.field.icv"),
              kind: "number",
              min: base.nextIcv,
              description: t("console.commerce.settings.invoicing.field.icvHint"),
            },
            {
              name: "street",
              label: t("console.commerce.settings.invoicing.field.street"),
              kind: "text",
              wide: true,
            },
            {
              name: "buildingNumber",
              label: t("console.commerce.settings.invoicing.field.buildingNumber"),
              kind: "text",
              placeholder: "1234",
            },
            {
              name: "additionalNumber",
              label: t("console.commerce.settings.invoicing.field.additionalNumber"),
              kind: "text",
            },
            {
              name: "district",
              label: t("console.commerce.settings.invoicing.field.district"),
              kind: "text",
            },
            {
              name: "city",
              label: t("console.commerce.settings.invoicing.field.city"),
              kind: "text",
            },
            {
              name: "postalCode",
              label: t("console.commerce.settings.invoicing.field.postalCode"),
              kind: "text",
              placeholder: "12345",
            },
          ]}
          values={values as never}
          onChange={(n, v) => {
            setDraft((d) => ({ ...d, [n]: v }));
            setErrors((e) => ({ ...e, [n]: "" }));
          }}
        />
        <p className="type-small text-muted">
          {t("console.commerce.settings.invoicing.zatca.country")}
        </p>
      </div>
      <ContextualSaveBar
        dirty={dirty}
        saving={update.isPending}
        onDiscard={() => {
          setDraft({});
          setErrors({});
        }}
        onSave={() => void save()}
      />
    </SettingsCard>
  );
}

// --- ZATCA preview ----------------------------------------------------------------------------------

function ZatcaPreviewCard() {
  const t = useT();
  const orders = useAdminOrders();
  const sar = (orders.data ?? []).filter((o) => o.total.currency === "SAR" && o.invoiceNumber);
  const [orderId, setOrderId] = useState<string | null>(null);
  const preview = useZatcaPreview(orderId ? { orderId: orderId as OrderId } : null);
  const qr = useMemo(() => {
    if (!preview.data?.data?.qr) return null;
    try {
      return [...parseZatcaQr(preview.data.data.qr).entries()];
    } catch {
      return null;
    }
  }, [preview.data]);
  const d = preview.data?.data ?? null;

  return (
    <SettingsCard
      helper={t("console.commerce.settings.invoicing.preview.helper")}
      title={t("console.commerce.settings.invoicing.preview.title")}
    >
      <div className="space-y-4">
        <Bound
          field={{
            name: "order",
            label: t("console.commerce.settings.invoicing.preview.order"),
            kind: "select",
            placeholder: sar.length
              ? t("console.commerce.settings.invoicing.preview.choose")
              : t("console.commerce.settings.invoicing.preview.none"),
            options: sar.map((o) => ({
              id: o.id,
              label: `${o.number} · ${o.payer.name} · ${money(o.total)}`,
            })),
          }}
          value={orderId}
          onChange={(v) => setOrderId(typeof v === "string" && v ? v : null)}
        />
        {preview.isError ? <ErrorNote error={preview.error} /> : null}
        {orderId && !preview.data && !preview.isError ? (
          <RowsSkeleton
            label={t("console.commerce.settings.invoicing.preview.building")}
            rows={3}
          />
        ) : null}
        {preview.data ? (
          <>
            {preview.data.ready ? (
              <p className="type-small flex items-center gap-1.5 text-success">
                <CircleCheck aria-hidden className="size-3.5" />{" "}
                {t("console.commerce.settings.invoicing.preview.ready")}
              </p>
            ) : (
              <Warn
                items={preview.data.missing}
                label={t("console.commerce.settings.invoicing.preview.before")}
              />
            )}
            {d ? (
              <>
                <dl className="type-small grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                  {[
                    [t("console.commerce.settings.invoicing.preview.number"), d.number],
                    [
                      t("console.commerce.settings.invoicing.preview.type"),
                      `${t.dynamic(`console.commerce.settings.invoicing.kind.${camel(d.kind)}`, humanize(d.kind))} · ${d.typeCode}`,
                    ],
                    [
                      t("console.commerce.settings.invoicing.preview.issued"),
                      `${d.issueDate} ${d.issueTime}`,
                    ],
                    ["ICV", String(d.icv)],
                    [
                      t("console.commerce.settings.invoicing.preview.net"),
                      `${d.totals.net} ${d.currency}`,
                    ],
                    [
                      t("console.commerce.settings.invoicing.preview.vat"),
                      `${d.totals.vat} ${d.currency}`,
                    ],
                    [
                      t("console.commerce.settings.invoicing.preview.total"),
                      `${d.totals.total} ${d.currency}`,
                    ],
                    ["UUID", d.uuid],
                  ].map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-muted">{k}</dt>
                      <dd className="type-data [overflow-wrap:anywhere]">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="type-label pb-1 text-start text-muted">
                      {t("console.commerce.settings.invoicing.preview.lines")}
                    </caption>
                    <thead>
                      <tr className="type-label text-muted">
                        <th className="py-1 text-start font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.item")}
                        </th>
                        <th className="py-1 text-end font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.net")}
                        </th>
                        <th className="py-1 text-end font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.vat")}
                        </th>
                        <th className="py-1 text-end font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.category")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="type-data">
                      {d.lines.map((l) => (
                        <tr key={l.id} className="border-t border-separator">
                          <th className="py-1 text-start font-normal" scope="row">
                            {l.name} × {l.quantity}
                          </th>
                          <td className="py-1 text-end">{l.netAmount}</td>
                          <td className="py-1 text-end">
                            {l.vatAmount} ({l.vatRate}%)
                          </td>
                          <td className="py-1 text-end">{l.vatCategory}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {qr ? (
                  <table className="w-full text-sm">
                    <caption className="type-label pb-1 text-start text-muted">
                      {t("console.commerce.settings.invoicing.preview.qr")}
                    </caption>
                    <thead>
                      <tr className="type-label text-muted">
                        <th className="py-1 text-start font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.tag")}
                        </th>
                        <th className="py-1 text-start font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.field")}
                        </th>
                        <th className="py-1 text-start font-semibold" scope="col">
                          {t("console.commerce.settings.invoicing.preview.value")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {qr.map(([tag, value]) => (
                        <tr key={tag} className="border-t border-separator">
                          <td className="type-data py-1">{tag}</td>
                          <td className="py-1">
                            {TAG_NAME[tag]
                              ? t.dynamic(
                                  `console.commerce.settings.invoicing.qrTag.${TAG_NAME[tag][0]}`,
                                  TAG_NAME[tag][1],
                                )
                              : t("console.commerce.settings.invoicing.preview.tagN", { tag })}
                          </td>
                          <td className="type-data py-1 [overflow-wrap:anywhere]">{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </SettingsCard>
  );
}

// --- page -------------------------------------------------------------------------------------

export function InvoicingSettingsPage() {
  const t = useT();
  const title = useLabel()("settings.item", "invoicing", TITLE);
  const q = useInvoicingSettings();
  if (q.isError)
    return (
      <SettingsPage title={title}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </SettingsPage>
    );
  if (!q.data)
    return (
      <SettingsPage title={title}>
        <RowsSkeleton label={t("console.commerce.settings.invoicing.loading")} rows={6} />
      </SettingsPage>
    );
  const s = q.data;
  const byId = new Map<string, InvoicingEntityView>(s.entities.map((e) => [e.entity.id, e]));
  const saudi = s.entities.filter((e) => e.regime.eInvoicing === "zatca");

  return (
    <SettingsPage description={t("console.commerce.settings.invoicing.description")} title={title}>
      {!s.can.edit ? (
        <ReadOnlyNote>{t("console.commerce.settings.invoicing.readOnly")}</ReadOnlyNote>
      ) : null}
      <SettingsCard
        flush
        helper={t("console.commerce.settings.invoicing.entities.helper")}
        title={t("console.commerce.settings.invoicing.entities.title")}
      >
        <ul>
          {s.entities.map((e) => (
            <EntityRow key={e.entity.id} e={e} />
          ))}
        </ul>
      </SettingsCard>
      <SettingsCard
        flush
        helper={t("console.commerce.settings.invoicing.where.helper")}
        title={t("console.commerce.settings.invoicing.where.title")}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              {t("console.commerce.settings.invoicing.where.caption")}
            </caption>
            <thead>
              <tr className="type-label text-muted">
                <th className="px-4 py-2 text-start font-semibold sm:px-5" scope="col">
                  {t("console.commerce.settings.invoicing.where.scope")}
                </th>
                <th className="px-4 py-2 text-start font-semibold" scope="col">
                  {t("console.commerce.settings.invoicing.where.entity")}
                </th>
                <th className="px-4 py-2 text-start font-semibold sm:pe-5" scope="col">
                  {t("console.commerce.settings.invoicing.where.vat")}
                </th>
              </tr>
            </thead>
            <tbody>
              {s.scopes.map((sc) => {
                const ent = sc.entityId ? byId.get(sc.entityId) : undefined;
                return (
                  <tr key={sc.scopeId} className="border-t border-separator">
                    <th className="px-4 py-2 text-start font-normal sm:px-5" scope="row">
                      <span style={{ paddingInlineStart: `${sc.depth * 16}px` }}>{sc.name}</span>
                      <span className="type-small ms-2 text-muted">
                        {t.dynamic(`scope.${sc.kind}.one`, humanize(sc.kind))}
                      </span>
                    </th>
                    <td className="px-4 py-2">
                      {ent ? (
                        ent.entity.legalName
                      ) : (
                        <span className="text-warning">
                          {t("console.commerce.settings.invoicing.where.none")}
                        </span>
                      )}
                      <span className="type-small block text-muted">
                        {sc.entityId
                          ? sc.inheritedFrom
                            ? t("console.commerce.settings.invoicing.where.inherited", {
                                from: sc.inheritedFrom,
                              })
                            : t("console.commerce.settings.invoicing.where.own")
                          : t("console.commerce.settings.invoicing.where.noVat")}
                      </span>
                    </td>
                    <td className="px-4 py-2 sm:pe-5">
                      {sc.regime ? `${sc.regime.name} · ${pct(sc.regime.rateBps)}` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SettingsCard>
      <SettingsCard
        helper={t("console.commerce.settings.invoicing.numbering.helper")}
        title={t("console.commerce.settings.invoicing.numbering.title")}
      >
        <dl className="type-small grid grid-cols-3 gap-4">
          {[
            [
              t("console.commerce.settings.invoicing.numbering.invoices"),
              s.numbering.invoicePrefix,
            ],
            [
              t("console.commerce.settings.invoicing.numbering.creditNotes"),
              s.numbering.creditNotePrefix,
            ],
            [t("console.commerce.settings.invoicing.numbering.orders"), s.numbering.orderPrefix],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-muted">{k}</dt>
              <dd className="type-data text-base">{v}</dd>
            </div>
          ))}
        </dl>
      </SettingsCard>
      {saudi.length ? (
        <>
          {saudi.map((e) => (
            <ZatcaCard key={e.entity.id} editable={s.can.edit} entity={e} />
          ))}
          <ZatcaPreviewCard />
        </>
      ) : (
        <SettingsCard
          helper={t("console.commerce.settings.invoicing.zatca.noEntity")}
          title={t("console.commerce.settings.invoicing.zatca.title")}
        />
      )}
    </SettingsPage>
  );
}
