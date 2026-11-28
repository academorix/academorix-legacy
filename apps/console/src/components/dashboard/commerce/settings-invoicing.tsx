import { formatBps, formatDate } from "@/components/dashboard/format";
import { isApiError, type InvoicingEntityView, type ZatcaProfile } from "@academorix/api";
import { EmptyState, notify, SummaryTable, Notice } from "@/components/platform";
import {
  useAdminOrders,
  useInvoicingSettings,
  useFlag,
  useFxRates,
  useOnboardZatca,
  useSetFxRate,
  useUpdateZatcaProfile,
  useZatcaPreview,
  useZatcaSandboxCheck,
} from "@academorix/api/react";
import { parseZatcaQr, ZATCA_QR_TAGS, type OrderId } from "@academorix/domain";
import { CircleCheck, CircleExclamation, Clock } from "@gravity-ui/icons";
import { StatusChip } from "@/components/platform/status";
import { Button, Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { Outlet } from "react-router";

import { useLabel, useT } from "@/lib/i18n";

import type { FieldValue } from "../crud";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
} from "../settings/kit";
import { BusinessEntitiesCard } from "../settings/organization-page";
import { sandboxWords, type SandboxWords } from "../settings/money-model";
import {
  AppliesToNewInvoices,
  MoneyFrameworkSections,
  MoneyTabs,
  RefundAndReminderRules,
  useMoneyTabEdited,
} from "../settings/money-tabs";
import { VatStatusCard } from "../settings/vat-status";
import { ErrorNote, RowsSkeleton } from "../ui";
import { Bound, fieldErrors, humanize, money, useCommerceToasts } from "./kit";
import { academyToday } from "../datetime";

/*
 * Settings → Invoicing & tax (/settings/invoicing): the business entities that issue
 * invoices (regime, masked VAT / CR, what's missing), which entity each organization
 * and branch invoices through (own or inherited), numbering, the ZATCA (FATOORA)
 * profile of the Saudi entity (national address, prefix, ICV that only goes up,
 * simplified vs standard), Phase 2 onboarding (the owner enters the OTP from the Fatoora
 * portal; the server makes the key + CSR, runs ZATCA's compliance checks and stores the
 * production CSID — nothing secret reaches this screen), the clearance / reporting queue
 * counts, and a ZATCA preview for a SAR order with its QR decoded tag by tag.
 */

const TITLE = "Invoicing & tax";
const camel = (s: string) => s.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
const pct = formatBps;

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
    <Notice kind="warning" title={t("console.commerce.settings.invoicing.warn.missing", { label })}>
      <ul className="mt-1 list-disc ps-5">
        {items.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </Notice>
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

// ZATCA onboarding: tone + icon per step (S7); not started is a warning, not a grey pill.
const ONBOARDING_STYLE: Record<
  ZatcaProfile["onboarding"],
  { tone: "success" | "warning" | "accent"; icon: typeof CircleCheck }
> = {
  not_started: { tone: "warning", icon: CircleExclamation },
  compliance_csid: { tone: "accent", icon: Clock },
  production_csid: { tone: "success", icon: CircleCheck },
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
          <StatusChip
            {...ONBOARDING_STYLE[base.onboarding]}
            label={t.dynamic(
              `console.commerce.settings.invoicing.onboarding.${camel(base.onboarding)}`,
              ONBOARDING[base.onboarding],
            )}
          />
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

// --- ZATCA Phase 2 onboarding ------------------------------------------------------------------------

function ZatcaOnboardingCard({
  entity,
  editable,
  environment,
  queue,
}: {
  entity: InvoicingEntityView;
  editable: boolean;
  environment: string;
  queue: Readonly<Record<string, number>>;
}) {
  const t = useT();
  const { errorText } = useCommerceToasts();
  const onboard = useOnboardZatca();
  const sandbox = useZatcaSandboxCheck();
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [checked, setChecked] = useState<SandboxWords | null>(null);
  const csid = entity.zatcaCsid;
  const ready = entity.zatcaMissing.length === 0;
  const counts = Object.entries(queue).filter(([, n]) => n > 0);

  const submit = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setError(t("console.commerce.settings.invoicing.onboard.otpInvalid"));
      return;
    }
    // A renewal replaces the certificate: an older check result no longer describes it.
    setChecked(null);
    try {
      await onboard.mutateAsync({ entityId: entity.entity.id, otp });
      setOtp("");
      notify.success(t("console.commerce.settings.invoicing.onboard.toast.done"));
    } catch (err) {
      notify.danger(t("console.commerce.settings.invoicing.onboard.toast.failed"), {
        description: errorText(err),
      });
    }
  };

  const check = async () => {
    setChecked(null);
    try {
      const r = await sandbox.mutateAsync({ entityId: entity.entity.id });
      setChecked(sandboxWords(r));
    } catch (err) {
      setChecked(null);
      notify.danger(t("console.commerce.settings.invoicing.onboard.toast.sandboxFailed"), {
        description: errorText(err),
      });
    }
  };

  return (
    <SettingsCard
      helper={t("console.commerce.settings.invoicing.onboard.helper", {
        entity: entity.entity.legalName,
      })}
      title={t("console.commerce.settings.invoicing.onboard.title")}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip
            icon={csid ? CircleCheck : CircleExclamation}
            label={
              csid
                ? t("console.commerce.settings.invoicing.onboard.live")
                : t("console.commerce.settings.invoicing.onboard.notOnboarded")
            }
            tone={csid ? "success" : "warning"}
          />
          <span className="type-small text-muted">
            {t("console.commerce.settings.invoicing.onboard.environment", { environment })}
          </span>
          {csid ? (
            <span className="type-small text-muted">
              {t("console.commerce.settings.invoicing.onboard.expires", {
                date: csid.expiresAt.slice(0, 10),
              })}
            </span>
          ) : null}
        </div>
        {csid ? (
          <p className="type-small flex items-center gap-1.5 text-success">
            <CircleCheck aria-hidden className="size-3.5" />
            {t("console.commerce.settings.invoicing.onboard.checks", {
              passed: csid.checks.filter((c) => c.status !== "ERROR").length,
              total: csid.checks.length,
            })}
          </p>
        ) : null}
        <ol className="type-small list-decimal space-y-1 ps-5 text-muted">
          <li>{t("console.commerce.settings.invoicing.onboard.step1")}</li>
          <li>{t("console.commerce.settings.invoicing.onboard.step2")}</li>
          <li>{t("console.commerce.settings.invoicing.onboard.step3")}</li>
        </ol>
        {!ready ? (
          <Warn
            items={entity.zatcaMissing}
            label={t("console.commerce.settings.invoicing.onboard.before")}
          />
        ) : null}
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <Bound
              error={error}
              field={{
                name: "otp",
                label: t("console.commerce.settings.invoicing.onboard.otp"),
                kind: "text",
                placeholder: "123456",
                description: t("console.commerce.settings.invoicing.onboard.otpHint"),
              }}
              value={otp}
              onChange={(v) => {
                setOtp(
                  String(v ?? "")
                    .replace(/\D/g, "")
                    .slice(0, 6),
                );
                setError(undefined);
              }}
            />
          </div>
          <Button
            isDisabled={!editable || !ready || onboard.isPending}
            onPress={() => void submit()}
          >
            {onboard.isPending
              ? t("console.commerce.settings.invoicing.onboard.working")
              : csid
                ? t("console.commerce.settings.invoicing.onboard.renew")
                : t("console.commerce.settings.invoicing.onboard.submit")}
          </Button>
          {csid && environment !== "production" ? (
            <Button
              isDisabled={!editable || sandbox.isPending || onboard.isPending}
              variant="secondary"
              onPress={() => void check()}
            >
              {t("console.commerce.settings.invoicing.onboard.sandbox")}
            </Button>
          ) : null}
        </div>
        {checked ? (
          <div className="space-y-1" data-testid="zatca-sandbox-result" role="status">
            <p
              className={`type-small flex items-center gap-1.5 font-medium ${
                checked.tone === "success"
                  ? "text-success"
                  : checked.tone === "warning"
                    ? "text-warning"
                    : checked.tone === "danger"
                      ? "text-danger"
                      : "text-muted"
              }`}
            >
              {/* Y2: an outcome the console does not know is neither a pass nor a failure. */}
              {checked.icon === "check" ? (
                <CircleCheck aria-hidden className="size-4" />
              ) : checked.icon === "clock" ? (
                <Clock aria-hidden className="size-4" />
              ) : (
                <CircleExclamation aria-hidden className="size-4" />
              )}
              {t(`console.money.r119.zatca.sandbox.${checked.outcome}`)}
            </p>
            {checked.messages.length ? (
              <ul className="type-small list-disc ps-9 text-muted">
                {checked.messages.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {counts.length ? (
          <p className="type-small text-muted">
            {t("console.commerce.settings.invoicing.onboard.queue")}{" "}
            {counts
              .map(
                ([status, n]) =>
                  `${n} ${t.dynamic(`console.commerce.settings.invoicing.onboard.status.${status}`, humanize(status))}`,
              )
              .join(" · ")}
          </p>
        ) : null}
      </div>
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
        {preview.isError ? (
          <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />
        ) : null}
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
                <div className="space-y-1">
                  <p className="type-label text-muted">
                    {t("console.commerce.settings.invoicing.preview.lines")}
                  </p>
                  <SummaryTable
                    caption={t("console.commerce.settings.invoicing.preview.lines")}
                    columns={[
                      {
                        id: "item",
                        header: t("console.commerce.settings.invoicing.preview.item"),
                        cell: (l) => `${l.name} × ${l.quantity}`,
                      },
                      {
                        id: "net",
                        header: t("console.commerce.settings.invoicing.preview.net"),
                        align: "end",
                        cell: (l) => l.netAmount,
                      },
                      {
                        id: "vat",
                        header: t("console.commerce.settings.invoicing.preview.vat"),
                        align: "end",
                        cell: (l) => `${l.vatAmount} (${l.vatRate}%)`,
                      },
                      {
                        id: "category",
                        header: t("console.commerce.settings.invoicing.preview.category"),
                        align: "end",
                        cell: (l) => l.vatCategory,
                      },
                    ]}
                    getRowId={(l) => String(l.id)}
                    minWidth={420}
                    rows={d.lines}
                  />
                </div>
                {qr ? (
                  <div className="space-y-1">
                    <p className="type-label text-muted">
                      {t("console.commerce.settings.invoicing.preview.qr")}
                    </p>
                    <SummaryTable
                      caption={t("console.commerce.settings.invoicing.preview.qr")}
                      columns={[
                        {
                          id: "tag",
                          header: t("console.commerce.settings.invoicing.preview.tag"),
                          cell: ([tag]) => tag,
                        },
                        {
                          id: "field",
                          header: t("console.commerce.settings.invoicing.preview.field"),
                          cell: ([tag]) =>
                            TAG_NAME[tag]
                              ? t.dynamic(
                                  `console.commerce.settings.invoicing.qrTag.${TAG_NAME[tag][0]}`,
                                  TAG_NAME[tag][1],
                                )
                              : t("console.commerce.settings.invoicing.preview.tagN", { tag }),
                        },
                        {
                          id: "value",
                          header: t("console.commerce.settings.invoicing.preview.value"),
                          cell: ([, value]) => (
                            <span className="[overflow-wrap:anywhere]">{value}</span>
                          ),
                        },
                      ]}
                      getRowId={([tag]) => String(tag)}
                      minWidth={360}
                      rows={qr}
                    />
                  </div>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </SettingsCard>
  );
}

// --- exchange rates (row 2.48) ------------------------------------------------------------------

/**
 * Rates finance staff enter for a currency the ECB does not publish (KWD), into the reporting
 * currency from a day on. Shown only to finance.manage holders (the server answers the rest with
 * permission_denied, and the same permission writes); append-only, so a correction is a newer entry.
 */
function FxRatesCard() {
  const t = useT();
  const { errorText } = useCommerceToasts();
  const q = useFxRates();
  const set = useSetFxRate();
  const today = academyToday();
  const [from, setFrom] = useState("");
  const [rate, setRate] = useState<number | null>(null);
  const [rateDate, setRateDate] = useState(today);
  const [error, setError] = useState<{ from?: string; rate?: string; rateDate?: string }>({});

  if (isApiError(q.error, "permission_denied")) return null;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data)
    return <RowsSkeleton label={t("console.commerce.settings.invoicing.fx.loading")} rows={2} />;
  const v = q.data;

  const submit = async () => {
    const e: typeof error = {};
    if (!/^[A-Z]{3}$/.test(from))
      e.from = t("console.commerce.settings.invoicing.fx.currencyInvalid");
    else if (from === v.reportingCurrency)
      e.from = t("console.commerce.settings.invoicing.fx.sameCurrency");
    if (!rate || rate <= 0) e.rate = t("console.commerce.settings.invoicing.fx.rateInvalid");
    if (!rateDate || rateDate > today)
      e.rateDate = t("console.commerce.settings.invoicing.fx.dateInvalid");
    setError(e);
    if (e.from || e.rate || e.rateDate) return;
    try {
      const r = await set.mutateAsync({ from, rate: rate!, rateDate });
      setFrom("");
      setRate(null);
      notify.success(
        t("console.commerce.settings.invoicing.fx.toast.saved", { count: r.converted }),
      );
    } catch (err) {
      notify.danger(t("console.commerce.settings.invoicing.fx.toast.failed"), {
        description: errorText(err),
      });
    }
  };

  return (
    <SettingsCard
      helper={t("console.commerce.settings.invoicing.fx.helperConverts", {
        currency: v.reportingCurrency,
      })}
      title={t("console.commerce.settings.invoicing.fx.title")}
    >
      <div className="space-y-4">
        {v.unconverted.length ? (
          <Warn
            items={v.unconverted.map((u) =>
              t("console.commerce.settings.invoicing.fx.unconvertedRow", {
                currency: u.currency,
                count: u.count,
              }),
            )}
            label={t("console.commerce.settings.invoicing.fx.unconverted")}
          />
        ) : null}
        {v.rates.length ? (
          <SummaryTable
            caption={t("console.commerce.settings.invoicing.fx.title")}
            columns={[
              {
                id: "pair",
                header: t("console.commerce.settings.invoicing.fx.col.pair"),
                cell: (r) => `${r.from} → ${r.to}`,
              },
              {
                id: "rate",
                header: t("console.commerce.settings.invoicing.fx.col.rate"),
                cell: (r) => String(r.rate),
              },
              {
                id: "from",
                header: t("console.commerce.settings.invoicing.fx.col.from"),
                cell: (r) => formatDate(r.rateDate),
              },
              {
                id: "set",
                header: t("console.commerce.settings.invoicing.fx.col.set"),
                cell: (r) => formatDate(r.setAt),
              },
            ]}
            getRowId={(r, i) => `${r.from}-${r.rateDate}-${i}`}
            minWidth={420}
            rows={v.rates}
          />
        ) : (
          <EmptyState
            className="py-4"
            pictogram="report"
            title={t("console.commerce.settings.invoicing.fx.empty")}
            why={t("console.commerce.settings.invoicing.fx.emptyWhy")}
          />
        )}
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-32">
            <Bound
              error={error.from}
              field={{
                name: "from",
                label: t("console.commerce.settings.invoicing.fx.currency"),
                kind: "text",
                placeholder: t("console.commerce.settings.invoicing.fx.currencyPlaceholder"),
              }}
              value={from}
              onChange={(x) => {
                setFrom(
                  String(x ?? "")
                    .toUpperCase()
                    .replace(/[^A-Z]/g, "")
                    .slice(0, 3),
                );
                setError((p) => ({ ...p, from: undefined }));
              }}
            />
          </div>
          <div className="w-44">
            <Bound
              error={error.rate}
              field={{
                name: "rate",
                label: t("console.commerce.settings.invoicing.fx.rate", {
                  currency: v.reportingCurrency,
                }),
                kind: "number",
                min: 0,
              }}
              value={rate}
              onChange={(x) => {
                setRate(x === null || x === "" ? null : Number(x));
                setError((p) => ({ ...p, rate: undefined }));
              }}
            />
          </div>
          <div className="w-44">
            <Bound
              error={error.rateDate}
              field={{
                name: "rateDate",
                label: t("console.commerce.settings.invoicing.fx.date"),
                kind: "date",
              }}
              value={rateDate}
              onChange={(x) => {
                setRateDate(String(x ?? ""));
                setError((p) => ({ ...p, rateDate: undefined }));
              }}
            />
          </div>
          <Button isDisabled={set.isPending} onPress={() => void submit()}>
            {set.isPending
              ? t("console.commerce.settings.invoicing.fx.working")
              : t("console.commerce.settings.invoicing.fx.submit")}
          </Button>
        </div>
      </div>
    </SettingsCard>
  );
}

// --- page -------------------------------------------------------------------------------------

export function InvoicingSettingsPage() {
  const t = useT();
  const v2 = useFlag("console.shell.v2");
  const label = useLabel()("settings.item", "invoicing", TITLE);
  const title = v2 ? t("console.money.r119.tab.invoicing") : label;
  // What the page saves to (ACA-2645 r3): under the new shell the scope the Invoicing tab's sections
  // follow (its entity and VAT cards stay academy-wide); the old shell's page has no sections, only
  // the academy's entities, VAT status and exchange rates: academy-wide.
  const sections = useMoneyTabEdited("invoicing");
  const editing = v2 ? sections : "academy-wide";
  const q = useInvoicingSettings();
  if (q.isError)
    return (
      <SettingsPage editing={editing} title={title}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </SettingsPage>
    );
  if (!q.data)
    return (
      <SettingsPage editing={editing} title={title}>
        <RowsSkeleton label={t("console.commerce.settings.invoicing.loading")} rows={6} />
      </SettingsPage>
    );
  const s = q.data;
  const byId = new Map<string, InvoicingEntityView>(s.entities.map((e) => [e.entity.id, e]));
  const saudi = s.entities.filter((e) => e.regime.eInvoicing === "zatca");

  return (
    <SettingsPage
      description={t("console.commerce.settings.invoicing.description")}
      editing={editing}
      title={title}
    >
      {!s.can.edit ? (
        <ReadOnlyNote>{t("console.commerce.settings.invoicing.readOnly")}</ReadOnlyNote>
      ) : null}
      {v2 ? (
        <>
          <MoneyTabs tab="invoicing" />
          <AppliesToNewInvoices for="invoicing" />
        </>
      ) : null}
      <VatStatusCard editable={s.can.edit} />
      <BusinessEntitiesCard />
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
        <SummaryTable
          caption={t("console.commerce.settings.invoicing.where.caption")}
          columns={[
            {
              id: "scope",
              header: t("console.commerce.settings.invoicing.where.scope"),
              cell: (sc) => (
                <>
                  <span style={{ paddingInlineStart: `${sc.depth * 16}px` }}>{sc.name}</span>
                  <span className="type-small ms-2 text-muted">
                    {t.dynamic(`scope.${sc.kind}.one`, humanize(sc.kind))}
                  </span>
                </>
              ),
            },
            {
              id: "entity",
              header: t("console.commerce.settings.invoicing.where.entity"),
              cell: (sc) => {
                const ent = sc.entityId ? byId.get(sc.entityId) : undefined;
                return (
                  <>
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
                  </>
                );
              },
            },
            {
              id: "vat",
              header: t("console.commerce.settings.invoicing.where.vat"),
              cell: (sc) => (sc.regime ? `${sc.regime.name} · ${pct(sc.regime.rateBps)}` : "—"),
            },
          ]}
          getRowId={(sc) => sc.scopeId}
          rows={s.scopes}
        />
      </SettingsCard>
      {v2 ? (
        <>
          <MoneyFrameworkSections tab="invoicing" />
          <RefundAndReminderRules />
        </>
      ) : null}
      {v2 ? null : (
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
                <dd className="type-data type-body">{v}</dd>
              </div>
            ))}
          </dl>
        </SettingsCard>
      )}
      <FxRatesCard />
      {saudi.length ? (
        <>
          {saudi.map((e) => (
            <ZatcaCard key={e.entity.id} editable={s.can.edit} entity={e} />
          ))}
          {saudi.map((e) => (
            <ZatcaOnboardingCard
              key={`onboard-${e.entity.id}`}
              editable={s.can.edit}
              entity={e}
              environment={s.zatcaEnvironment}
              queue={s.zatcaSubmissions}
            />
          ))}
          <ZatcaPreviewCard />
        </>
      ) : (
        <SettingsCard
          helper={t("console.commerce.settings.invoicing.zatca.noEntity")}
          title={t("console.commerce.settings.invoicing.zatca.title")}
        />
      )}
      <Outlet />
    </SettingsPage>
  );
}
