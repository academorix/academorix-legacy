import type {
  PackChange,
  PackPublishQuery,
  PackPublishView,
  PendingAction,
} from "@academorix/oversight-api";
import { isApiError, isPendingApproval } from "@academorix/oversight-api";
import {
  useApprovePackPublication,
  useIntentKey,
  usePackPublish,
  useRequestPackPublication,
} from "@academorix/oversight-api/react";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { Stepper } from "@heroui-pro/react/stepper";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";

import { ApprovalSent } from "@/components/approval-kit/approval-kit";
import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { OfficialLine } from "@/components/case-kit/case-kit";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { ChoiceCards, DayField } from "@/components/fields/fields";
import { AsOfLine, Fact, Facts, Loading } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ErrorState } from "@/components/kit-console/error-state";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useStandardWords } from "@/components/standards-kit/standards-kit";
import { SuccessState } from "@/components/success-state/success-state";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { isAppLocale, LOCALE_INFO } from "@/functions/locales.function";
import { notify } from "@/components/notify/notify";
import { useSessionContext } from "@/functions/session.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Publish a pack version (design canvas, board CcPackPublish): four steps in a wide route
 * drawer over the draft: what changes, when, what academies are told, and the review with the
 * predicted effect, the second approver and the checks. The server works out every date (the
 * notice, the earliest day, the end of the grace); this form never does date sums. Publishing
 * needs two officials: the one who asks, then the approver, who opens the same drawer.
 *
 * The step is in the address; the dates the person chose are kept while the app is open, so
 * closing the drawer never loses them and never asks.
 */

const STEPS = ["changes", "when", "notice", "review"] as const;
type Step = (typeof STEPS)[number];

/** The dates chosen so far: kept across closing and opening the drawer, gone on reload. */
let kept: PackPublishQuery & { later?: boolean } = {};

/*
 * The changes table's cells that draw markup are components of their own, defined once here (a component
 * defined inside a screen is a new component on every render). Each cell reads its words where it is drawn.
 */

function ChangedStandardCell({ change }: { change: PackChange }) {
  const words = useStandardWords();
  return (
    <span className="block min-w-44">
      {words.title(change)}
      <span className="block font-mono text-xs font-normal text-muted" dir="ltr">
        {change.key}
      </span>
    </span>
  );
}
const changedStandardOf = (c: PackChange) => <ChangedStandardCell change={c} />;

function ChangedAfterCell({ change }: { change: PackChange }) {
  const sentence = useTextRef();
  return <span className="font-medium">{sentence("oversight.standards.", change.after)}</span>;
}
const changedAfterOf = (c: PackChange) => <ChangedAfterCell change={c} />;

function ChangesTable({ view }: { view: PackPublishView }) {
  const { t } = useI18n();
  const sentence = useTextRef();
  const columns: SummaryColumn<PackChange>[] = [
    {
      id: "standard",
      header: t("oversight.cases.col.standard"),
      cell: changedStandardOf,
    },
    {
      id: "before",
      header: t("oversight.standards.publish.versionCol", { version: view.against }),
      cell: (c) => sentence("oversight.standards.", c.before),
    },
    {
      id: "after",
      header: t("oversight.standards.publish.versionCol", { version: view.pack.version }),
      cell: changedAfterOf,
    },
    {
      id: "effect",
      header: t("oversight.standards.publish.effectCol"),
      cell: (c) => sentence("oversight.standards.", c.effect),
    },
  ];
  return (
    <div className="space-y-3">
      <SummaryTable
        caption={t("oversight.standards.publish.whatChanges")}
        columns={columns}
        getRowId={(c) => `${c.key}-${c.field}`}
        minWidth={720}
        rows={view.changes}
      />
      <ul className="space-y-1 text-sm text-muted">
        {view.changes.map((c) => (
          <li key={`${c.key}-${c.field}`}>
            {t("oversight.standards.publish.why", {
              reason: "typed" in c.why ? c.why.typed : sentence("oversight.standards.", c.why),
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        {aside ? <span className="text-sm text-muted">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}

function PlanFacts({ view }: { view: PackPublishView }) {
  const { t } = useI18n();
  const { n, longDate } = useFmt();
  const { plan, rules } = view;
  return (
    <Facts>
      <Fact label={t("oversight.standards.publish.takesEffect")}>{longDate(plan.takesEffect)}</Fact>
      <Fact label={t("oversight.standards.publish.grace")}>
        {plan.graceDays > 0
          ? t("oversight.standards.publish.graceUntil", {
              days: plan.graceDays,
              date: longDate(plan.graceEnds),
            })
          : t("oversight.standards.publish.graceNone")}
      </Fact>
      <Fact label={t("oversight.standards.publish.notice")}>
        {t("oversight.standards.publish.noticeLine", {
          date: longDate(plan.noticeOn),
          days: plan.noticeDays,
          min: n(rules.minNoticeDays),
        })}
      </Fact>
      <Fact label={t("oversight.standards.publish.after")}>
        {t("oversight.standards.publish.afterLine", { days: plan.labelDays })}
      </Fact>
    </Facts>
  );
}

function AcademyNotice({ view }: { view: PackPublishView }) {
  const { t, td, text } = useI18n();
  const { n, date, list } = useFmt();
  const session = useSessionContext();
  const words = useStandardWords();
  const sentence = useTextRef();
  const authority = text(session.authority.name);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2 rounded-surface border border-separator p-3 text-sm">
          <p className="text-xs font-semibold text-muted">
            {t("oversight.standards.publish.onRequirements")}
          </p>
          {view.notice.lines.map((line, i) => (
            <div key={`${line.titleKey}-${i}`} className="space-y-0.5">
              <p className="text-xs text-muted">
                {t("oversight.standards.publish.from", { date: date(view.plan.takesEffect) })}
              </p>
              <p className="font-semibold">{words.title(line)}</p>
              <p className="text-xs text-muted">
                {t("oversight.standards.askedBy", { authority })}
              </p>
              <p>{sentence("oversight.standards.", line.text)}</p>
            </div>
          ))}
        </div>
        <div className="space-y-2 rounded-surface border border-separator p-3 text-sm">
          <p className="text-xs font-semibold text-muted">
            {t("oversight.standards.publish.inActivity")}
          </p>
          <div className="flex items-start gap-2.5">
            <AuthorityMark authority={session.authority} tone="brand" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">
                {t("oversight.standards.publish.mailTitle", {
                  authority: session.authority.shortName,
                  version: view.pack.version,
                })}
              </p>
              <p>
                {t("oversight.standards.publish.mailBody", {
                  changes: view.changes.length,
                  date: date(view.plan.takesEffect),
                  days: view.plan.graceDays,
                })}
              </p>
            </div>
          </div>
        </div>
      </div>
      <p className="text-sm text-muted">
        {t("oversight.standards.publish.noticeReach", {
          academies: n(view.notice.academies),
          languages: list(
            view.notice.languages.map((l) =>
              // Each language is named in its own script, as the notice is written.
              td(
                `oversight.standards.language.${l}`,
                isAppLocale(l) ? LOCALE_INFO[l].nativeLabel : l,
              ),
            ),
          ),
        })}
      </p>
    </div>
  );
}

function Review({ view }: { view: PackPublishView }) {
  const { t, td, text } = useI18n();
  const session = useSessionContext();
  const { n, pct, date } = useFmt();
  const sentence = useTextRef();
  const { predicted, plan } = view;
  const passed = view.checks.filter((c) => c.passed).length;
  return (
    <div className="space-y-6">
      <Section
        aside={t("oversight.standards.publish.unchanged", { unchanged: n(view.unchanged) })}
        title={t("oversight.standards.publish.whatChanges")}
      >
        <ChangesTable view={view} />
      </Section>
      <Section title={t("oversight.standards.publish.step.when")}>
        <PlanFacts view={view} />
      </Section>
      <Section title={t("oversight.standards.publish.whatAcademiesSee")}>
        <AcademyNotice view={view} />
      </Section>
      <Section title={t("oversight.standards.publish.predicted")}>
        <KpiTiles label={t("oversight.standards.publish.predicted")}>
          <KpiTile
            hint={t("oversight.standards.publish.kpi.academiesHint")}
            label={t("oversight.standards.publish.kpi.academies")}
            value={n(predicted.academies)}
          />
          <KpiTile
            hint={t("oversight.standards.publish.kpi.staffHint")}
            label={t("oversight.standards.publish.kpi.staff")}
            value={n(predicted.staffDue)}
          />
          <KpiTile
            hint={
              plan.graceDays > 0
                ? t("oversight.standards.publish.kpi.scoresHint", { date: date(plan.graceEnds) })
                : undefined
            }
            label={t("oversight.standards.publish.kpi.scores", { date: date(plan.takesEffect) })}
            value={t("oversight.standards.publish.kpi.noChange")}
          />
        </KpiTiles>
        <p className="text-sm text-muted">
          {t("oversight.standards.publish.coverage", {
            now: pct(predicted.coverageNowPct),
            after: pct(predicted.coverageAfterPct),
            date: date(plan.graceEnds),
          })}
        </p>
        <AsOfLine at={predicted.workedOutAt} />
      </Section>
      <Section title={t("oversight.standards.publish.approver")}>
        <div className="space-y-2 text-sm">
          <OfficialLine
            official={view.approver}
            role={td(`oversight.role.${view.approverRole}`, view.approverRole)}
          />
          <p className="text-muted">
            {t("oversight.standards.publish.approverNote", {
              version: view.pack.version,
              name: text(view.approver.name),
            })}
          </p>
        </div>
      </Section>
      <Section
        aside={t("oversight.standards.publish.checksPassed", {
          passed: n(passed),
          total: n(view.checks.length),
        })}
        title={t("oversight.standards.publish.checks")}
      >
        <ul className="space-y-2 text-sm">
          {view.checks.map((c) => (
            <li key={c.key} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {td(`oversight.standards.publish.check.${c.key}`, c.key, {
                  days: view.rules.minNoticeDays,
                })}
                {c.value ? (
                  <span className="text-muted">
                    {" · "}
                    {sentence("oversight.standards.", c.value)}
                  </span>
                ) : null}
              </span>
              <StatusChip
                icon={c.passed ? CircleCheck : CircleXmark}
                label={
                  c.passed
                    ? t("oversight.standards.publish.pass")
                    : t("oversight.standards.publish.fail")
                }
                tone={c.passed ? "success" : "danger"}
              />
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          {t("oversight.standards.publish.audit", {
            authority: text(session.authority.name),
            against: view.against,
          })}
        </p>
      </Section>
    </div>
  );
}

export function PackPublishSheet({ onClose }: { onClose: () => void }) {
  const { t, text } = useI18n();
  const { n, date, longDate, time } = useFmt();
  const [params, setParams] = useSearchParams();
  const step: Step = STEPS.find((s) => s === params.get("step")) ?? "changes";
  const at = STEPS.indexOf(step);
  const go = (next: Step) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.set("step", next);
        return out;
      },
      { replace: true },
    );

  const [form, setForm] = useState(kept);
  const change = (next: Partial<typeof kept>) => {
    kept = { ...form, ...next };
    setForm(kept);
  };
  const query = usePackPublish({
    ...(form.takesEffect ? { takesEffect: form.takesEffect } : {}),
    ...(form.graceDays !== undefined ? { graceDays: form.graceDays } : {}),
    ...(form.later && form.noticeOn ? { noticeOn: form.noticeOn } : {}),
  });
  const request = useRequestPackPublication();
  const approve = useApprovePackPublication();
  // A refusal that named a wait is counted down and the action that was refused waits for it.
  const askWait = useRetryAfter(request.error);
  const approveWait = useRetryAfter(approve.error);
  // One intent per decision: asking and approving are different requests with their own keys, so
  // a retry after a lost answer replays the first attempt. The publication is asked for on the
  // draft as the person saw it (its revision): a draft saved meanwhile is "This changed while you
  // were editing", the dates kept.
  const askKey = useIntentKey();
  const approveKey = useIntentKey();
  const guard = useEditGuard({
    revision: query.data?.revision,
    reload: async () => (await query.refetch()).data?.revision,
    intent: askKey,
  });
  const [sent, setSent] = useState(false);
  // Held for approval by a chain of the authority's own: nothing is asked for yet.
  const [held, setHeld] = useState<PendingAction | null>(null);
  const [confirming, setConfirming] = useState(false);

  const view = query.data;
  const title = t("oversight.standards.publish.title", { version: view?.pack.version ?? "" });

  if (!view)
    return (
      <OverlaySheet title={title} width="wide" onClose={onClose}>
        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <Loading rows={8} />
        )}
      </OverlaySheet>
    );

  const { plan, publication } = view;
  const kicker =
    view.pack.savedAt && view.pack.savedBy
      ? t("oversight.standards.publish.kicker", {
          name: text(view.pack.name),
          changes: view.changes.length,
          against: view.against,
          time: time(view.pack.savedAt),
          by: text(view.pack.savedBy.name),
        })
      : text(view.pack.name);

  const submit = () => {
    request.mutate(
      {
        revision: guard.revision ?? view.revision,
        takesEffect: plan.takesEffect,
        graceDays: plan.graceDays,
        noticeOn: plan.noticeOn,
      },
      {
        intentKey: askKey,
        onSuccess: (answer) => {
          kept = {};
          if (isPendingApproval(answer)) setHeld(answer.approval);
          else setSent(true);
        },
        onError: (error) => {
          if (guard.failed(error)) return;
          if (isApiError(error, "invalid_argument")) go("when");
          else if (isApiError(error, "failed_precondition") && error.reason === "approval_pending")
            notify.error(t("oversight.standards.publish.approval_pending"));
          else notify.error(t("oversight.standards.publish.error"));
        },
      },
    );
  };

  // Held by a chain: "Sent for approval", never "asked for", with a link to the approval.
  if (held)
    return (
      <OverlaySheet
        footer={
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        }
        kicker={kicker}
        title={title}
        width="wide"
        onClose={onClose}
      >
        <ApprovalSent approval={held} onFinish={onClose} />
      </OverlaySheet>
    );

  // Asked for already: the drawer shows where the publication stands, and the approver's yes.
  if (publication || sent) {
    const published = publication?.status === "published";
    return (
      <OverlaySheet
        footer={
          sent || !view.can.approve ? (
            <Button size="sm" variant="primary" onPress={onClose}>
              {t("oversight.success.finish")}
            </Button>
          ) : (
            <Button
              isDisabled={approveWait.waiting}
              size="sm"
              variant="primary"
              onPress={() => setConfirming(true)}
            >
              {t("oversight.standards.publish.approveAction", { version: view.pack.version })}
            </Button>
          )
        }
        kicker={kicker}
        title={title}
        width="wide"
        onClose={onClose}
      >
        <RateLimitNotice error={approve.error} />
        {sent ? (
          <SuccessState
            next={t("oversight.standards.publish.sentNext", {
              name: text(view.approver.name),
              date: longDate(plan.noticeOn),
            })}
            title={t("oversight.standards.publish.sent", {
              version: view.pack.version,
              name: text(view.approver.name),
            })}
            onFinish={onClose}
          />
        ) : publication ? (
          <>
            <Notice
              kind={published ? "success" : "info"}
              title={
                published
                  ? t("oversight.standards.publication.published", {
                      version: view.pack.version,
                      date: date(publication.takesEffect),
                      name: text(publication.approver.name),
                    })
                  : t("oversight.standards.publication.waiting", {
                      version: view.pack.version,
                      name: text(publication.approver.name),
                    })
              }
            />
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <OfficialLine
                official={publication.askedBy}
                role={t("oversight.standards.publish.askedOn", {
                  date: date(publication.askedAt.slice(0, 10)),
                })}
              />
              <OfficialLine
                official={publication.approver}
                role={
                  publication.approvedAt
                    ? t("oversight.standards.publish.approvedOn", {
                        date: date(publication.approvedAt.slice(0, 10)),
                      })
                    : t("oversight.standards.publish.approverWaiting")
                }
              />
            </div>
            <Review view={view} />
          </>
        ) : null}
        <OverlayConfirm
          body={t("oversight.standards.publish.confirmBody", {
            academies: n(view.notice.academies),
            date: longDate(plan.takesEffect),
          })}
          confirmLabel={t("oversight.standards.publish.approveAction", {
            version: view.pack.version,
          })}
          isOpen={confirming}
          isPending={approve.isPending}
          title={t("oversight.standards.publish.confirmTitle", { version: view.pack.version })}
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            approve.mutate(
              {},
              {
                intentKey: approveKey,
                onSuccess: () => {
                  setConfirming(false);
                  notify.success(
                    t("oversight.standards.publish.approved", { version: view.pack.version }),
                  );
                },
                onError: (error) => {
                  setConfirming(false);
                  notify.error(
                    isApiError(error, "failed_precondition") && error.reason === "same_approver"
                      ? t("oversight.standards.publish.sameApprover")
                      : t("oversight.standards.publish.error"),
                  );
                },
              },
            )
          }
        />
      </OverlaySheet>
    );
  }

  const last = step === "review";
  const blocked = plan.tooSoon && at >= 1;
  return (
    <OverlaySheet
      footer={
        <>
          {at > 0 ? (
            <Button
              className="me-auto"
              size="sm"
              variant="secondary"
              onPress={() => go(STEPS[at - 1]!)}
            >
              {t("oversight.standards.publish.back", {
                step: t(`oversight.standards.publish.step.${STEPS[at - 1]!}`),
              })}
            </Button>
          ) : null}
          {blocked ? (
            <span className="self-center text-sm text-muted">
              {t("oversight.standards.publish.fixDate")}
            </span>
          ) : null}
          {last ? (
            <Button
              isDisabled={blocked || !view.can.publish || guard.changed || askWait.waiting}
              isPending={request.isPending}
              size="sm"
              variant="primary"
              onPress={submit}
            >
              {t("oversight.standards.publish.action", { version: view.pack.version })}
            </Button>
          ) : (
            <Button
              isDisabled={blocked}
              size="sm"
              variant="primary"
              onPress={() => go(STEPS[at + 1]!)}
            >
              {t("oversight.standards.publish.continue", {
                step: t(`oversight.standards.publish.step.${STEPS[at + 1]!}`),
              })}
            </Button>
          )}
        </>
      }
      kicker={kicker}
      title={title}
      width="wide"
      onClose={onClose}
    >
      {guard.changed ? (
        guard.notice
      ) : !view.can.publish ? (
        <Notice kind="info" title={t("oversight.standards.publish.readOnly")} />
      ) : null}
      <RateLimitNotice error={request.error} />

      <Stepper
        aria-label={t("oversight.standards.publish.steps")}
        currentStep={at}
        size="sm"
        onStepChange={(next: number) => {
          const target = STEPS[next];
          // A date that is too soon is fixed before the steps after it open.
          if (target && !(plan.tooSoon && next > 1)) go(target);
        }}
      >
        {STEPS.map((s) => (
          <Stepper.Step key={s}>
            <Stepper.Indicator />
            <Stepper.Content>
              <Stepper.Title className="text-xs sm:text-sm">
                {t(`oversight.standards.publish.step.${s}`)}
              </Stepper.Title>
            </Stepper.Content>
            <Stepper.Separator />
          </Stepper.Step>
        ))}
      </Stepper>

      {step === "changes" ? (
        <Section
          aside={t("oversight.standards.publish.unchanged", { unchanged: n(view.unchanged) })}
          title={t("oversight.standards.publish.whatChanges")}
        >
          <ChangesTable view={view} />
        </Section>
      ) : step === "when" ? (
        <div className="space-y-6">
          <div className="space-y-4">
            <p className="text-sm">
              {t("oversight.standards.publish.dateNow", { date: longDate(plan.takesEffect) })}
            </p>
            <DayField
              isRequired
              description={t("oversight.standards.publish.dateHint", {
                min: n(view.rules.minNoticeDays),
              })}
              errorMessage={
                plan.tooSoon
                  ? t("oversight.standards.publish.tooSoon", {
                      date: date(plan.takesEffect),
                      days: plan.noticeDays,
                      min: n(view.rules.minNoticeDays),
                      earliest: date(plan.earliest),
                    })
                  : undefined
              }
              label={t("oversight.standards.publish.changeDate")}
              onChange={(value) => change({ takesEffect: value || undefined })}
            />
            <Picker
              isRequired
              description={t("oversight.standards.publish.graceHint")}
              label={t("oversight.standards.publish.graceLabel")}
              options={view.rules.graceDays.map((d) => ({
                id: String(d),
                label:
                  d === 0
                    ? t("oversight.standards.publish.graceNone")
                    : t("oversight.standards.publish.graceDays", { days: d }),
              }))}
              value={String(plan.graceDays)}
              onChange={(id) => {
                if (id !== null) change({ graceDays: Number(id) });
              }}
            />
            <ChoiceCards
              columns={2}
              label={t("oversight.standards.publish.tell")}
              options={[
                { id: "today", label: t("oversight.standards.publish.tellToday") },
                { id: "later", label: t("oversight.standards.publish.tellLater") },
              ]}
              value={form.later ? "later" : "today"}
              onChange={(value) => change({ later: value === "later" })}
            />
            {form.later ? (
              <DayField
                isRequired
                label={t("oversight.standards.publish.tellOn")}
                onChange={(value) => change({ noticeOn: value || undefined })}
              />
            ) : null}
          </div>
          <Section title={t("oversight.standards.publish.dates")}>
            <ul className="space-y-1.5 text-sm">
              <li>{t("oversight.standards.publish.datesTold", { date: date(plan.noticeOn) })}</li>
              <li>
                {t("oversight.standards.publish.datesEarliest", {
                  date: date(plan.earliest),
                  min: n(view.rules.minNoticeDays),
                })}
              </li>
              <li className={plan.tooSoon ? "font-medium text-danger" : undefined}>
                {plan.tooSoon
                  ? t("oversight.standards.publish.datesRefused", {
                      date: date(plan.takesEffect),
                      days: plan.noticeDays,
                    })
                  : t("oversight.standards.publish.datesYours", {
                      date: date(plan.takesEffect),
                      days: plan.noticeDays,
                    })}
              </li>
              <li>
                {plan.graceDays > 0
                  ? t("oversight.standards.publish.datesGrace", {
                      days: plan.graceDays,
                      date: date(plan.graceEnds),
                    })
                  : t("oversight.standards.publish.graceNone")}
              </li>
            </ul>
          </Section>
        </div>
      ) : step === "notice" ? (
        <Section title={t("oversight.standards.publish.whatAcademiesSee")}>
          <AcademyNotice view={view} />
          <p className="text-sm text-muted">{t("oversight.standards.publish.noticeOther")}</p>
        </Section>
      ) : (
        <Review view={view} />
      )}
    </OverlaySheet>
  );
}
