import type { OversightSession, VisitRules } from "@academorix/oversight-api";
import { useIntentKey, useSaveVisitRules, useVisitRules } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { QueryState } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { Block, SettingsPage } from "@/components/settings/parts";
import { StaleNotice } from "@/components/settings/stale-notice";
import { SwitchRow } from "@/components/settings/switch-row";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import {
  changedFields,
  choicesOf,
  draftOf,
  numberProblems,
  RULE_NUMBERS,
  saveInputOf,
  wholeNumber,
  type RuleNumber,
  type RulesDraft,
} from "@/functions/visit-rules.function";
import { knownFields } from "@/functions/write-failure.function";

/*
 * Settings, Visits: the authority's rules for visits (`getVisitRules`, `saveVisitRules`). The presence lock first:
 * with it on an inspector starts a visit only at the place (the branch's outline plus a margin), or by one of the
 * ways through, every one of which is counted and reviewed. It is off until an administrator turns it on and it
 * changes things for other people, so it waits for Save and sends the revision it was read at: someone who saved
 * first gets "This changed while you were editing" and nothing is written twice. The numbers beside it are the
 * margin, the attempts before a notice goes out, the share of clean visits the office reviews and the days of the
 * report; each has the range the contract names. Only an administrator edits (`canEdit`); everyone else who reaches
 * the page reads it.
 */

const UNIT: Record<RuleNumber, string> = {
  placeMarginMeters: "oversight.visitRules.unit.meters",
  attemptsBeforeNotice: "oversight.visitRules.unit.attempts",
  reviewSamplePct: "oversight.visitRules.unit.percent",
  mysteryRevealDays: "oversight.visitRules.unit.days",
  maxVisitsPerInspectorInARow: "oversight.visitRules.unit.visits",
  reportDays: "oversight.visitRules.unit.days",
  licenceCodeValidMinutes: "oversight.visitRules.unit.minutes",
  mysteryExtensionMaxMinutes: "oversight.visitRules.unit.minutes",
  foreignUnsentMaxDays: "oversight.visitRules.unit.days",
  immediateMeasureHours: "oversight.visitRules.unit.hours",
  immediateMeasureSecondPersonHours: "oversight.visitRules.unit.hours",
  supervisorCodeMinutes: "oversight.visitRules.unit.minutes",
  codeAttempts: "oversight.visitRules.unit.attempts",
  pressWindowHours: "oversight.visitRules.unit.hours",
  presenceChallengeMinutes: "oversight.visitRules.unit.minutes",
  deviceBindingMinutes: "oversight.visitRules.unit.minutes",
};

/** The numbers in the order the page shows them, each with its words. */
const ORDER: readonly RuleNumber[] = [
  "placeMarginMeters",
  "attemptsBeforeNotice",
  "reviewSamplePct",
  "maxVisitsPerInspectorInARow",
  "reportDays",
  "mysteryRevealDays",
  "licenceCodeValidMinutes",
  "mysteryExtensionMaxMinutes",
  "foreignUnsentMaxDays",
  "immediateMeasureHours",
  "immediateMeasureSecondPersonHours",
  "supervisorCodeMinutes",
  "codeAttempts",
  "pressWindowHours",
  "presenceChallengeMinutes",
  "deviceBindingMinutes",
];

function Form({
  rules,
  reload,
  reloading,
}: {
  rules: VisitRules;
  reload: () => void;
  reloading: boolean;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const save = useSaveVisitRules();
  const fail = useWriteFail();
  const intent = useIntentKey();
  const [draft, setDraft] = useState<RulesDraft | null>(null);
  const [marked, setMarked] = useState<readonly RuleNumber[]>([]);
  const [stale, setStale] = useState(false);
  const current = draft ?? draftOf(rules);
  const changed = changedFields(rules, current);
  const can = rules.canEdit;
  // The lock cannot be switched on while only the demo's simulated proof of the device exists (the server refuses it too).
  const lockNeedsRealProof = rules.deviceProof === "simulated" && current.presenceLock !== "on";

  const send = () => {
    setStale(false);
    const problems = numberProblems(current);
    setMarked(problems);
    if (problems.length > 0) {
      notify.error(t("oversight.settings.error.invalid_argument"));
      return;
    }
    const input = saveInputOf(rules, current);
    if (!input) return;
    save.mutate(input, {
      intentKey: intent,
      onSuccess: () => {
        intent.renew();
        notify.success(t("oversight.visitRules.saved"));
        setDraft(null);
        setMarked([]);
      },
      onError: (error) => {
        const failure = fail(error, ["fields", "stale"]);
        if (failure?.kind === "stale") setStale(true);
        if (failure?.kind === "fields") {
          const known = knownFields(failure, RULE_NUMBERS);
          setMarked(known);
          if (known.length === 0) notify.error(t("oversight.settings.error.invalid_argument"));
        }
      },
    });
  };

  return (
    <div className="space-y-5">
      {stale ? (
        <StaleNotice
          isPending={reloading}
          onReload={() => {
            // The current version is read again and the form starts from it (a new revision is a new form).
            reload();
            setStale(false);
          }}
        />
      ) : null}
      {!can ? <Notice title={t("oversight.visitRules.readOnly")} /> : null}
      <Block title={t("oversight.visitRules.lock.title")}>
        <Notice
          kind={current.presenceLock === "on" ? "warning" : "info"}
          role="note"
          title={t(`oversight.visitRules.lock.${current.presenceLock}`)}
        >
          {t("oversight.visitRules.lock.why")}
        </Notice>
        <SwitchRow
          hint={t("oversight.visitRules.lock.hint")}
          isDisabled={!can || lockNeedsRealProof}
          isSelected={current.presenceLock === "on"}
          label={t("oversight.visitRules.lock.label")}
          onChange={(on) => setDraft({ ...current, presenceLock: on ? "on" : "off" })}
        />
        <p className="text-xs text-muted">
          {t(
            lockNeedsRealProof
              ? "oversight.visitRules.lock.simulated"
              : "oversight.visitRules.lock.devices",
          )}
        </p>
      </Block>
      <Block title={t("oversight.visitRules.numbers.title")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {ORDER.map((field) => {
            const value = wholeNumber(current.numbers[field]) ?? rules[field];
            return (
              <Picker
                key={field}
                isRequired
                description={t(`oversight.visitRules.${field}.hint`)}
                errorMessage={t("oversight.visitRules.outOfRange")}
                isDisabled={!can}
                isInvalid={marked.includes(field)}
                label={t(`oversight.visitRules.${field}`)}
                options={choicesOf(field, rules[field]).map((v) => ({
                  id: String(v),
                  label: t(UNIT[field] as "oversight.visitRules.unit.days", { count: v, n: n(v) }),
                }))}
                value={String(value)}
                onChange={(id) =>
                  id && setDraft({ ...current, numbers: { ...current.numbers, [field]: id } })
                }
              />
            );
          })}
        </div>
      </Block>
      {can ? (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            isDisabled={changed.length === 0 || save.isPending}
            size="sm"
            variant="secondary"
            onPress={() => {
              setDraft(null);
              setMarked([]);
            }}
          >
            {t("oversight.visitRules.discard")}
          </Button>
          <Button
            isDisabled={changed.length === 0}
            isPending={save.isPending}
            size="sm"
            variant="primary"
            onPress={send}
          >
            {t("oversight.visitRules.save")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function VisitRulesSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const rules = useVisitRules();
  return (
    <SettingsPage
      description={t("oversight.visitRules.description", {
        authority: text(session.authority.name),
      })}
      title={t("oversight.settings.nav.visitRules")}
    >
      <QueryState query={rules} rows={6}>
        {(r) => (
          // A new revision is a new form: what was typed on the old one is dropped with it.
          <Form
            key={r.revision}
            reload={() => void rules.refetch()}
            reloading={rules.isFetching}
            rules={r}
          />
        )}
      </QueryState>
    </SettingsPage>
  );
}
