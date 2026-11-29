import type { MembershipRow } from "@academorix/api";
import {
  useAdminPauseMembership,
  useCommerceSettings,
  useMembershipPauseSuggestion,
} from "@academorix/api/react";
import { Description, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { DayField } from "@/components/platform/day-field";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { StepProgress, type StepProgressStep } from "@/components/platform/step-progress";
import { useT } from "@/components/i18n/i18n";

import { errorMessage } from "../crud";
import { DrawerFacts, OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { formatDate } from "../format";
import { ViewSegment } from "../layout";
import { freezeIssues, freezeReview, usedInFreezeYear } from "./finance-r163-model";
import { academyToday } from "../datetime";

/*
 * Freeze a membership or pause it for an injury (spec 058 E.37), in two steps: the dates and the
 * reason, then a review that names who is affected before anything is sent. The server moves the
 * billing period, the next bill date and the child's session lots out by the days and releases the
 * bookings inside the dates; this screen says so in plain words and shows the academy's freeze
 * rules next to the dates (the server decides). When the medical status word says "injured" an
 * injury pause is suggested, never a diagnosis. Cost: it reaches a family (people), so the review
 * is its confirmation. The yearly cap counts the freeze days the server says this membership already
 * used that year (ACA-671); an injury pause does not use the allowance.
 */

const STEPS = ["dates", "review"] as const;
type Step = (typeof STEPS)[number];
const today = () => academyToday();

export function FreezeSheet({
  row,
  onOpenChange,
}: {
  row: MembershipRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.finance.r163.freeze.title")}
      isOpen={row !== null}
      size="md"
      onOpenChange={onOpenChange}
    >
      {row ? <FreezeSteps key={row.membership.id} row={row} /> : null}
    </OverlaySheet>
  );
}

function FreezeSteps({ row }: { row: MembershipRow }) {
  const t = useT();
  const layer = useOverlayLayer();
  const pause = useAdminPauseMembership();
  const settings = useCommerceSettings();
  const suggestion = useMembershipPauseSuggestion(row.membership.id);
  const injured = suggestion.data?.suggestInjuryPause === true;
  const [step, setStep] = useState<Step>("dates");
  const [kind, setKind] = useState<"freeze" | "injury" | null>(null);
  const [from, setFrom] = useState(today());
  const [until, setUntil] = useState(today());
  const [reason, setReason] = useState("");
  const [shown, setShown] = useState(false);
  const chosen = kind ?? (injured ? "injury" : "freeze");

  const review = freezeReview({ from, until }, row.renewalOn);
  // The freeze days already used this year, as the server counted them (null = not known). An
  // injury pause does not use the yearly allowance, so it is checked without them.
  const usedYear = suggestion.data?.year ?? null;
  const usedDays = suggestion.data?.daysUsedThisYear ?? null;
  const used =
    chosen === "freeze" && usedYear !== null && usedDays !== null
      ? { year: usedYear, days: usedDays }
      : null;
  const usedBefore = usedInFreezeYear(from, used);
  const yearCap = settings.data?.freeze?.maxDaysPerYear ?? 0;
  const issues = useMemo(
    () =>
      freezeIssues(
        settings.data?.freeze,
        { from, until, today: today() },
        usedYear !== null && usedDays !== null && chosen === "freeze"
          ? { year: usedYear, days: usedDays }
          : null,
      ),
    [settings.data, from, until, chosen, usedYear, usedDays],
  );
  const datesBad = !from || !until || until < from;
  const reasonBad = !reason.trim();
  const index = STEPS.indexOf(step);

  const steps: StepProgressStep[] = STEPS.map((s, i) => ({
    id: s,
    label: t.dynamic(`console.finance.r163.freeze.step.${s}`, s),
    status: i < index ? "done" : i === index ? "current" : "upcoming",
  }));

  const submit = async () => {
    if (step === "dates") {
      setShown(true);
      if (datesBad || reasonBad) return;
      setStep("review");
      return;
    }
    try {
      const r = await pause.mutateAsync({
        membershipId: row.membership.id,
        from,
        until,
        kind: chosen,
        reason: reason.trim(),
      });
      notify.success(t("console.finance.memberships.toast.frozen"), {
        description: t("console.finance.memberships.freeze.done", {
          days: r.days,
          lots: r.lotsExtended,
          bookings: r.bookingsReleased,
        }),
      });
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.finance.r163.freeze.failed"), { description: errorMessage(e) });
    }
  };

  const id = "membership-freeze";
  return (
    <ResourceDrawer
      primary={{
        label:
          step === "dates"
            ? t("console.finance.r163.freeze.toReview")
            : t("console.finance.r163.freeze.confirm", { days: review.days }),
        form: id,
        isPending: pause.isPending,
      }}
      secondary={
        step === "review"
          ? [
              {
                label: t("console.flow.back"),
                variant: "ghost",
                onPress: () => setStep("dates"),
              },
            ]
          : undefined
      }
      subtitle={t("console.finance.r163.freeze.subtitle", {
        name: row.athlete.name,
        plan: row.plan.name,
      })}
      title={t("console.finance.r163.freeze.title")}
      toolbar={
        <div className="px-4 py-2 sm:px-6">
          <StepProgress
            ariaLabel={t("console.finance.r163.freeze.steps")}
            labels={{
              done: t("console.finance.r163.step.done"),
              toFinish: t("console.finance.r163.step.toFinish"),
            }}
            steps={steps}
          />
        </div>
      }
    >
      <OverlayForm
        className="space-y-4"
        id={id}
        isDirty={reason.trim() !== "" || from !== today() || until !== today()}
        onSubmit={submit}
      >
        {step === "dates" ? (
          <>
            {injured ? (
              <Notice kind="info">{t("console.finance.memberships.freeze.injurySuggested")}</Notice>
            ) : null}
            <ViewSegment<"freeze" | "injury">
              ariaLabel={t("console.finance.memberships.freeze.kind")}
              options={[
                { id: "freeze", label: t("console.finance.memberships.freeze.kindFreeze") },
                { id: "injury", label: t("console.finance.memberships.freeze.kindInjury") },
              ]}
              size="sm"
              value={chosen}
              onChange={setKind}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <DayField
                label={t("console.finance.memberships.freeze.from")}
                value={from}
                onChange={setFrom}
              />
              <DayField
                description={t("console.finance.memberships.freeze.untilHint")}
                isInvalid={shown && datesBad}
                label={t("console.finance.memberships.freeze.until")}
                minValue={from || undefined}
                value={until}
                onChange={setUntil}
              />
            </div>
            {shown && datesBad ? (
              <p className="type-small text-danger" role="alert">
                {t("console.finance.memberships.freeze.invalidDates")}
              </p>
            ) : null}
            <TextField
              className="w-full"
              isInvalid={shown && reasonBad}
              isRequired
              name="reason"
              value={reason}
              onChange={setReason}
            >
              <Label>{t("console.reasonDialog.reason")}</Label>
              <TextArea className="w-full" maxLength={500} rows={3} />
              <Description>{t("console.reasonDialog.hint")}</Description>
              <FieldError>{t("console.athletes.statusAction.reasonRequired")}</FieldError>
            </TextField>
            <p className="type-small text-muted">{t("console.finance.memberships.freeze.body")}</p>
          </>
        ) : (
          <>
            <p className="type-small text-muted">
              {t("console.finance.r163.freeze.reviewIntro", {
                name: row.athlete.name,
                payer: row.payer.name,
              })}
            </p>
            <DrawerFacts
              items={[
                { label: t("console.finance.r163.freeze.who"), value: row.athlete.name },
                {
                  label: t("console.finance.r163.freeze.payer"),
                  value: `${row.payer.name} · ${row.payer.email}`,
                },
                {
                  label: t("console.finance.r163.freeze.kind"),
                  value:
                    chosen === "injury"
                      ? t("console.finance.memberships.freeze.kindInjury")
                      : t("console.finance.memberships.freeze.kindFreeze"),
                },
                {
                  label: t("console.finance.r163.freeze.dates"),
                  value: (
                    <span className="tabular-nums">
                      {formatDate(from)} – {formatDate(until)} ·{" "}
                      {t("console.finance.r163.freeze.days", { count: review.days })}
                    </span>
                  ),
                },
                ...(usedBefore !== null
                  ? [
                      {
                        label: t("console.finance.r163.freeze.usedThisYear", {
                          year: from.slice(0, 4),
                        }),
                        value: (
                          <span className="tabular-nums">
                            {yearCap > 0
                              ? t("console.finance.r163.freeze.usedOf", {
                                  used: usedBefore,
                                  cap: yearCap,
                                })
                              : t("console.finance.r163.freeze.days", { count: usedBefore })}
                          </span>
                        ),
                      },
                    ]
                  : []),
                {
                  label: t("console.finance.r163.freeze.resumes"),
                  value: <span className="tabular-nums">{formatDate(review.resumesOn)}</span>,
                },
                {
                  label: t("console.finance.r163.freeze.renewal"),
                  value:
                    review.renewsOn && row.renewalOn ? (
                      <span className="tabular-nums">
                        {formatDate(row.renewalOn)} → {formatDate(review.renewsOn)}
                      </span>
                    ) : (
                      "—"
                    ),
                },
                {
                  label: t("console.finance.r163.freeze.reason"),
                  value: reason.trim(),
                  wide: true,
                },
              ]}
            />
            <ul className="type-small list-disc space-y-1 ps-5">
              <li>{t("console.finance.r163.freeze.effect.billing", { days: review.days })}</li>
              <li>{t("console.finance.r163.freeze.effect.lots", { days: review.days })}</li>
              <li>{t("console.finance.r163.freeze.effect.bookings")}</li>
              <li>{t("console.finance.r163.freeze.effect.nothingCharged")}</li>
            </ul>
            {issues.length ? (
              <Notice kind="warning" title={t("console.finance.r163.freeze.issuesTitle")}>
                <ul className="list-disc space-y-1 ps-5">
                  {issues.map((s) => (
                    <li key={s.key}>{t.dynamic(s.key, s.key, s.params)}</li>
                  ))}
                </ul>
              </Notice>
            ) : null}
          </>
        )}
      </OverlayForm>
    </ResourceDrawer>
  );
}
