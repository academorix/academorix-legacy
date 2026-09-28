import type { InvoicingEntityView, ZatcaProfile } from "@academorix/api";
import {
  useAdminOrders,
  useInvoicingSettings,
  useUpdateZatcaProfile,
  useZatcaPreview,
} from "@academorix/api/react";
import { parseZatcaQr, ZATCA_QR_TAGS, type OrderId } from "@academorix/domain";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Chip, toast } from "@heroui/react";
import { useMemo, useState } from "react";

import type { FieldValue } from "../crud/types";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
} from "../settings/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { Bound, errorText, fieldErrors, humanize, money } from "./kit";

/*
 * Settings → Invoicing & tax (/settings/invoicing): the business entities that issue
 * invoices (regime, masked VAT / CR, what's missing), which entity each organization
 * and branch invoices through (own or inherited), numbering, the ZATCA (FATOORA)
 * profile of the Saudi entity (national address, prefix, ICV that only goes up,
 * simplified vs standard, onboarding state read-only), and a ZATCA preview for a SAR
 * order with its QR decoded tag by tag.
 */

const TITLE = "Invoicing & tax";
const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

const TAG_NAME: Record<number, string> = Object.fromEntries(
  Object.entries(ZATCA_QR_TAGS).map(([k, v]) => [
    v,
    humanize(k.replace(/([A-Z])/g, "_$1").toLowerCase()),
  ]),
);

function Warn({ items, label }: { items: readonly string[]; label: string }) {
  if (!items.length)
    return (
      <p className="type-small flex items-center gap-1.5 text-success">
        <CircleCheck aria-hidden className="size-3.5" />
        {label}: complete
      </p>
    );
  return (
    <div
      className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
      role="note"
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <TriangleExclamation aria-hidden className="size-3.5" />
        {label}: missing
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
            <Chip.Label>{e.regime.eInvoicing === "zatca" ? "ZATCA" : "UAE e-invoicing"}</Chip.Label>
          </Chip>
        ) : null}
        <span className="type-small ms-auto text-muted">
          {e.entity.country} · {humanize(e.entity.status)}
        </span>
      </div>
      <dl className="type-small grid grid-cols-2 gap-x-6 gap-y-1">
        <div>
          <dt className="text-muted">{e.regime.taxNumberLabel}</dt>
          <dd className="type-data">{e.vatNumberMasked || "—"}</dd>
        </div>
        <div>
          <dt className="text-muted">Commercial registration</dt>
          <dd className="type-data">{e.crNumberMasked || "—"}</dd>
        </div>
      </dl>
      <Warn items={e.missing} label="Tax details" />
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
      e.invoicePrefix = "2–6 capital letters or digits.";
    if (typeof values.nextIcv !== "number" || values.nextIcv < base.nextIcv)
      e.nextIcv = `The counter only goes up (currently ${base.nextIcv}).`;
    if (!/^\d{4}$/.test(String(values.buildingNumber ?? ""))) e.buildingNumber = "4 digits.";
    if (!/^\d{5}$/.test(String(values.postalCode ?? ""))) e.postalCode = "5 digits.";
    return e;
  };

  const save = async () => {
    const e = localErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await update.mutateAsync({ profile: fromForm(base, values) });
      setDraft({});
      toast.success("ZATCA profile saved");
    } catch (err) {
      const fe = fieldErrors(err);
      const mapped: Record<string, string> = {};
      for (const [k, m] of Object.entries(fe)) mapped[k.replace(/^address\./, "")] = m;
      setErrors(mapped);
      toast.danger("Couldn't save", { description: errorText(err) });
    }
  };

  return (
    <SettingsCard
      helper={`${entity.entity.legalName} — FATOORA Phase 2. The signing certificate lives in the vault, never here.`}
      title="ZATCA e-invoicing"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="type-label text-muted">Onboarding</span>
          <Chip
            color={base.onboarding === "production_csid" ? "success" : "default"}
            size="sm"
            variant="soft"
          >
            <Chip.Label>{ONBOARDING[base.onboarding]}</Chip.Label>
          </Chip>
        </div>
        <Warn items={entity.zatcaMissing} label="ZATCA readiness" />
        <SettingsFields
          disabled={!editable}
          errors={errors}
          fields={[
            { name: "enabled", label: "Issue ZATCA e-invoices", kind: "switch", wide: true },
            {
              name: "defaultKind",
              label: "Default invoice type",
              kind: "select",
              options: [
                { id: "simplified", label: "Simplified (B2C, reported within 24 h)" },
                { id: "standard", label: "Standard (B2B, cleared before issue)" },
              ],
            },
            { name: "invoicePrefix", label: "Invoice prefix", kind: "text", placeholder: "INV" },
            {
              name: "nextIcv",
              label: "Next invoice counter (ICV)",
              kind: "number",
              min: base.nextIcv,
              description: "Strictly increasing per device — it can't go down.",
            },
            { name: "street", label: "Street", kind: "text", wide: true },
            { name: "buildingNumber", label: "Building number", kind: "text", placeholder: "1234" },
            { name: "additionalNumber", label: "Additional number", kind: "text" },
            { name: "district", label: "District", kind: "text" },
            { name: "city", label: "City", kind: "text" },
            { name: "postalCode", label: "Postal code", kind: "text", placeholder: "12345" },
          ]}
          values={values as never}
          onChange={(n, v) => {
            setDraft((d) => ({ ...d, [n]: v }));
            setErrors((e) => ({ ...e, [n]: "" }));
          }}
        />
        <p className="type-small text-muted">
          Country: Saudi Arabia (SA) — a Saudi national address is required.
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
      helper="What the tax invoice for a Saudi order would carry, and its QR decoded."
      title="ZATCA preview"
    >
      <div className="space-y-4">
        <Bound
          field={{
            name: "order",
            label: "SAR order",
            kind: "select",
            placeholder: sar.length ? "Choose an order" : "No invoiced SAR orders yet",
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
          <RowsSkeleton label="Building preview" rows={3} />
        ) : null}
        {preview.data ? (
          <>
            {preview.data.ready ? (
              <p className="type-small flex items-center gap-1.5 text-success">
                <CircleCheck aria-hidden className="size-3.5" /> Ready to report
              </p>
            ) : (
              <Warn items={preview.data.missing} label="Before this can be reported" />
            )}
            {d ? (
              <>
                <dl className="type-small grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                  {[
                    ["Number", d.number],
                    ["Type", `${humanize(d.kind)} · ${d.typeCode}`],
                    ["Issued", `${d.issueDate} ${d.issueTime}`],
                    ["ICV", String(d.icv)],
                    ["Net", `${d.totals.net} ${d.currency}`],
                    ["VAT", `${d.totals.vat} ${d.currency}`],
                    ["Total", `${d.totals.total} ${d.currency}`],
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
                    <caption className="type-label pb-1 text-start text-muted">Lines</caption>
                    <thead>
                      <tr className="type-label text-muted">
                        <th className="py-1 text-start font-semibold" scope="col">
                          Item
                        </th>
                        <th className="py-1 text-end font-semibold" scope="col">
                          Net
                        </th>
                        <th className="py-1 text-end font-semibold" scope="col">
                          VAT
                        </th>
                        <th className="py-1 text-end font-semibold" scope="col">
                          Cat.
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
                      QR code (TLV, decoded)
                    </caption>
                    <thead>
                      <tr className="type-label text-muted">
                        <th className="py-1 text-start font-semibold" scope="col">
                          Tag
                        </th>
                        <th className="py-1 text-start font-semibold" scope="col">
                          Field
                        </th>
                        <th className="py-1 text-start font-semibold" scope="col">
                          Value
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {qr.map(([tag, value]) => (
                        <tr key={tag} className="border-t border-separator">
                          <td className="type-data py-1">{tag}</td>
                          <td className="py-1">{TAG_NAME[tag] ?? `Tag ${tag}`}</td>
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
  const q = useInvoicingSettings();
  if (q.isError)
    return (
      <SettingsPage title={TITLE}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </SettingsPage>
    );
  if (!q.data)
    return (
      <SettingsPage title={TITLE}>
        <RowsSkeleton label="Loading invoicing settings" rows={6} />
      </SettingsPage>
    );
  const s = q.data;
  const byId = new Map<string, InvoicingEntityView>(s.entities.map((e) => [e.entity.id, e]));
  const saudi = s.entities.filter((e) => e.regime.eInvoicing === "zatca");

  return (
    <SettingsPage
      description="Who issues your tax invoices, at what VAT, and e-invoicing."
      title={TITLE}
    >
      {!s.can.edit ? (
        <ReadOnlyNote>View only — owners and admins can change tax settings.</ReadOnlyNote>
      ) : null}
      <SettingsCard
        flush
        helper="Legal entities that issue invoices. Add or edit them in Settings → Organization."
        title="Invoicing entities"
      >
        <ul>
          {s.entities.map((e) => (
            <EntityRow key={e.entity.id} e={e} />
          ))}
        </ul>
      </SettingsCard>
      <SettingsCard
        flush
        helper="A branch without its own entity invoices through its parent's."
        title="Who invoices where"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Scope to invoicing entity</caption>
            <thead>
              <tr className="type-label text-muted">
                <th className="px-4 py-2 text-start font-semibold sm:px-5" scope="col">
                  Organization / branch
                </th>
                <th className="px-4 py-2 text-start font-semibold" scope="col">
                  Invoicing entity
                </th>
                <th className="px-4 py-2 text-start font-semibold sm:pe-5" scope="col">
                  VAT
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
                      <span className="type-small ms-2 text-muted">{humanize(sc.kind)}</span>
                    </th>
                    <td className="px-4 py-2">
                      {ent ? ent.entity.legalName : <span className="text-warning">None</span>}
                      <span className="type-small block text-muted">
                        {sc.entityId
                          ? sc.inheritedFrom
                            ? `Inherited from ${sc.inheritedFrom}`
                            : "Own entity"
                          : "No VAT is charged"}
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
      <SettingsCard helper="Set per academy in Settings → General." title="Numbering">
        <dl className="type-small grid grid-cols-3 gap-4">
          {[
            ["Invoices", s.numbering.invoicePrefix],
            ["Credit notes", s.numbering.creditNotePrefix],
            ["Orders", s.numbering.orderPrefix],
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
          helper="Add a Saudi business entity to set up ZATCA (FATOORA) e-invoicing."
          title="ZATCA e-invoicing"
        />
      )}
    </SettingsPage>
  );
}
