import type { PendingAction, StandardView } from "@academorix/oversight-api";
import { isApiError, isPendingApproval } from "@academorix/oversight-api";
import {
  useIntentKey,
  useSaveStandardChange,
  useStandard,
  useStandardChangeEffect,
} from "@academorix/oversight-api/react";
import { Button, Label, Switch } from "@heroui/react";
import { useState } from "react";

import { ApprovalSent } from "@/components/approval-kit/approval-kit";
import { Ltr } from "@/components/case-kit/case-kit";
import { useEditGuard } from "@/components/conflict-guard/conflict-guard";
import { EntityLink } from "@/components/entity-link/entity-link";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { AsOfLine, Loading } from "@/components/kit/kit";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { useStandardWords } from "@/components/standards-kit/standards-kit";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Change a standard in the draft of the next version (design canvas, board CcStandard, second
 * frame): the gate and, where the standard has one, the grace; what the change would do to
 * academies today, shown before it is saved; and the reason academies read in the change list.
 * The version in force is never touched. What a change does is worked out by the server.
 */

const FORM_ID = "oversight-standard-change";
const WHY_MAX = 500;

export function StandardChangeSheet({
  view,
  onClose,
}: {
  view: StandardView;
  onClose: () => void;
}) {
  const { t, td, text, band } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const words = useStandardWords();
  const sentence = useTextRef();
  const save = useSaveStandardChange();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(save.error);
  // One intent per open form: a retry after a lost answer replays the first attempt. The record is
  // read again (the page's own read) when someone saved a newer version while this form was open.
  const intent = useIntentKey();
  const record = useStandard(view.id);
  const guard = useEditGuard({
    revision: view.revision,
    reload: async () => (await record.refetch()).data?.revision,
    intent,
  });
  // The change was held for approval: nothing was saved yet.
  const [held, setHeld] = useState<PendingAction | null>(null);
  const draft = view.draft;
  const saved = draft?.change ?? null;
  const [gate, setGate] = useState(saved?.gate ?? view.gate);
  const [grace, setGrace] = useState<"keep" | "none">(saved?.grace ?? "keep");
  const [why, setWhy] = useState(saved?.why ?? "");
  const [fieldErrors, setFieldErrors] = useState<readonly string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [person, setPerson] = useState(false);

  const differs = gate !== view.gate || grace !== "keep";
  const effect = useStandardChangeEffect(differs ? { standardId: view.id, gate, grace } : null);
  const version = draft?.version ?? "";
  const lowest = band("below");

  const submit = () => {
    setFieldErrors([]);
    setPerson(false);
    setRefusal(null);
    save.mutate(
      { standardId: view.id, gate, grace, why, ...guard.field },
      {
        intentKey: intent,
        onSuccess: (answer) => {
          // A chain governs this change: it waits for its approvers and the draft is untouched.
          if (isPendingApproval(answer)) return setHeld(answer.approval);
          notify.success(t("oversight.standards.change.saved", { version }));
          onClose();
        },
        onError: (error) => {
          if (guard.failed(error)) return;
          if (isPersonRefusal(error)) setPerson(true);
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setFieldErrors(error.details.map((d) => d.field));
          else if (
            (isApiError(error, "invalid_argument") || isApiError(error, "failed_precondition")) &&
            error.reason
          )
            setRefusal(error.reason);
          else notify.error(t("oversight.standards.change.error.generic"));
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={
        held === null &&
        (gate !== (saved?.gate ?? view.gate) ||
          grace !== (saved?.grace ?? "keep") ||
          why !== (saved?.why ?? ""))
      }
      footer={
        held ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={guard.changed || wait.waiting}
              isPending={save.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.standards.change.save", { version })}
            </Button>
          </>
        )
      }
      kicker={
        <>
          {words.title(view)} · {t("oversight.standards.change.kicker", { version })}
        </>
      }
      title={t("oversight.standards.change.title")}
      width="wide"
      onClose={onClose}
    >
      {held ? <ApprovalSent approval={held} onFinish={onClose} /> : null}
      {held ? null : guard.notice}
      {held ? null : <RateLimitNotice error={save.error} />}
      <form
        noValidate
        className="space-y-6"
        hidden={held !== null}
        id={FORM_ID}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {refusal ? (
          <Notice
            kind="danger"
            role="alert"
            title={td(
              `oversight.standards.change.error.${refusal}`,
              t("oversight.standards.change.error.generic"),
            )}
          />
        ) : (
          <Notice
            kind="info"
            title={t("oversight.standards.change.notice", {
              version,
              inForce: view.pack.version,
            })}
          />
        )}

        <p className="text-sm text-muted">
          <Ltr>{view.key}</Ltr>
        </p>

        <Switch isSelected={gate} onChange={(next: boolean) => setGate(next)}>
          <Switch.Content className="items-start">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="flex min-w-0 flex-col items-start gap-0.5">
              <Label className="text-sm font-medium">{t("oversight.standard.gate")}</Label>
              <span className="block text-xs text-muted">
                {t("oversight.standards.gate.means", { band: lowest })}
              </span>
            </span>
          </Switch.Content>
        </Switch>

        {view.facts.measure ? (
          <div className="space-y-1 text-sm">
            <p className="font-medium">{t("oversight.standards.fact.measure")}</p>
            <p className="text-muted">{sentence("oversight.standards.", view.facts.measure)}</p>
          </div>
        ) : null}

        {draft?.hasGrace ? (
          <div className="space-y-2">
            <ChoiceCards
              label={t("oversight.standards.fact.grace")}
              options={[
                {
                  id: "keep",
                  label: view.facts.grace
                    ? sentence("oversight.standards.", view.facts.grace)
                    : t("oversight.standards.grace.keep"),
                  description: t("oversight.standards.change.graceKeepHint", {
                    inForce: view.pack.version,
                  }),
                },
                {
                  id: "none",
                  label: t("oversight.standards.grace.none"),
                  description: t("oversight.standards.change.graceNoneHint"),
                },
              ]}
              value={grace}
              onChange={setGrace}
            />
            {fieldErrors.includes("grace") ? (
              <p className="text-sm text-danger" role="alert">
                {t("oversight.standards.change.error.grace")}
              </p>
            ) : null}
          </div>
        ) : null}

        <section className="space-y-3 rounded-surface bg-surface-secondary p-4">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{t("oversight.standards.change.effect")}</h3>
            {effect.data ? <AsOfLine at={effect.data.workedOutAt} /> : null}
          </header>
          {!differs ? (
            <p className="text-sm text-muted">{t("oversight.standards.change.effectNone")}</p>
          ) : effect.data ? (
            <div className="space-y-3 text-sm">
              <p className="font-medium">
                {t("oversight.standards.change.wouldMove", {
                  academies: effect.data.wouldMove,
                  band: lowest,
                })}
              </p>
              {effect.data.staffInGrace !== undefined && effect.data.wouldMove > 0 ? (
                <p className="text-muted">
                  {t("oversight.standards.change.staffInGrace", {
                    staff: effect.data.staffInGrace,
                  })}
                </p>
              ) : null}
              {effect.data.byOffice.length ? (
                <KpiTiles label={t("oversight.standards.change.byOffice")}>
                  {effect.data.byOffice.map((o) => (
                    <KpiTile
                      key={o.officeId}
                      hint={t("oversight.standards.academiesWord", { academies: o.academies })}
                      label={names.office(o.officeId)}
                      value={n(o.academies)}
                    />
                  ))}
                </KpiTiles>
              ) : null}
              {effect.data.includes.length ? (
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <span>{t("oversight.standards.change.includes")}</span>
                  {effect.data.includes.map((a) => (
                    <EntityLink key={a.id} entity={{ kind: "academy", id: a.id }}>
                      {text(a.name)}
                    </EntityLink>
                  ))}
                  {effect.data.more > 0 ? (
                    <span className="text-muted">
                      {t("oversight.standards.change.more", { more: effect.data.more })}
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          ) : effect.isError ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.standards.change.error.generic")}
            </p>
          ) : (
            <Loading rows={2} />
          )}
        </section>

        <CountedText
          counter={t("oversight.issue.counter", { count: n(why.length), max: n(WHY_MAX) })}
          description={t("oversight.standards.change.whyHint", {
            version,
            days: draft?.noticeDays ?? 0,
          })}
          errorMessage={
            person
              ? t("oversight.person.refused")
              : fieldErrors.includes("why")
                ? t("oversight.standards.change.error.why")
                : undefined
          }
          label={t("oversight.standards.change.why")}
          max={WHY_MAX}
          rows={3}
          value={why}
          onChange={(v) => {
            setWhy(v);
            setPerson(false);
          }}
        />
      </form>
    </OverlaySheet>
  );
}
