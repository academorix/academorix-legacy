import type { IncidentKind, VisitChecklist } from "@academorix/oversight-api";
import { holdsAPerson } from "@academorix/oversight-api/privacy";
import { useIntentKey } from "@academorix/oversight-api/react";
import { Button, Checkbox, CheckboxGroup, FieldError, Label } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards, ClockField, CountedText } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { useI18n } from "@/components/i18n/i18n";
import { useVisitWrites } from "@/components/inspector-outbox/inspector-outbox";
import {
  AGE_BANDS,
  clockOfDate,
  emptyIncident,
  GROUP_KEYS,
  incidentFields,
  incidentProblems,
  INCIDENT_ACTIONS,
  INCIDENT_KINDS,
  INCIDENT_PLACES,
  INVOLVED_ROLES,
  isWorry,
  NOTE_MAX,
  withInvolved,
  withKind,
  type IncidentDraft,
  type IncidentProblem,
} from "@/functions/incident-form.function";
import { notify } from "@/components/notify/notify";

/*
 * "Report an incident" (wave 5): something that happens during the visit, written as a structured report: a kind,
 * what was done at once, who was involved by role, an age band only with an athlete, a published group key, when
 * and where, and a note that never names a person. The rules are in `lib/incident-form.ts` (pure: what the kind
 * clears, what is refused, what is sent). A worry about a child's safety shows one question only, whether the report
 * the law asks for was made: no description, no name, no place. The report is written on this phone and sent in order
 * with the visit's other items, with or without signal.
 */

const KIND_COLUMNS = 1 as const;

export function IncidentSheet({
  checklist,
  kicker,
  onClose,
}: {
  checklist: VisitChecklist;
  kicker?: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const writes = useVisitWrites();
  const intent = useIntentKey();
  const [draft, setDraft] = useState<IncidentDraft>(() => emptyIncident(new Date()));
  const [problems, setProblems] = useState<ReadonlySet<IncidentProblem>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const worry = isWorry(draft.kind);
  const change = (next: IncidentDraft) => {
    setDraft(next);
    setDirty(true);
  };
  const has = (p: IncidentProblem) => problems.has(p);

  const send = () => {
    const now = new Date();
    const found = incidentProblems(draft, holdsAPerson, now);
    setProblems(found);
    if (found.size || !writes || saving) return;
    setSaving(true);
    void writes
      .incident(checklist, { incident: incidentFields(draft, now), key: intent.key })
      .then(
        () => {
          intent.renew();
          notify.success(t("oversight.visitIncident.queued"));
          onClose();
        },
        () => notify.error(t("oversight.visitIncident.failed")),
      )
      .finally(() => setSaving(false));
  };

  const body = (
    <div className="space-y-4">
      <ChoiceCards<IncidentKind>
        columns={KIND_COLUMNS}
        label={t("oversight.visitIncident.kind.label")}
        options={INCIDENT_KINDS.map((k) => ({
          id: k,
          label: t(`oversight.visitIncident.kind.${k}`),
        }))}
        value={draft.kind}
        onChange={(kind) => change(withKind(draft, kind))}
      />
      {has("kind") ? (
        <p className="text-sm text-danger" role="alert">
          {t("oversight.visitIncident.error.kind")}
        </p>
      ) : null}

      {draft.kind === "immediate_danger" ? (
        <Notice kind="warning" role="note" title={t("oversight.visitIncident.danger")} />
      ) : null}

      {worry ? (
        <>
          <Notice kind="info" role="note" title={t("oversight.visitIncident.worry.title")}>
            {t("oversight.visitIncident.worry.body")}
          </Notice>
          <ChoiceCards<"yes" | "no">
            columns={2}
            label={t("oversight.visitIncident.statutory.label")}
            options={[
              { id: "yes", label: t("oversight.visitIncident.statutory.yes") },
              { id: "no", label: t("oversight.visitIncident.statutory.no") },
            ]}
            value={draft.statutory === null ? null : draft.statutory ? "yes" : "no"}
            onChange={(v) => change({ ...draft, statutory: v === "yes" })}
          />
          {has("statutory") ? (
            <p className="text-sm text-danger" role="alert">
              {t("oversight.visitIncident.error.statutory")}
            </p>
          ) : null}
        </>
      ) : draft.kind ? (
        <>
          <CheckboxGroup
            isRequired
            isInvalid={has("actions")}
            value={draft.actions}
            onChange={(v) =>
              change({
                ...draft,
                actions: INCIDENT_ACTIONS.filter((a) => (v as string[]).includes(a)),
              })
            }
          >
            <Label>{t("oversight.visitIncident.actions.label")}</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {INCIDENT_ACTIONS.map((a) => (
                <Checkbox key={a} value={a}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <Label className="text-sm">{t(`oversight.visitIncident.action.${a}`)}</Label>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </div>
            {has("actions") ? (
              <FieldError>{t("oversight.visitIncident.error.actions")}</FieldError>
            ) : null}
          </CheckboxGroup>

          <CheckboxGroup
            isRequired
            isInvalid={has("involved")}
            value={draft.involved}
            onChange={(v) => {
              // One role at a time keeps the age band tied to "an athlete" (taking it off clears the band).
              const added = INVOLVED_ROLES.find(
                (r) => (v as string[]).includes(r) !== draft.involved.includes(r),
              );
              change(added ? withInvolved(draft, added) : draft);
            }}
          >
            <Label>{t("oversight.visitIncident.involved.label")}</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {INVOLVED_ROLES.map((r) => (
                <Checkbox key={r} value={r}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <Label className="text-sm">{t(`oversight.visitIncident.role.${r}`)}</Label>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </div>
            {has("involved") ? (
              <FieldError>{t("oversight.visitIncident.error.involved")}</FieldError>
            ) : null}
          </CheckboxGroup>

          {draft.involved.includes("athlete") ? (
            <Picker
              label={t("oversight.visitIncident.ageBand.label")}
              options={AGE_BANDS.map((b) => ({
                id: b,
                label: t(`oversight.visitIncident.age.${b}`),
              }))}
              value={draft.ageBand}
              onChange={(b) => change({ ...draft, ageBand: b as IncidentDraft["ageBand"] })}
            />
          ) : null}

          <Picker
            label={t("oversight.visitIncident.group.label")}
            options={GROUP_KEYS.map((key) => ({
              id: key,
              label: key.startsWith("u")
                ? t("oversight.visitIncident.group.under", { age: key.slice(1) })
                : key === "mixed"
                  ? t("oversight.visitIncident.group.mixed")
                  : t("oversight.visitIncident.group.adult"),
            }))}
            value={draft.groupKey}
            onChange={(key) => change({ ...draft, groupKey: key })}
          />

          <Picker
            isRequired
            errorMessage={has("where") ? t("oversight.visitIncident.error.where") : undefined}
            isInvalid={has("where")}
            label={t("oversight.visitIncident.where.label")}
            options={INCIDENT_PLACES.map((p) => ({
              id: p,
              label: t(`oversight.visitIncident.place.${p}`),
            }))}
            value={draft.where}
            onChange={(p) => change({ ...draft, where: p as IncidentDraft["where"] })}
          />

          <CountedText
            counter={t("oversight.visitIncident.note.counter", {
              count: draft.note.length,
              max: NOTE_MAX,
            })}
            description={t("oversight.visitIncident.note.hint")}
            errorMessage={
              has("note_person")
                ? t("oversight.person.refused")
                : has("note_long")
                  ? t("oversight.visitIncident.error.noteLong")
                  : undefined
            }
            isRequired={false}
            label={t("oversight.visitIncident.note.label")}
            max={NOTE_MAX}
            rows={3}
            value={draft.note}
            onChange={(note) => change({ ...draft, note })}
          />
        </>
      ) : null}

      {draft.kind ? (
        <ClockField
          description={t("oversight.visitIncident.when.hint")}
          errorMessage={has("at") ? t("oversight.visitIncident.error.at") : undefined}
          label={t("oversight.visitIncident.when.label")}
          onChange={(clock) => change({ ...draft, at: clock || clockOfDate(new Date()) })}
        />
      ) : null}
    </div>
  );

  const footer = (
    <>
      <Button isDisabled={saving} size="sm" variant="secondary" onPress={onClose}>
        {t("oversight.visitIncident.cancel")}
      </Button>
      <Button
        isDisabled={writes === null}
        isPending={saving}
        size="sm"
        variant="primary"
        onPress={send}
      >
        {t("oversight.visitIncident.send")}
      </Button>
    </>
  );

  return (
    <OverlaySheet
      dirty={dirty}
      footer={footer}
      kicker={kicker}
      title={t("oversight.visitIncident.title")}
      onClose={onClose}
    >
      {body}
    </OverlaySheet>
  );
}
