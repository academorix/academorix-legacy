import type { RequirementEntity } from "@academorix/oversight-api";
import { useRemindRequirement } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import {
  CredentialChip,
  RequirementChip,
  StandardValueText,
} from "@/components/academy-kit/academy-kit";
import { GateChip, Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { AsOfLine, DataBar, Fact, Facts, PersonAvatar } from "@/components/kit/kit";
import { useFail } from "@/components/settings/parts";
import { useFmt } from "@/functions/format.function";
import { DeliveryList } from "@/components/scheduled-runs/scheduled-runs";
import { useI18n } from "@/components/i18n/i18n";
import { isBuilt } from "@/functions/nav.function";
import { notify } from "@/components/notify/notify";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * A requirement's drawer (design canvas, board CcEntityDrawersP1, "A compliance item, opened from
 * an academy's requirements"): one standard of the pack as it stands for one academy. Its status,
 * when it was asked and is due, the standard, who checks it, what it costs the pillar now, the
 * evidence as a figure of adults, teams or branches (never children) with the adults a credential
 * waits on, and what happens if it is still open when its date comes. The actions are the
 * server's `can` flags: open the standard, remind the academy.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-separator pt-4 first:border-t-0 first:pt-0">
      <h3 className="type-section-title text-base">{title}</h3>
      {children}
    </section>
  );
}

export function RequirementDrawerBody({ e }: { e: RequirementEntity }) {
  const { t, td, text } = useI18n();
  const { n, date, longDate } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  const pillar = t(`oversight.pillar.${e.pillar}`);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <RequirementChip status={e.status} />
        {e.gate ? <GateChip /> : null}
        {e.asked ? (
          <span className="text-xs text-muted">
            {e.due
              ? t("oversight.drawer.requirement.askedDue", {
                  asked: date(e.asked),
                  due: longDate(e.due),
                })
              : t("oversight.drawer.requirement.sent", { date: date(e.asked) })}
          </span>
        ) : null}
        <span className="ms-auto">
          <AsOfLine at={e.workedOutAt} />
        </span>
      </div>

      <Facts>
        <Fact label={t("oversight.drawer.requirement.standard")}>
          {t("oversight.drawer.requirement.standardLine", {
            title: words.standard(e.standardKey),
            pillar,
            version: e.packVersion,
          })}
        </Fact>
        <Fact label={t("oversight.drawer.academy.label")}>
          <EntityLink entity={{ kind: "academy", id: e.academy.id }}>
            {text(e.academy.name)}
          </EntityLink>
          {e.branch ? ` · ${text(e.branch.name)}` : ""}
        </Fact>
        <Fact label={t("oversight.drawer.requirement.checkedBy")}>
          {[
            t(`oversight.source.${e.source}`),
            ...e.verifiers.map((v) => t(`oversight.standards.verifier.${v}`)),
          ].join(" · ")}
          <span className="block text-xs text-muted">
            {t(`oversight.standards.renewal.${e.renewal}`)}
          </span>
        </Fact>
        <Fact label={t("oversight.drawer.requirement.effect")}>
          {e.effect === null
            ? t("oversight.drawer.requirement.effectNotScored")
            : e.effect.pointsOff > 0
              ? t("oversight.drawer.requirement.effectOff", {
                  points: e.effect.pointsOff,
                  pillar,
                })
              : t("oversight.drawer.requirement.effectNone")}
        </Fact>
      </Facts>

      <Section title={t("oversight.drawer.requirement.evidence")}>
        {e.evidence ? (
          <div className="flex flex-wrap items-center gap-3">
            {e.evidence.kind === "of" ? (
              <span className="min-w-24 flex-1">
                <DataBar
                  label={t(`oversight.scorecard.of.${e.evidence.unit}`, {
                    met: n(e.evidence.met),
                    total: n(e.evidence.of),
                  })}
                  share={e.evidence.of ? (e.evidence.met / e.evidence.of) * 100 : 0}
                />
              </span>
            ) : null}
            <span className="text-sm whitespace-nowrap">
              <StandardValueText value={e.evidence} />
            </span>
          </div>
        ) : (
          <p className="text-sm text-muted">{t("oversight.drawer.requirement.noFigure")}</p>
        )}
        {e.detail ? (
          <p className="text-xs text-muted">{sentence("oversight.requirementDetail.", e.detail)}</p>
        ) : null}
        {e.people.length ? (
          <ul className="divide-y divide-separator rounded-control bg-surface-secondary">
            {e.people.map((p) => (
              <li key={p.staffId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <PersonAvatar person={p} size="md" />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium">{text(p.name)}</span>
                  <span className="block text-xs text-muted">
                    {td(`oversight.staffRole.${p.roleKey}`, p.roleKey)}
                    {p.maskedReference ? (
                      <>
                        {" · "}
                        {t("oversight.drawer.requirement.reference")} <Ltr>{p.maskedReference}</Ltr>
                      </>
                    ) : null}
                  </span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <CredentialChip status={p.status} />
                  {p.date ? <span className="text-xs text-muted">{date(p.date)}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section title={t("oversight.drawer.requirement.corrective")}>
        <p className="text-sm text-muted">
          {e.corrective
            ? t("oversight.drawer.requirement.correctiveNone", {
                date: date(e.corrective.becomesOn),
              })
            : t("oversight.drawer.requirement.correctiveNotNeeded")}
        </p>
        {e.reminded ? (
          <p className="text-xs text-muted">
            {t("oversight.drawer.requirement.reminded", {
              date: date(e.reminded.on),
              name: text(e.reminded.by.name),
            })}
          </p>
        ) : null}
        {e.reminded?.deliveries?.length ? (
          <DeliveryList canExport deliveries={e.reminded.deliveries} />
        ) : null}
        {e.related
          .filter((r) => r.kind === "case")
          .map((r) => (
            <p key={r.id} className="text-sm">
              <EntityLink entity={r}>
                {t("oversight.drawer.requirement.case")} <Ltr>{r.id}</Ltr>
              </EntityLink>
            </p>
          ))}
      </Section>
    </>
  );
}

export function RequirementDrawerFooter({ e }: { e: RequirementEntity }) {
  const { t, text } = useI18n();
  const navigate = useNavigate();
  const remind = useRemindRequirement();
  const fail = useFail("oversight.drawer.requirement.error.");
  const page = `/standards/${encodeURIComponent(e.standardId)}`;
  return (
    <>
      {e.can.openStandard && isBuilt(page) ? (
        <Button size="sm" variant="secondary" onPress={() => void navigate(page)}>
          {t("oversight.drawer.requirement.openStandard")}
        </Button>
      ) : null}
      {e.can.remind ? (
        <Button
          isPending={remind.isPending}
          size="sm"
          variant="primary"
          onPress={() =>
            remind.mutate(
              { requirementId: e.id },
              {
                onSuccess: () =>
                  notify.success(
                    t("oversight.drawer.requirement.remindedToast", {
                      academy: text(e.academy.name),
                    }),
                  ),
                onError: fail,
              },
            )
          }
        >
          {t("oversight.drawer.requirement.remind")}
        </Button>
      ) : null}
    </>
  );
}
