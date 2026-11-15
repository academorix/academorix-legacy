import {
  isApiError,
  type AgeBand,
  type PortalAthleteRow,
  type PortalCredentialKey,
  type PortalIncidentFigures,
  type PortalReceipt,
  type PortalReportForm,
  type PortalStaffFigures,
  type SportKey,
} from "@academorix/oversight-api";
import {
  usePortalHome,
  usePortalReportForm,
  useSubmitPortalReport,
} from "@academorix/oversight-api/react";
import { CircleCheck } from "@gravity-ui/icons";
import { Stepper } from "@heroui-pro/react/stepper";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Input,
  Label,
  NumberField,
  TextField,
} from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { DataTable } from "@/components/data-table";
import { CountValue, Fact, Facts, Panel, QueryState } from "@/components/kit";
import { Notice } from "@/components/notice";
import { Ltr } from "@/components/public-layout";
import { useFmt } from "@/lib/format";
import { useI18n, type AppKey } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { usePublicContext, usePublicWords } from "@/lib/public";

/*
 * The quarterly report on the free portal (design canvas, board PortalSubmit): four steps of
 * counts, never a name. The academy enters the true numbers, small ones included; the server
 * suppresses on receipt, and the done state prints what the authority will see exactly as the
 * answer carries it. Refusals (totals that do not add up, anything that looks like a name) are
 * the server's, shown beside the field they name.
 */

type Step = PortalReportForm["steps"][number];

const CREDENTIALS: readonly PortalCredentialKey[] = [
  "background_check",
  "coaching_licence",
  "first_aid",
  "safeguarding_training",
];
const INCIDENTS: readonly (keyof PortalIncidentFigures)[] = [
  "injury",
  "illness",
  "behaviour",
  "nearMiss",
];

const STEP_TITLE: Record<Step, AppKey> = {
  athletes: "oversight.portal.report.step.athletes",
  staff: "oversight.portal.report.step.staff",
  incidents: "oversight.portal.report.step.incidents",
  declaration: "oversight.portal.report.step.declaration",
};

/** The catalogue message for a field the server refused. */
function errorKey(field: string): AppKey {
  if (/^staff\.(fullyVerified|credentials)/.test(field))
    return "oversight.portal.report.error.staff";
  if (field === "declaration.confirmed") return "oversight.portal.report.error.confirm";
  if (field === "declaration.signedBy") return "oversight.portal.report.error.signedBy";
  return "oversight.portal.report.error.whole";
}

/** A whole number, 0 or more. With `quiet`, the label is the accessible name only (a table cell). */
function CountField({
  label,
  value,
  onChange,
  error,
  quiet = false,
  description,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  error?: string;
  quiet?: boolean;
  description?: ReactNode;
}) {
  return (
    <NumberField
      fullWidth
      aria-label={quiet ? label : undefined}
      formatOptions={{ maximumFractionDigits: 0 }}
      isInvalid={Boolean(error)}
      minValue={0}
      value={value}
      onChange={(v) => onChange(Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0)}
    >
      {quiet ? null : <Label>{label}</Label>}
      <NumberField.Group className="min-h-11">
        <NumberField.Input className="w-full text-base" inputMode="numeric" />
      </NumberField.Group>
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </NumberField>
  );
}

function Done({
  receipt,
  form,
  authority,
  period,
}: {
  receipt: PortalReceipt;
  form: PortalReportForm;
  authority: string;
  period: string;
}) {
  const { t, td } = useI18n();
  const { n, date, time } = useFmt();
  const navigate = useNavigate();
  const sees = receipt.authoritySees;
  type Row = { id: string; label: string } & PortalReceipt["authoritySees"]["totals"];
  const rows: Row[] = [
    ...sees.rows.map((r) => ({
      id: `band-${r.ageBand}`,
      label: td(`oversight.age.${r.ageBand}`, r.ageBand),
      girls: r.girls,
      boys: r.boys,
      total: r.total,
    })),
    {
      // Not "total": a row may not share its id with a column.
      id: "all",
      label: t("oversight.portal.report.athletes.total"),
      ...sees.totals,
    },
  ];
  return (
    <div className="space-y-5">
      <Notice kind="success" role="status" title={t("oversight.portal.report.done.title")}>
        {t("oversight.portal.report.done.body", {
          authority,
          period,
          date: date(receipt.receivedAt),
          time: time(receipt.receivedAt),
          name: receipt.signedBy,
        })}
      </Notice>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title={t("oversight.portal.report.done.next.title")}>
          <Facts>
            <Fact label={t("oversight.portal.report.done.reference")}>
              <Ltr className="font-medium">{receipt.reference}</Ltr>
            </Fact>
          </Facts>
          <p className="mt-3 text-sm">
            {t("oversight.portal.report.done.next.body", {
              authority,
              days: receipt.checkedWithinWorkingDays,
            })}
          </p>
          <h3 className="mt-4 text-sm font-semibold">
            {t("oversight.portal.report.done.fix.title")}
          </h3>
          <p className="text-sm text-muted">
            {t("oversight.portal.report.done.fix.body", { authority })}
          </p>
          <Button
            className="mt-4 min-h-11"
            variant="primary"
            onPress={() => void navigate("/portal")}
          >
            {t("oversight.portal.report.done.home")}
          </Button>
        </Panel>
        <Panel title={t("oversight.portal.report.done.sees.title", { authority })}>
          <DataTable
            caption={t("oversight.portal.report.done.sees.title", { authority })}
            columns={[
              {
                id: "age",
                header: t("oversight.portal.report.done.sees.age"),
                render: (r: Row) => r.label,
              },
              {
                id: "girls",
                header: t("oversight.portal.report.athletes.girls"),
                align: "end",
                render: (r: Row) => <CountValue value={r.girls} />,
              },
              {
                id: "boys",
                header: t("oversight.portal.report.athletes.boys"),
                align: "end",
                render: (r: Row) => <CountValue value={r.boys} />,
              },
              {
                id: "total",
                header: t("oversight.portal.report.athletes.total"),
                align: "end",
                render: (r: Row) => <CountValue value={r.total} />,
              },
            ]}
            getRowId={(r) => r.id}
            minWidth={320}
            rows={rows}
          />
          <p className="mt-3 text-sm text-muted">
            {t("oversight.portal.report.done.sees.hidden", {
              floor: form.floor,
              underFloor: n(sees.hidden.underFloor),
              secondary: n(sees.hidden.secondary),
            })}{" "}
            {t("oversight.portal.report.done.sees.note", { authority })}
          </p>
        </Panel>
      </div>
    </div>
  );
}

function Report({ form }: { form: PortalReportForm }) {
  const { t, td, text } = useI18n();
  const { n, date } = useFmt();
  const context = usePublicContext();
  const words = usePublicWords(context);
  const home = usePortalHome();
  const submit = useSubmitPortalReport();
  const authority = words.authority;
  const period = words.period(form.period);
  const academyName = home.data ? text(home.data.academy.name) : "";

  // Every sport and age band has a row, in the form's order: the indexes the server names.
  const [rows, setRows] = useState<PortalAthleteRow[]>(() =>
    form.athletes.sports.flatMap((sport) =>
      form.athletes.ageBands.map((ageBand) => {
        const found = form.athletes.rows.find((r) => r.sport === sport && r.ageBand === ageBand);
        return { sport, ageBand, girls: found?.girls ?? 0, boys: found?.boys ?? 0 };
      }),
    ),
  );
  const [total, setTotal] = useState(form.athletes.total);
  const [staff, setStaff] = useState<PortalStaffFigures>(form.staff);
  const [incidents, setIncidents] = useState<PortalIncidentFigures>(form.incidents.byKind);
  const [confirmed, setConfirmed] = useState(false);
  const [signedBy, setSignedBy] = useState("");
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [namesField, setNamesField] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PortalReceipt | null>(null);

  const steps = form.steps;
  const current = steps[step] ?? "athletes";
  const stepName = (s: Step) => t(STEP_TITLE[s]);
  const added = rows.reduce((sum, r) => sum + r.girls + r.boys, 0);
  const incidentsTotal = INCIDENTS.reduce((sum, k) => sum + incidents[k], 0);
  const setRow = (sport: SportKey, ageBand: AgeBand, who: "girls" | "boys", value: number) =>
    setRows((prev) =>
      prev.map((r) => (r.sport === sport && r.ageBand === ageBand ? { ...r, [who]: value } : r)),
    );
  const rowIndex = (sport: SportKey, ageBand: AgeBand) =>
    rows.findIndex((r) => r.sport === sport && r.ageBand === ageBand);

  const send = () => {
    setErrors(new Map());
    setNamesField(null);
    submit.mutate(
      {
        athletes: { rows, total },
        staff,
        incidents,
        // The server refuses a report that is not confirmed; the box is sent as it stands.
        declaration: { confirmed: confirmed as true, signedBy },
      },
      {
        onSuccess: (answer) => {
          setReceipt(answer);
          notify.success(t("oversight.portal.report.done.toast"));
          window.scrollTo(0, 0);
        },
        onError: (error) => {
          if (isApiError(error, "failed_precondition") && error.reason === "names_not_accepted") {
            setNamesField(error.details[0]?.field ?? "");
            notify.error(t("oversight.portal.report.error.names.title"));
          } else if (isApiError(error, "invalid_argument") && error.details.length) {
            const mismatch = error.reason === "totals_mismatch";
            setErrors(
              new Map(
                error.details.map((d) => [
                  d.field,
                  mismatch && d.field === "athletes.total"
                    ? t("oversight.portal.report.athletes.mismatch", {
                        rows: n(added),
                        total: n(total),
                      })
                    : t(errorKey(d.field)),
                ]),
              ),
            );
            // Go to the first step the server found a problem on.
            const first = steps.findIndex((s) =>
              error.details.some((d) => d.field.startsWith(`${s}.`)),
            );
            if (first >= 0) setStep(first);
            notify.error(t("oversight.portal.report.error.fields"));
          } else notify.error(t("oversight.portal.report.error.generic"));
        },
      },
    );
  };

  if (receipt)
    return (
      <div className="space-y-5">
        <header>
          <h1 className="type-page-title">{t("oversight.portal.report.title")}</h1>
        </header>
        <Done authority={authority} form={form} period={period} receipt={receipt} />
      </div>
    );

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="type-page-title">{t("oversight.portal.report.title")}</h1>
        <p className="text-muted">
          {t("oversight.portal.report.head", {
            academy: academyName,
            period,
            date: date(form.dueOn),
          })}
        </p>
      </header>

      {form.status === "in_review" ? (
        <Notice kind="info" title={t("oversight.portal.report.inReview", { authority })} />
      ) : null}

      <div>
        <Stepper
          aria-label={t("oversight.portal.report.steps")}
          size="sm"
          currentStep={step}
          onStepChange={setStep}
        >
          {steps.map((s) => (
            <Stepper.Step key={s}>
              <Stepper.Indicator />
              <Stepper.Content>
                <Stepper.Title className="text-xs sm:text-sm">{stepName(s)}</Stepper.Title>
              </Stepper.Content>
              <Stepper.Separator />
            </Stepper.Step>
          ))}
        </Stepper>
      </div>

      {namesField !== null ? (
        <Notice kind="danger" role="alert" title={t("oversight.portal.report.error.names.title")}>
          {t("oversight.portal.report.error.names.body")} <Ltr>{namesField}</Ltr>
        </Notice>
      ) : null}

      {current === "athletes" ? (
        <Panel title={t("oversight.portal.report.athletes.title")}>
          <div className="space-y-5">
            <p className="text-sm text-muted">{t("oversight.portal.report.athletes.hint")}</p>
            {form.athletes.sports.map((sport) => {
              const sportName = td(`oversight.sport.${sport}`, sport);
              const own = rows.filter((r) => r.sport === sport);
              const girls = own.reduce((sum, r) => sum + r.girls, 0);
              const boys = own.reduce((sum, r) => sum + r.boys, 0);
              return (
                <fieldset key={sport} className="space-y-2">
                  <legend className="font-semibold">
                    {t("oversight.portal.report.athletes.sport", {
                      sport: sportName,
                      date: date(form.athletes.agesOn),
                    })}
                  </legend>
                  <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)] items-center gap-x-2 gap-y-2 text-sm">
                    <span aria-hidden className="text-muted">
                      {t("oversight.portal.report.athletes.band")}
                    </span>
                    <span aria-hidden className="text-muted">
                      {t("oversight.portal.report.athletes.girls")}
                    </span>
                    <span aria-hidden className="text-muted">
                      {t("oversight.portal.report.athletes.boys")}
                    </span>
                    <span aria-hidden className="text-end text-muted">
                      {t("oversight.portal.report.athletes.total")}
                    </span>
                    {own.map((r) => {
                      const bandName = td(`oversight.age.${r.ageBand}`, r.ageBand);
                      const at = `athletes.rows[${rowIndex(r.sport, r.ageBand)}]`;
                      return (
                        <div key={r.ageBand} className="contents">
                          <span className="font-medium">{bandName}</span>
                          {(["girls", "boys"] as const).map((who) => (
                            <CountField
                              key={who}
                              quiet
                              error={errors.get(`${at}.${who}`) ?? errors.get(at)}
                              label={t("oversight.portal.report.athletes.cell", {
                                who: t(`oversight.portal.report.athletes.${who}`),
                                band: bandName,
                                sport: sportName,
                              })}
                              value={r[who]}
                              onChange={(v) => setRow(r.sport, r.ageBand, who, v)}
                            />
                          ))}
                          <span className="text-end font-medium">{n(r.girls + r.boys)}</span>
                        </div>
                      );
                    })}
                    <span className="border-t border-separator pt-2 font-semibold">
                      {t("oversight.portal.report.athletes.total")}
                    </span>
                    <span className="border-t border-separator pt-2 font-semibold">{n(girls)}</span>
                    <span className="border-t border-separator pt-2 font-semibold">{n(boys)}</span>
                    <span className="border-t border-separator pt-2 text-end font-semibold">
                      {n(girls + boys)}
                    </span>
                  </div>
                </fieldset>
              );
            })}
            <div className="max-w-sm">
              <CountField
                description={
                  added === total ? (
                    <span className="inline-flex items-center gap-1.5">
                      <CircleCheck aria-hidden className="size-4 text-success" />
                      {t("oversight.portal.report.athletes.matches")}
                    </span>
                  ) : (
                    t("oversight.portal.report.athletes.mismatch", {
                      rows: n(added),
                      total: n(total),
                    })
                  )
                }
                error={errors.get("athletes.total") ?? errors.get("athletes.rows")}
                label={t("oversight.portal.report.athletes.totalField")}
                value={total}
                onChange={setTotal}
              />
            </div>
            <Notice
              kind="info"
              title={t("oversight.portal.report.athletes.floor", { authority, floor: form.floor })}
            />
          </div>
        </Panel>
      ) : null}

      {current === "staff" ? (
        <Panel title={t("oversight.portal.report.staff.title")}>
          <div className="space-y-4">
            <p className="text-sm text-muted">{t("oversight.portal.report.staff.hint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <CountField
                error={errors.get("staff.total")}
                label={t("oversight.portal.report.staff.total")}
                value={staff.total}
                onChange={(v) => setStaff((s) => ({ ...s, total: v }))}
              />
              <CountField
                error={errors.get("staff.fullyVerified")}
                label={t("oversight.portal.report.staff.verified")}
                value={staff.fullyVerified}
                onChange={(v) => setStaff((s) => ({ ...s, fullyVerified: v }))}
              />
              {CREDENTIALS.map((c) => (
                <CountField
                  key={c}
                  error={errors.get(`staff.credentials.${c}`)}
                  label={t(`oversight.credential.${c}`)}
                  value={staff.credentials[c]}
                  onChange={(v) =>
                    setStaff((s) => ({ ...s, credentials: { ...s.credentials, [c]: v } }))
                  }
                />
              ))}
            </div>
          </div>
        </Panel>
      ) : null}

      {current === "incidents" ? (
        <Panel title={t("oversight.portal.report.incidents.title")}>
          <div className="space-y-4">
            <p className="text-sm text-muted">
              {t("oversight.portal.report.incidents.since", {
                date: date(form.incidents.since),
              })}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {INCIDENTS.map((k) => (
                <CountField
                  key={k}
                  error={errors.get(`incidents.${k}`)}
                  label={t(`oversight.incident.kind.${k}`)}
                  value={incidents[k]}
                  onChange={(v) => setIncidents((s) => ({ ...s, [k]: v }))}
                />
              ))}
            </div>
          </div>
        </Panel>
      ) : null}

      {current === "declaration" ? (
        <Panel title={t("oversight.portal.report.declaration.title")}>
          <div className="space-y-4">
            <ul className="divide-y divide-separator rounded-md bg-surface-secondary">
              {(
                [
                  [
                    "athletes",
                    stepName("athletes"),
                    t("oversight.portal.report.declaration.athletes", {
                      total: n(total),
                      bands: form.athletes.ageBands.length,
                    }),
                  ],
                  [
                    "staff",
                    stepName("staff"),
                    t("oversight.portal.report.declaration.staff", {
                      total: n(staff.total),
                      verified: n(staff.fullyVerified),
                    }),
                  ],
                  [
                    "incidents",
                    t("oversight.portal.report.declaration.incidentsSince", {
                      date: date(form.incidents.since),
                    }),
                    t("oversight.portal.report.declaration.incidents", {
                      total: n(incidentsTotal),
                    }),
                  ],
                ] as const
              ).map(([key, label, value]) => (
                <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-muted">{label}</p>
                    <p className="font-medium">{value}</p>
                  </div>
                  <Button
                    aria-label={t("oversight.portal.report.declaration.changeLabel", {
                      step: stepName(key),
                    })}
                    className="min-h-11"
                    size="sm"
                    variant="ghost"
                    onPress={() => setStep(steps.indexOf(key))}
                  >
                    {t("oversight.portal.report.declaration.change")}
                  </Button>
                </li>
              ))}
            </ul>

            <div className="space-y-1">
              <Checkbox
                className="flex-row items-start gap-2.5"
                isInvalid={errors.has("declaration.confirmed")}
                isSelected={confirmed}
                onChange={setConfirmed}
              >
                <Checkbox.Control className="mt-0.5">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Checkbox.Content>
                  {t("oversight.portal.report.declaration.confirm", {
                    authority,
                    date: date(form.declaration.takenOn),
                  })}
                </Checkbox.Content>
              </Checkbox>
              {errors.get("declaration.confirmed") ? (
                <p className="text-sm text-danger" role="alert">
                  {errors.get("declaration.confirmed")}
                </p>
              ) : null}
            </div>

            <TextField
              fullWidth
              isRequired
              className="max-w-sm"
              isInvalid={errors.has("declaration.signedBy")}
              value={signedBy}
              onChange={setSignedBy}
            >
              <Label>{t("oversight.portal.report.declaration.signer")}</Label>
              <Input autoComplete="name" className="min-h-11 text-base" />
              <Description>
                {t("oversight.portal.report.declaration.signerHint", {
                  name: text(form.declaration.signer),
                  academy: academyName,
                })}
              </Description>
              {errors.get("declaration.signedBy") ? (
                <FieldError>{errors.get("declaration.signedBy")}</FieldError>
              ) : null}
            </TextField>
          </div>
        </Panel>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted" role="status">
          {t("oversight.portal.report.stepOf", { step: n(step + 1), total: n(steps.length) })}
        </p>
        <div className="flex flex-wrap gap-2">
          {step > 0 ? (
            <Button className="min-h-11" variant="secondary" onPress={() => setStep(step - 1)}>
              {t("oversight.portal.report.back")}
            </Button>
          ) : null}
          {step < steps.length - 1 ? (
            <Button className="min-h-11" variant="primary" onPress={() => setStep(step + 1)}>
              {t("oversight.portal.report.next", { step: stepName(steps[step + 1]!) })}
            </Button>
          ) : (
            <Button
              className="min-h-11"
              isPending={submit.isPending}
              variant="primary"
              onPress={send}
            >
              {t("oversight.portal.report.send")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function PortalReportScreen() {
  const form = usePortalReportForm();
  return (
    <QueryState query={form} rows={8}>
      {(data) => <Report form={data} />}
    </QueryState>
  );
}
