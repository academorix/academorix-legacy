import type { AlertDismissReason, AlertReturnRule, AlertRow } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAlerts,
  useAssignAlert,
  useDismissAlert,
  useIntentKey,
  useSession,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { Ltr } from "@/components/case-kit/case-kit";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * What the Alerts page and an alert's drawer share (design canvas, board CcAlerts): the words of
 * an alert, where it is, the sheet that dismisses it with a written reason, and the one that
 * assigns it. What the official may do comes from the row's own `can` flags; the server
 * decides everything else (a reason under 20 characters, an assignee who cannot see the alert).
 */

/** The part of an alert a sentence needs (a list row and a drawer's alert both have it). */
export interface AlertLike {
  id: string;
  number: string;
  signal: AlertRow["signal"];
  params: AlertRow["params"];
  academy: AlertRow["academy"];
  restricted: boolean;
}

export const NOTE_MIN = 20;
const NOTE_MAX = 500;

export function useAlertsWords() {
  const { t, td } = useI18n();
  const { day, date } = useFmt();
  const names = useNames();
  const values = (a: Pick<AlertLike, "params">) => {
    // A message that selects on the renewal needs a value, or the whole sentence prints raw.
    const out: Record<string, string | number> = { renewal: "not_started", ...a.params };
    for (const [key, value] of Object.entries(a.params)) {
      if (typeof value !== "string") continue;
      if (key === "date") out[key] = day(value);
      else if (key === "from" || key === "to") out[key] = date(value);
      else if (key === "areaId") out.place = names.area(value);
    }
    return out;
  };
  return {
    title: (a: AlertLike) =>
      td(`oversight.alerts.title.${a.signal}`, t("oversight.alert.generic.title"), values(a)),
    detail: (a: AlertLike) => {
      if (a.restricted) return t("oversight.alerts.restricted");
      const suffix = a.signal === "corrective_overdue" && a.params.caseId ? "_case" : "";
      return td(`oversight.alerts.detail.${a.signal}${suffix}`, "", values(a));
    },
    reason: (reason: AlertDismissReason) => td(`oversight.alerts.reason.${reason}`, reason),
  };
}

/** Where an alert is: the academy and its place, or what the alert names when it names none. */
export function AlertWhere({
  alert,
  link,
}: {
  alert: AlertRow;
  link: (children: ReactNode) => ReactNode;
}) {
  const { t, text } = useI18n();
  const names = useNames();
  const place = [
    alert.areaId ? names.area(alert.areaId) : "",
    alert.officeId ? names.office(alert.officeId) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (alert.restricted) return <span className="text-muted">{t("oversight.alerts.notShown")}</span>;
  if (alert.academy)
    return (
      <span className="block space-y-0.5">
        <span className="block font-medium">{link(text(alert.academy.name))}</span>
        <span className="block text-xs text-muted">{place}</span>
      </span>
    );
  const count = alert.params.count;
  return (
    <span className="block space-y-0.5">
      <span className="block font-medium">
        {alert.signal === "weather_alert" && typeof count === "number"
          ? t("oversight.alerts.academiesCount", { count })
          : t("oversight.alerts.notInRegister")}
      </span>
      <span className="block text-xs text-muted">
        {alert.signal === "weather_alert" && alert.officeId ? names.office(alert.officeId) : place}
      </span>
    </span>
  );
}

const REASONS: readonly AlertDismissReason[] = [
  "handled_in_case",
  "figures_wrong",
  "not_a_risk",
  "other",
];
const RETURNS: readonly AlertReturnRule[] = ["next_week", "only_if_worse"];

/**
 * "Dismiss this alert" (board CcAlerts, layer 2 of 2): a reason from four, the official's own
 * words, and what happens if the signal comes back. Written for the audit log with the
 * official's name; the academy never sees a dismissed alert.
 */
export function DismissAlertSheet({
  alert,
  caseId,
  level = 0,
  total = 1,
  onBack,
  onClose,
}: {
  alert: AlertLike;
  /** The case that already covers the signal, when the page knows it. */
  caseId?: string;
  /** Stacked on the alert's drawer: 1 of 2. */
  level?: number;
  total?: number;
  onBack?: () => void;
  onClose: () => void;
}) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const words = useAlertsWords();
  const authority = useAuthorityName();
  const dismiss = useDismissAlert();
  const wait = useRetryAfter(dismiss.error);
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [reason, setReason] = useState<AlertDismissReason | null>(null);
  const [note, setNote] = useState("");
  const [returns, setReturns] = useState<AlertReturnRule>("next_week");
  const [errors, setErrors] = useState<Partial<Record<"reason" | "note", true>>>({});
  const [person, setPerson] = useState(false);
  const dirty = reason !== null || note !== "";

  const submit = () => {
    setErrors({});
    setPerson(false);
    dismiss.mutate(
      {
        alertId: alert.id,
        reason: reason ?? ("" as AlertDismissReason),
        note,
        ifReturns: returns,
      },
      {
        intentKey: intent,
        onSuccess: () => {
          notify.success(t("oversight.alerts.dismiss.done"));
          onClose();
        },
        onError: (error) => {
          if (isPersonRefusal(error)) {
            setPerson(true);
          } else if (isApiError(error, "invalid_argument")) {
            const next: Partial<Record<"reason" | "note", true>> = {};
            for (const d of error.details) {
              if (d.field === "reason" || d.field === "note") next[d.field] = true;
            }
            setErrors(next);
          } else {
            notify.error(t("oversight.alerts.error"));
          }
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={dirty}
      footer={
        <>
          {onBack ? (
            <Button size="sm" variant="ghost" onPress={onBack}>
              {t("oversight.alerts.dismiss.back")}
            </Button>
          ) : null}
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            form="oversight-dismiss-alert"
            isDisabled={wait.waiting}
            isPending={dismiss.isPending}
            size="sm"
            type="submit"
            variant="danger"
          >
            {t("oversight.alerts.dismiss.action")}
          </Button>
        </>
      }
      kicker={`${words.title(alert)} · ${t("oversight.alerts.dismiss.layer", { level: n(level + 1), total: n(total + 1) })}`}
      level={level}
      title={t("oversight.alerts.dismiss.title")}
      onBack={onBack}
      onClose={onClose}
    >
      <RateLimitNotice error={dismiss.error} />
      <form
        noValidate
        className="space-y-5"
        id="oversight-dismiss-alert"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Notice
          kind="info"
          role="note"
          title={t("oversight.alerts.dismiss.intro", { authority })}
        />
        <div className="space-y-2">
          <ChoiceCards
            label={t("oversight.alerts.dismiss.why")}
            options={REASONS.map((r) => ({
              id: r,
              label: words.reason(r),
              description:
                r === "handled_in_case"
                  ? caseId
                    ? t("oversight.alerts.reason.handled_in_case.hint", { caseId })
                    : t("oversight.alerts.reason.handled_in_case.hintNone")
                  : td(`oversight.alerts.reason.${r}.hint`, ""),
            }))}
            value={reason}
            onChange={setReason}
          />
          {errors.reason ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.alerts.dismiss.error.reason")}
            </p>
          ) : null}
        </div>
        <CountedText
          counter={t("oversight.alerts.dismiss.counter", {
            min: n(NOTE_MIN),
            count: n(note.trim().length),
          })}
          errorMessage={
            person
              ? t("oversight.person.refused")
              : errors.note
                ? t("oversight.alerts.dismiss.error.note", { min: n(NOTE_MIN) })
                : undefined
          }
          label={t("oversight.alerts.dismiss.note")}
          max={NOTE_MAX}
          rows={4}
          value={note}
          onChange={(v) => {
            setNote(v);
            setPerson(false);
          }}
        />
        <ChoiceCards
          columns={2}
          label={t("oversight.alerts.dismiss.returns")}
          options={RETURNS.map((r) => ({ id: r, label: t(`oversight.alerts.dismiss.${r}`) }))}
          value={returns}
          onChange={setReturns}
        />
      </form>
    </OverlaySheet>
  );
}

/** The authority's short name for a sentence ("stays in NYSA's audit log"). */
function useAuthorityName(): string {
  const session = useSession();
  return session.data?.authority.shortName ?? "";
}

/** "Assign this alert": one picker over the officials who may take it. */
export function AssignAlertSheet({
  alert,
  current,
  level = 0,
  onClose,
}: {
  alert: AlertLike;
  current: string | null;
  /** Stacked on the alert's drawer: the layer above it. */
  level?: number;
  onClose: () => void;
}) {
  const { t, text } = useI18n();
  const words = useAlertsWords();
  const assign = useAssignAlert();
  const wait = useRetryAfter(assign.error);
  const intent = useIntentKey();
  const list = useAlerts({ limit: 1 });
  const [picked, setPicked] = useState<string | null>(current);
  const [refusal, setRefusal] = useState<string | null>(null);
  const assignees = list.data?.assignees ?? [];
  const NOBODY = "nobody";

  const submit = () => {
    setRefusal(null);
    const target = picked === NOBODY || picked === null ? null : picked;
    assign.mutate(
      { alertId: alert.id, officialId: target },
      {
        intentKey: intent,
        onSuccess: (row) => {
          notify.success(
            row.assignedTo
              ? t("oversight.alerts.assignedToast", { name: text(row.assignedTo.name) })
              : t("oversight.alerts.unassignedToast"),
          );
          onClose();
        },
        onError: (error) => {
          if (isApiError(error, "failed_precondition") && error.reason) setRefusal(error.reason);
          else notify.error(t("oversight.alerts.error"));
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={picked !== current}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            form="oversight-assign-alert"
            isDisabled={picked === current || picked === null || wait.waiting}
            isPending={assign.isPending}
            size="sm"
            type="submit"
            variant="primary"
          >
            {t("oversight.alerts.assign")}
          </Button>
        </>
      }
      kicker={<Ltr>{alert.number}</Ltr>}
      level={level}
      title={t("oversight.alerts.assignTitle")}
      onBack={level > 0 ? onClose : undefined}
      onClose={onClose}
    >
      <RateLimitNotice error={assign.error} />
      <form
        noValidate
        className="space-y-4"
        id="oversight-assign-alert"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="text-sm font-medium">{words.title(alert)}</p>
        {refusal ? (
          <Notice
            kind="danger"
            role="alert"
            title={t(
              refusal === "assignee_not_lead"
                ? "oversight.alerts.assignError.assignee_not_lead"
                : "oversight.alerts.assignError.assignee_out_of_reach",
            )}
          />
        ) : null}
        <Picker
          isRequired
          label={t("oversight.alerts.assignTo")}
          options={[
            ...assignees.map((o) => ({ id: o.id, label: text(o.name) })),
            { id: NOBODY, label: t("oversight.alerts.assignNobody") },
          ]}
          value={picked ?? (current === null ? NOBODY : null)}
          onChange={setPicked}
        />
      </form>
    </OverlaySheet>
  );
}
