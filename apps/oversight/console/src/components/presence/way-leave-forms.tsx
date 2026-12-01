import type {
  CannotMakeReason,
  CannotMakeResult,
  ConflictDeclaration,
  HelpRequest,
  VisitChecklist,
  VisitRescheduled,
} from "@academorix/oversight-api";
import {
  useCannotMakeVisit,
  useDeclareConflict,
  useIntentKey,
  useRescheduleVisit,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { SafetyPrompt } from "@/components/presence/safety-prompt";
import { WayDone, WayFrame, useWayFail } from "@/components/presence/way-parts";
import { ClockField, DayField } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The ways through that LEAVE the visit: not safe (help), the inspector cannot make it, a conflict of interest, an
 * interrupted visit moved to another time. The first two come after the safety prompt. A visit that goes back to
 * the pool or to another inspector is not taken back, so those two ask before they send.
 */

interface FormProps {
  checklist: VisitChecklist;
  onDone: () => void;
  onBack: () => void;
}

/** Not safe to go on: leave first, then ask for help; the supervisor sees where the phone is, once. */
export function HelpForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const [help, setHelp] = useState<HelpRequest | null>(null);
  if (help)
    return (
      <WayDone title={t("oversight.presence.help.done")} onDone={onDone}>
        <span className="block">{t("oversight.presence.help.told")}</span>
        {help.placeShared ? (
          <span className="block">{t("oversight.presence.help.shared")}</span>
        ) : null}
        {help.visitStopped ? (
          <span className="block">{t("oversight.presence.help.stopped")}</span>
        ) : null}
      </WayDone>
    );
  return (
    <WayFrame
      actions={
        <Button size="sm" variant="secondary" onPress={onBack}>
          {t("oversight.presence.way.back")}
        </Button>
      }
    >
      <SafetyPrompt gate={false} inspectionId={checklist.inspection.id} onHelped={setHelp} />
    </WayFrame>
  );
}

const CANNOT_REASONS: readonly CannotMakeReason[] = [
  "accident",
  "breakdown",
  "illness",
  "family_emergency",
  "weather",
  "other",
];

/** "I can't make this visit": after the safety prompt, why. The visit goes back to the pool and the route is worked out again. */
export function CannotMakeForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const cannot = useCannotMakeVisit();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [safe, setSafe] = useState(false);
  const [help, setHelp] = useState<HelpRequest | null>(null);
  const [reason, setReason] = useState<CannotMakeReason | null>(null);
  const [missing, setMissing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState<CannotMakeResult | null>(null);

  const send = () => {
    cannot.mutate(
      {
        inspectionId: checklist.inspection.id,
        reason: reason!,
        // The prompt was shown and answered: only "I am safe" opens this form.
        safetyAcknowledged: true,
      },
      {
        intentKey: intent,
        onSuccess: (result) => {
          intent.renew();
          setAsking(false);
          setMade(result);
        },
        onError: (error) => {
          setAsking(false);
          void fail(error);
        },
      },
    );
  };

  if (help)
    return (
      <WayDone title={t("oversight.presence.help.done")} onDone={onDone}>
        {t("oversight.presence.help.told")}
      </WayDone>
    );
  if (made)
    return (
      <WayDone title={t("oversight.presence.cannot.done")} onDone={onDone}>
        {made.returnedToPool ? (
          <span className="block">{t("oversight.presence.cannot.pool")}</span>
        ) : null}
        {made.routeReplanned ? (
          <span className="block">{t("oversight.presence.cannot.route")}</span>
        ) : null}
      </WayDone>
    );
  if (!safe)
    return (
      <WayFrame
        actions={
          <Button size="sm" variant="secondary" onPress={onBack}>
            {t("oversight.presence.way.back")}
          </Button>
        }
      >
        <SafetyPrompt
          gate
          inspectionId={checklist.inspection.id}
          onHelped={setHelp}
          onSafe={() => setSafe(true)}
        />
      </WayFrame>
    );
  return (
    <>
      <WayFrame
        actions={
          <>
            <Button isDisabled={cannot.isPending} size="sm" variant="secondary" onPress={onBack}>
              {t("oversight.presence.way.back")}
            </Button>
            <Button
              isPending={cannot.isPending}
              size="sm"
              variant="primary"
              onPress={() => (reason ? setAsking(true) : setMissing(true))}
            >
              {t("oversight.presence.cannot.send")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t("oversight.presence.cannot.why")}</p>
        <Picker
          isRequired
          errorMessage={t("oversight.presence.cannot.reasonNeeded")}
          isInvalid={missing}
          label={t("oversight.presence.cannot.reason")}
          options={CANNOT_REASONS.map((id) => ({
            id,
            label: t(`oversight.presence.cannot.reason.${id}`),
          }))}
          value={reason}
          onChange={(id) => {
            setReason(CANNOT_REASONS.find((r) => r === id) ?? null);
            setMissing(false);
          }}
        />
      </WayFrame>
      <OverlayConfirm
        body={t("oversight.presence.cannot.confirmBody")}
        confirmLabel={t("oversight.presence.cannot.confirm")}
        isOpen={asking}
        isPending={cannot.isPending}
        title={t("oversight.presence.cannot.confirmTitle")}
        tone="danger"
        onCancel={() => setAsking(false)}
        onConfirm={send}
      />
    </>
  );
}

const CONFLICT_KINDS = ["family", "financial", "former_employer", "other"] as const;

/** A conflict of interest found on site: declared, kept, and the visit goes to another inspector. */
export function ConflictForm({ checklist, onDone, onBack }: FormProps) {
  const { t, text } = useI18n();
  const declare = useDeclareConflict();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [kind, setKind] = useState<(typeof CONFLICT_KINDS)[number] | null>(null);
  const [missing, setMissing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState<ConflictDeclaration | null>(null);

  const send = () => {
    declare.mutate(
      { inspectionId: checklist.inspection.id, kind: kind! },
      {
        intentKey: intent,
        onSuccess: (result) => {
          intent.renew();
          setAsking(false);
          setMade(result);
        },
        onError: (error) => {
          setAsking(false);
          void fail(error);
        },
      },
    );
  };

  if (made)
    return (
      <WayDone title={t("oversight.presence.conflict.done")} onDone={onDone}>
        {t("oversight.presence.conflict.doneWhy", { academy: text(made.academy.name) })}
      </WayDone>
    );
  return (
    <>
      <WayFrame
        actions={
          <>
            <Button isDisabled={declare.isPending} size="sm" variant="secondary" onPress={onBack}>
              {t("oversight.presence.way.back")}
            </Button>
            <Button
              isPending={declare.isPending}
              size="sm"
              variant="primary"
              onPress={() => (kind ? setAsking(true) : setMissing(true))}
            >
              {t("oversight.presence.conflict.send")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t("oversight.presence.conflict.why")}</p>
        <Notice kind="info" role="note" title={t("oversight.presence.conflict.noNames")} />
        <Picker
          isRequired
          errorMessage={t("oversight.presence.conflict.kindNeeded")}
          isInvalid={missing}
          label={t("oversight.presence.conflict.kind")}
          options={CONFLICT_KINDS.map((id) => ({
            id,
            label: t(`oversight.presence.conflict.kind.${id}`),
          }))}
          value={kind}
          onChange={(id) => {
            setKind(CONFLICT_KINDS.find((k) => k === id) ?? null);
            setMissing(false);
          }}
        />
      </WayFrame>
      <OverlayConfirm
        body={t("oversight.presence.conflict.confirmBody")}
        confirmLabel={t("oversight.presence.conflict.confirm")}
        isOpen={asking}
        isPending={declare.isPending}
        title={t("oversight.presence.conflict.confirmTitle")}
        tone="danger"
        onCancel={() => setAsking(false)}
        onConfirm={send}
      />
    </>
  );
}

const RESCHEDULE_REASONS = [
  "interrupted",
  "academy_closed",
  "inspector_unavailable",
  "other",
] as const;

/** An interrupted visit moves to the same day or another. */
export function RescheduleForm({ checklist, onDone, onBack }: FormProps) {
  const { t } = useI18n();
  const { date } = useFmt();
  const move = useRescheduleVisit();
  const intent = useIntentKey();
  const fail = useWayFail();
  const [reason, setReason] = useState<(typeof RESCHEDULE_REASONS)[number] | null>(null);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [problem, setProblem] = useState<"reason" | "day" | "time" | null>(null);
  const [made, setMade] = useState<VisitRescheduled | null>(null);

  const send = () => {
    if (!reason) return setProblem("reason");
    if (!day) return setProblem("day");
    if (!time) return setProblem("time");
    move.mutate(
      { inspectionId: checklist.inspection.id, reason, date: day, time },
      {
        intentKey: intent,
        onSuccess: (result) => {
          intent.renew();
          setMade(result);
        },
        onError: (error) => void fail(error),
      },
    );
  };

  if (made)
    return (
      <WayDone
        title={t("oversight.presence.reschedule.done", {
          day: date(made.inspection.date),
          time: made.inspection.time,
        })}
        onDone={onDone}
      />
    );
  return (
    <WayFrame
      actions={
        <>
          <Button isDisabled={move.isPending} size="sm" variant="secondary" onPress={onBack}>
            {t("oversight.presence.way.back")}
          </Button>
          <Button isPending={move.isPending} size="sm" variant="primary" onPress={send}>
            {t("oversight.presence.reschedule.send")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">{t("oversight.presence.reschedule.why")}</p>
      <Picker
        isRequired
        errorMessage={t("oversight.presence.reschedule.reasonNeeded")}
        isInvalid={problem === "reason"}
        label={t("oversight.presence.reschedule.reason")}
        options={RESCHEDULE_REASONS.map((id) => ({
          id,
          label: t(`oversight.presence.reschedule.reason.${id}`),
        }))}
        value={reason}
        onChange={(id) => {
          setReason(RESCHEDULE_REASONS.find((r) => r === id) ?? null);
          setProblem(null);
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <DayField
          isRequired
          errorMessage={
            problem === "day" ? t("oversight.presence.reschedule.dayNeeded") : undefined
          }
          label={t("oversight.presence.reschedule.day")}
          onChange={(v) => {
            setDay(v);
            setProblem(null);
          }}
        />
        <ClockField
          isRequired
          errorMessage={
            problem === "time" ? t("oversight.presence.reschedule.timeNeeded") : undefined
          }
          label={t("oversight.presence.reschedule.time")}
          onChange={(v) => {
            setTime(v);
            setProblem(null);
          }}
        />
      </div>
    </WayFrame>
  );
}
