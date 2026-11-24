import { useMedicalCard } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Eye, Lock } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { dayKey, formatShortDate, formatTime } from "../format";
import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * A child's medical card for the coach on duty (ACA-2207, inside ACA-2202's on-duty rule), opened
 * from the session's register. The console never decides who may read: it asks for the card WITH
 * the session, and the server answers either the card (an assigned coach, from 30 minutes before to
 * 30 minutes after the session; allergies and emergency contacts only without the guardian's
 * Medical sharing consent) or a locked answer with the next window. Every open is logged and the
 * guardians see it; the card is never cached (`gcTime: 0`) and is asked again every minute, so the
 * sheet locks itself when the window closes.
 */

export interface MedicalCardTarget {
  eventId: string;
  athleteId: string;
  name: string;
}

const SEVERITY = {
  mild: { tone: "default", label: "console.care.sessionCard.allergy.mild" },
  moderate: { tone: "warning", label: "console.care.sessionCard.allergy.moderate" },
  severe: { tone: "danger", label: "console.care.sessionCard.allergy.severe" },
  anaphylaxis: { tone: "danger", label: "console.care.sessionCard.allergy.anaphylaxis" },
} as const;

export function SessionMedicalCardSheet({
  target,
  onClose,
}: {
  target: MedicalCardTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.care.sessionCard.title")}
      isOpen={target !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? <SessionMedicalCard target={target} /> : null}
    </OverlaySheet>
  );
}

function SessionMedicalCard({ target }: { target: MedicalCardTarget }) {
  const t = useT();
  const q = useMedicalCard(target.athleteId as Id<"athlete">, {
    eventId: target.eventId as Id<"event">,
    reason: t("console.care.sessionCard.reason"),
  });
  const d = q.data;
  const first = (d?.athleteName ?? target.name).split(" ")[0] ?? target.name;
  const card = d?.access.allowed ? d.card : null;
  // "emergency" = conditions, medication and blood type are held back, not empty: say that, never
  // "none recorded" (a coach could act on an empty list).
  const heldBack = d?.cardScope === "emergency";
  const opens = d?.access.window?.opensAt ?? null;
  // "Today" is read once when the sheet opens: a card that opens later today says the time only.
  const [today] = useState(() => dayKey(new Date()));

  return (
    <ResourceDrawer
      cancelLabel={t("console.care.sessionCard.close")}
      subtitle={d?.access.allowed ? d.access.reason : undefined}
      title={d?.athleteName ?? target.name}
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <RowsSkeleton label={t("console.care.sessionCard.loading")} rows={4} />
      ) : !card ? (
        <Notice icon={Lock} kind="info" role="status" title={t("console.care.sessionCard.locked")}>
          {opens
            ? dayKey(new Date(opens)) === today
              ? t("console.care.sessionCard.opensAt", { first, time: formatTime(opens) })
              : t("console.care.sessionCard.opensAtOn", {
                  first,
                  time: formatTime(opens),
                  date: formatShortDate(opens),
                })
            : d.access.reason}
          {opens ? <span className="type-small mt-1 block">{d.access.reason}</span> : null}
        </Notice>
      ) : (
        <div className="space-y-5">
          {d.access.basis !== "guardian" ? (
            <Notice icon={Eye} kind="info" title={t("console.care.sessionCard.logged")}>
              {t("console.care.sessionCard.loggedBody", { first })}
              {d.access.basis === "on_duty" && d.access.window
                ? ` ${t("console.care.sessionCard.closesAt", { time: formatTime(d.access.window.closesAt) })}`
                : ""}
            </Notice>
          ) : null}

          <DrawerSection title={t("console.care.sessionCard.allergies")}>
            {card.allergies.length ? (
              <ul className="space-y-2">
                {card.allergies.map((a, i) => {
                  const sev = SEVERITY[a.severity];
                  return (
                    <li
                      key={`${a.name}-${i}`}
                      className="space-y-1 rounded-lg border border-separator p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{a.name}</span>
                        <Chip color={sev.tone} size="sm" variant="soft">
                          <Chip.Label>{t(sev.label)}</Chip.Label>
                        </Chip>
                      </div>
                      {a.action ? (
                        <p className="type-small">
                          <span className="font-semibold">
                            {t("console.care.sessionCard.whatToDo")}
                          </span>{" "}
                          {a.action}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="type-small text-muted">{t("console.care.sessionCard.noAllergies")}</p>
            )}
          </DrawerSection>

          {heldBack ? (
            <Notice kind="info" title={t("console.care.sessionCard.heldBackTitle")}>
              {t("console.care.sessionCard.heldBackBody")}
            </Notice>
          ) : (
            <>
              <DrawerSection title={t("console.care.sessionCard.conditions")}>
                {card.conditions.length ? (
                  <ul className="space-y-2">
                    {card.conditions.map((c, i) => (
                      <li key={`${c.name}-${i}`}>
                        <span className="block font-semibold">{c.name}</span>
                        {c.notes ? (
                          <span className="type-small block text-muted">{c.notes}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="type-small text-muted">
                    {t("console.care.sessionCard.noneRecorded")}
                  </p>
                )}
              </DrawerSection>
              <DrawerSection title={t("console.care.sessionCard.medication")}>
                {card.medications.length ? (
                  <ul className="list-inside list-disc space-y-1">
                    {card.medications.map((m, i) => (
                      <li key={`${m}-${i}`}>{m}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="type-small text-muted">
                    {t("console.care.sessionCard.noneRecorded")}
                  </p>
                )}
              </DrawerSection>
            </>
          )}

          <DrawerSection title={t("console.care.sessionCard.emergencyContacts")}>
            <ul className="divide-y divide-separator rounded-lg border border-separator">
              {card.emergencyContacts.map((c, i) => (
                <li key={`${c.phone}-${i}`} className="flex items-center justify-between gap-3 p-3">
                  <span className="min-w-0">
                    <span className="block font-semibold">{c.name}</span>
                    <span className="type-small block text-muted">{c.relationship}</span>
                  </span>
                  <a
                    aria-label={t("console.care.sessionCard.call", {
                      name: c.name,
                      relationship: c.relationship,
                      phone: c.phone,
                    })}
                    className="type-data shrink-0 text-link underline-offset-4 hover:underline"
                    dir="ltr"
                    href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}
                  >
                    {c.phone}
                  </a>
                </li>
              ))}
            </ul>
          </DrawerSection>

          {!heldBack ? (
            <p className="type-small flex items-center justify-between gap-3">
              <span className="text-muted">{t("console.care.sessionCard.bloodType")}</span>
              <span className="font-semibold">
                {card.bloodType ?? t("console.care.sessionCard.notRecorded")}
              </span>
            </p>
          ) : null}
          <p className="type-small text-muted">
            {t("console.care.sessionCard.lastUpdated", { date: formatShortDate(card.updatedAt) })}
          </p>
        </div>
      )}
    </ResourceDrawer>
  );
}
