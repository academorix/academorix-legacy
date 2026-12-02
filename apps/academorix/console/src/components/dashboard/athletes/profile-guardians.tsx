import { EmptyState } from "@/components/platform/empty-state";
import type { AdminAthleteDetail, GuardianView } from "@academorix/api";
import { useMarkFallback } from "@academorix/i18n/react";
import {
  useConsentReport,
  useRecordPaperConsentForm,
  useUpsertGuardianLink,
} from "@academorix/api/react";
import {
  channelLabel,
  CONSENT_CENTER_KINDS,
  CONSENT_KINDS,
  fullName,
  PAPER_FORM_KINDS,
} from "@academorix/domain";
import {
  ChevronRight,
  CircleCheck,
  CircleXmark,
  Envelope,
  FileArrowUp,
  Handset,
  Plus,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { PersonAvatar } from "@academorix/ui/web";
import { notify } from "@/components/platform/notify";
import { useMemo, useState } from "react";

import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { StackedDrawer, useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { formatDate } from "../format";
import {
  GUARDIAN_STACK_ID,
  GuardianBadges,
  GuardianProfile,
  guardianName,
  guardianUpsertInput,
} from "./guardian-360";
import { useSafetyLabels } from "../safety/kit";
import {
  ConsentStandingChip,
  PaperFormDrawer,
  PaperFormMeta,
  PaperScanLink,
} from "../safety/paper-consent";
import { consentStandingWord, decidedByPerson } from "../safety/safeguarding-model";
import { RowsSkeleton } from "../ui";
import { TabHeader } from "./profile-kit";
import { CONSENT_LABEL, guardianFormFlow, useExistingGuardians } from "./register-flow";
import { Notice } from "@/components/platform";

/*
 * Profile tabs: Guardians (relationship badges, payer, pick-up, custody; a row opens the
 * guardian's own drawer — guardian-360.tsx — where edit / make primary / remove live; "Add"
 * links an account or creates one) and Consents (the effective consent per kind + each
 * guardian's latest decision, read-only; staff put a guardian's signed paper form on file,
 * ACA-2584).
 * Every write is gated by the server's `can` on the detail read.
 */

const name = guardianName;

export function GuardiansTab({ detail }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const formFlow = useMemo(() => guardianFormFlow(t), [t]);
  const stack = useStackedOverlay();
  const existing = useExistingGuardians();
  const upsert = useUpsertGuardianLink();
  const coach = useIsTeamScoped();
  const [adding, setAdding] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const can = detail.can.manageGuardians;
  const athleteId = detail.athlete.id;
  const linked = new Set(detail.guardians.map((g) => g.userId as string));
  const opened = detail.guardians.find((g) => g.userId === openId) ?? null;

  const openGuardian = (g: GuardianView) => {
    setOpenId(g.userId);
    stack.setIsOpen(GUARDIAN_STACK_ID, true);
  };

  return (
    <div className="space-y-4">
      <TabHeader
        action={
          can ? (
            <Button
              variant="primary"
              onPress={() => {
                setAdding((n) => n + 1);
                stack.setIsOpen("profile-guardian", true);
              }}
            >
              <Plus aria-hidden className="size-4" />
              {t("console.athletes.guardian.add")}
            </Button>
          ) : null
        }
        title={t("console.athletes.profile.tab.guardians")}
      >
        {t("console.athletes.guardians.hint")}
      </TabHeader>
      {detail.guardians.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="guardian"
          title={t("console.athletes.guardians.empty")}
          why={t("console.athletes.guardians.emptyWhy")}
        />
      ) : (
        <ul className="space-y-3">
          {detail.guardians.map((g) => (
            <li key={g.userId}>
              <button
                aria-label={t("console.people360.guardian.open", { name: name(g) })}
                className="flex w-full items-start gap-3 rounded-control border border-separator p-4 text-start transition-colors hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus"
                type="button"
                onClick={() => openGuardian(g)}
              >
                <PersonAvatar kind="guardian" name={name(g)} publicId={g.userId} size="md" />
                <span className="min-w-0 flex-1 space-y-1.5">
                  <span className="flex flex-wrap items-center gap-2 font-semibold">
                    {name(g)}
                    <GuardianBadges guardian={g} />
                  </span>
                  <span className="type-small flex flex-wrap gap-x-4 gap-y-1 text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Envelope aria-hidden className="size-3.5" />
                      {g.user.email}
                    </span>
                    {g.user.phone ? (
                      <span className="type-data inline-flex items-center gap-1.5" dir="ltr">
                        <Handset aria-hidden className="size-3.5" />
                        {g.user.phone}
                      </span>
                    ) : null}
                  </span>
                  <span className="type-small block text-muted">
                    {g.canPickUp
                      ? t("console.athletes.guardians.mayCollect")
                      : t("console.athletes.guardians.mayNotCollect")}{" "}
                    · {g.communication.channels.map(channelLabel).join(", ")}
                  </span>
                  {g.custodyNote ? (
                    <Notice kind="warning">
                      {t("console.athletes.guardian.custody", { note: g.custodyNote })}
                    </Notice>
                  ) : null}
                </span>
                <ChevronRight
                  aria-hidden
                  className="mt-2 size-4 shrink-0 text-muted rtl:-scale-x-100"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      {can ? (
        <CreateFlow
          key={adding}
          data={{
            initial: null,
            existing: existing.filter((x) => !linked.has(x.id)),
            takenEmails: detail.guardians.map((g) => g.user.email.toLowerCase()),
            isFirst: detail.guardians.length === 0,
          }}
          flow={{
            ...formFlow,
            title: t("console.athletes.guardian.add"),
            submitLabel: t("console.athletes.guardians.link"),
          }}
          mode={{ kind: "stacked", id: "profile-guardian" }}
          size="lg"
          onSubmit={async (v) => {
            await upsert.mutateAsync(guardianUpsertInput(athleteId, v));
            notify.success(t("console.athletes.guardians.linked"));
          }}
        />
      ) : null}
      <StackedDrawer ariaLabel={opened ? name(opened) : undefined} id={GUARDIAN_STACK_ID} size="lg">
        {opened ? <GuardianProfile coach={coach} detail={detail} guardian={opened} /> : null}
      </StackedDrawer>
    </div>
  );
}

// --- consents -------------------------------------------------------------------------------

function Granted({ on }: { on: boolean }) {
  const t = useT();
  return on ? (
    <span className="inline-flex items-center gap-1 type-small font-medium text-success">
      <CircleCheck aria-hidden className="size-4" />
      {t("console.athletes.consents.given")}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 type-small font-medium text-muted">
      <CircleXmark aria-hidden className="size-4" />
      {t("console.athletes.consents.notGiven")}
    </span>
  );
}

const when = (at: string | null) => (at ? formatDate(at.slice(0, 10)) : null);

const PAPER_STACK_ID = "profile-paper-form";

/*
 * ACA-2584 (CTO ruling, FIG-88): staff never record a consent as if the guardian gave it. This tab
 * reads the decisions (each with who stands behind it) and, for staff the server lets manage
 * guardians, puts a guardian's signed paper form on file. A guardian changes their own decision in
 * the family app; there is no staff switch here.
 */
export function ConsentsTab({ detail }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const labels = useSafetyLabels();
  const mark = useMarkFallback();
  const stack = useStackedOverlay();
  const report = useConsentReport();
  const record = useRecordPaperConsentForm();
  const can = detail.can.manageGuardians;
  const athleteId = detail.athlete.id;
  const row = report.data?.rows.find((r) => r.athleteId === athleteId) ?? null;
  const onPaper = row
    ? PAPER_FORM_KINDS.filter((k) => {
        const word = consentStandingWord(row.current[k]);
        return (
          ((word === "paper" || word === "paperLegacy" || word === "unconfirmed") &&
            row.current[k].paperForm) ||
          (word === "pending" && row.current[k].pendingPaper)
        );
      })
    : [];
  // CTO ruling (1) (ACA-2584 r8): legacy records made after the athlete's 18th birthday by a
  // guardian or staff stay in the history and are not counted (the server's count per kind).
  const notCounted = row
    ? CONSENT_CENTER_KINDS.flatMap((k) => {
        const count = row.current[k].notCountedAfterAdult ?? 0;
        return count > 0 ? [{ kind: k, count }] : [];
      })
    : [];

  const history = useMemo(
    () =>
      detail.guardians
        .flatMap((g) =>
          CONSENT_KINDS.map((k) => ({
            key: `${g.userId}-${k}`,
            guardian: name(g),
            kind: k,
            granted: g.consents[k],
            at: g.consentLog[k].at,
            byGuardian: g.consentLog[k].by === g.userId,
          })),
        )
        .filter((h) => h.at)
        .sort((a, b) => (a.at! < b.at! ? 1 : -1)),
    [detail.guardians],
  );

  return (
    <div className="space-y-5">
      <TabHeader title={t("console.athletes.consents.effective")}>
        {t("console.athletes.consents.effectiveHint")}
      </TabHeader>
      <ul className="divide-y divide-separator rounded-surface border border-separator">
        {CONSENT_KINDS.map((k) => {
          const c = detail.consents[k];
          return (
            <li key={k} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{t(CONSENT_LABEL[k])}</p>
                <p className="type-small text-muted">
                  {c.byName
                    ? `${c.byName}${c.at ? ` · ${when(c.at)}` : ""}`
                    : t("console.athletes.consents.noDecision")}
                </p>
              </div>
              <ConsentStandingChip state={c} />
            </li>
          );
        })}
      </ul>

      <TabHeader
        action={
          can ? (
            <Button variant="secondary" onPress={() => stack.setIsOpen(PAPER_STACK_ID, true)}>
              <FileArrowUp aria-hidden className="size-4" />
              {t("console.paperForm.action")}
            </Button>
          ) : null
        }
        title={t("console.paperForm.sectionTitle")}
      >
        {t("console.paperForm.sectionHint")}
      </TabHeader>
      {report.isPending ? (
        <RowsSkeleton label={t("console.paperForm.sectionTitle")} rows={2} />
      ) : onPaper.length && row ? (
        <ul className="divide-y divide-separator rounded-surface border border-separator">
          {onPaper.map((k) => {
            const s = row.current[k];
            // R2: a form received after the guardian's own no is shown as waiting for them.
            const form = s.paperForm ?? s.pendingPaper ?? null;
            return (
              <li key={k} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">
                    {mark(`console.care.safety.kit.consentKind.${k}`, labels.consentKind(k))}
                  </p>
                  {form ? <PaperFormMeta paperForm={form} /> : null}
                  {form ? <PaperScanLink athleteId={athleteId} paperForm={form} /> : null}
                </div>
                <ConsentStandingChip state={s} />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="type-small text-muted">{t("console.paperForm.none")}</p>
      )}

      <TabHeader title={t("console.athletes.consents.byGuardian")}>
        {t("console.athletes.consents.familyOnly")}
      </TabHeader>
      {detail.guardians.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="guardian"
          title={t("console.athletes.guardians.empty")}
          why={t("console.athletes.consents.emptyWhy")}
        />
      ) : (
        <div className="space-y-3">
          {detail.guardians.map((g) => (
            <section
              key={g.userId}
              aria-label={name(g)}
              className="rounded-surface border border-separator p-4"
            >
              <h4 className="font-semibold">{name(g)}</h4>
              <ul className="mt-2 space-y-2">
                {CONSENT_KINDS.map((k) => (
                  <li key={k} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="type-small">
                      {t(CONSENT_LABEL[k])}
                      <span className="type-small block text-muted">
                        {g.consentLog[k].at
                          ? `${when(g.consentLog[k].at)} · ${
                              g.consentLog[k].by === g.userId
                                ? t("console.athletes.consents.byTheGuardian")
                                : t("console.athletes.consents.recordedByStaff")
                            }`
                          : t("console.athletes.consents.neverRecorded")}
                      </span>
                    </span>
                    <Granted on={g.consents[k]} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <TabHeader title={t("console.athletes.profile.tab.history")}>
        {t("console.athletes.consents.historyHint")}
      </TabHeader>
      {history.length ? (
        <ol className="space-y-2">
          {history.map((h) => (
            <li key={h.key} className="type-small flex flex-wrap gap-x-2">
              <span className="type-data text-muted">{when(h.at)}</span>
              <span>
                {t(
                  h.granted
                    ? "console.athletes.consents.gave"
                    : "console.athletes.consents.withdrew",
                  {
                    name: h.guardian,
                    consent: t(CONSENT_LABEL[h.kind]).toLowerCase(),
                  },
                )}
                {h.byGuardian ? "" : ` (${t("console.athletes.consents.recordedByStaff")})`}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="type-small text-muted">{t("console.athletes.consents.noDecisions")}</p>
      )}
      {notCounted.length ? (
        <ul className="space-y-1">
          {notCounted.map((n) => (
            <li key={n.kind} className="type-small text-muted">
              {t("console.athletes.consents.notCountedAfterAdult", {
                consent: labels.consentKind(n.kind),
                count: n.count,
              })}
            </li>
          ))}
        </ul>
      ) : null}
      {can ? (
        <PaperFormDrawer
          id={PAPER_STACK_ID}
          kinds={PAPER_FORM_KINDS.map((k) => ({
            kind: k,
            disabledReason:
              row && decidedByPerson(row.current[k])
                ? t("console.paperForm.kindDecided")
                : undefined,
          }))}
          subtitle={fullName(detail.athlete)}
          onSave={async (v) => {
            if (!v.kind) return "on_file";
            const out = await record.mutateAsync({
              athleteId,
              kind: v.kind,
              fileId: v.fileId,
              formTemplateId: v.formTemplateId,
              formVersion: v.formVersion,
              attest: true,
              attestationVersion: v.attestationVersion,
            });
            const s = out.current[v.kind];
            return !s.granted && s.pendingPaper ? "pending" : "on_file";
          }}
        />
      ) : null}
    </div>
  );
}
