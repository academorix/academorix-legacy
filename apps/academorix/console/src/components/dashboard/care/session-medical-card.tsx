import { useMedicalCard } from "@academorix/api/react";
import type { Id, MedicalReadReason } from "@academorix/domain";
import { Eye, Lock, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, Description, Label, Radio, RadioGroup } from "@heroui/react";
import { useEffect, useState } from "react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { formatShortDate, formatTime, formatWeekday } from "../format";
import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  READ_REASON_OPTIONS,
  READ_REASON_WORD,
  needsReadReason,
} from "./medical-read-reason-model";

/*
 * A child's medical card for the coach on duty (ACA-2207, inside ACA-2202's on-duty rule), opened
 * from the session's register. The console never decides who may read: it asks for the card WITH
 * the session, and the server answers either the card (an assigned coach, from 30 minutes before to
 * 30 minutes after the session; allergies and emergency contacts only without the guardian's
 * Medical sharing consent) or a locked answer with the next window. Every open is logged and the
 * guardians see it; the card is never cached (`gcTime: 0`) and is asked again every minute. At the
 * server's closing time the sheet hides the card at once and asks again (a hidden tab may not
 * have refetched yet). ACA-3500 / ACA-3960: when the server asks medical staff why they open
 * someone else's child's card (`medical_read_reason_required`), the sheet asks for one of the
 * listed reasons first and reads again with it; nothing was read or logged before that.
 */

export interface MedicalCardTarget {
  eventId: string;
  athleteId: string;
  name: string;
}

const KNOWN_SEVERITY = {
  mild: { tone: "default", label: "console.care.sessionCard.allergy.mild" },
  moderate: { tone: "warning", label: "console.care.sessionCard.allergy.moderate" },
  severe: { tone: "danger", label: "console.care.sessionCard.allergy.severe" },
  anaphylaxis: { tone: "danger", label: "console.care.sessionCard.allergy.anaphylaxis" },
} as const;
// Looked up by the wire's word, which may be one we don't know.
const SEVERITY: Partial<Record<string, (typeof KNOWN_SEVERITY)[keyof typeof KNOWN_SEVERITY]>> =
  KNOWN_SEVERITY;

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
  const [reasonCode, setReasonCode] = useState<MedicalReadReason>();
  const q = useMedicalCard(target.athleteId as Id<"athlete">, {
    eventId: target.eventId as Id<"event">,
    reason: t("console.care.sessionCard.reason"),
    ...(reasonCode ? { reasonCode } : {}),
  });
  const d = q.data;
  const first = (d?.athleteName ?? target.name).split(" ")[0] ?? target.name;
  // At the server's closing time the card goes at once and the server is asked again; a new
  // window (another closing time) shows its answer again.
  const closesAt = d?.access.allowed ? (d.access.window?.closesAt ?? null) : null;
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const refetch = q.refetch;
  useEffect(() => {
    if (!closesAt) return;
    const close = () => {
      setClosedAt(closesAt);
      void refetch();
    };
    const wait = new Date(closesAt).getTime() - Date.now();
    if (wait <= 0) {
      close();
      return;
    }
    const timer = window.setTimeout(close, Math.min(wait, 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [closesAt, refetch]);
  const closed = closesAt !== null && closedAt === closesAt;
  const card = d?.access.allowed && !closed ? d.card : null;
  // No card row yet (version 0): the guardian never filled it in. Never "No known allergies".
  const notFilled = card?.version === 0;
  // "emergency" = conditions, medication and blood type are held back, not empty: say that, never
  // "none recorded" (a coach could act on an empty list).
  const heldBack = d?.cardScope === "emergency";
  const opens = d?.access.window?.opensAt ?? null;
  // "Today" in the academy's zone, read once when the sheet opens: a card that opens later today
  // says the time only.
  const [today] = useState(() => formatWeekday(new Date()));

  return (
    <ResourceDrawer
      cancelLabel={t("console.care.sessionCard.close")}
      subtitle={d?.access.allowed && !closed ? d.access.reason : undefined}
      title={d?.athleteName ?? target.name}
    >
      {q.isError && needsReadReason(q.error) ? (
        <ReadReasonStep onOpen={setReasonCode} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <RowsSkeleton label={t("console.care.sessionCard.loading")} rows={4} />
      ) : !card ? (
        <Notice icon={Lock} kind="info" role="status" title={t("console.care.sessionCard.locked")}>
          {closed
            ? t("console.care.sessionCard.windowClosed", { first })
            : opens
              ? formatWeekday(new Date(opens)) === today
                ? t("console.care.sessionCard.opensAt", { first, time: formatTime(opens) })
                : t("console.care.sessionCard.opensAtOn", {
                    first,
                    time: formatTime(opens),
                    date: formatShortDate(opens),
                  })
              : d.access.reason}
          {opens && !closed ? (
            <span className="type-small mt-1 block">{d.access.reason}</span>
          ) : null}
        </Notice>
      ) : (
        <div className="space-y-5">
          {d.access.basis !== "guardian" ? (
            <Notice icon={Eye} kind="info" title={t("console.care.sessionCard.logged")}>
              {t("console.care.sessionCard.loggedBody", { first })}
              {d.access.basis === "on_duty" && d.access.window
                ? ` ${t("console.care.sessionCard.closesAt", { time: formatTime(d.access.window.closesAt) })}`
                : ""}
              {d.readReason
                ? ` ${t("console.medicalReason.logged.reason", { reason: t(READ_REASON_WORD[d.readReason]) })}`
                : ""}
            </Notice>
          ) : null}

          {notFilled ? (
            <Notice
              icon={TriangleExclamation}
              kind="warning"
              role="status"
              title={t("console.care.sessionCard.notFilledTitle")}
            >
              {t("console.care.sessionCard.notFilledBody", { first })}
            </Notice>
          ) : (
            <CardBody card={card} heldBack={heldBack} />
          )}
        </div>
      )}
    </ResourceDrawer>
  );
}

/**
 * "Why open this card?": shown only after the server refused a medical staff read for a missing
 * reason. The reader picks one of the server's reasons (never free text); the sheet then reads
 * again with it. Closing the sheet leaves without opening anything.
 */
function ReadReasonStep({ onOpen }: { onOpen: (reason: MedicalReadReason) => void }) {
  const t = useT();
  const [picked, setPicked] = useState<MedicalReadReason | null>(null);
  return (
    <div className="space-y-4" data-testid="medical-reason-step">
      <div className="space-y-1">
        <h3 className="type-body m-0 font-semibold">{t("console.medicalReason.reason.title")}</h3>
        <p className="type-small m-0 text-muted">{t("console.medicalReason.reason.body")}</p>
      </div>
      <RadioGroup
        aria-label={t("console.medicalReason.reason.label")}
        value={picked ?? ""}
        onChange={(v) => setPicked(READ_REASON_OPTIONS.find((r) => r === v) ?? null)}
      >
        {READ_REASON_OPTIONS.map((r) => (
          <Radio key={r} value={r}>
            <Radio.Content className="min-h-11 sm:min-h-8">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>{t(READ_REASON_WORD[r])}</Label>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {picked ? null : <Description>{t("console.medicalReason.reason.pickFirst")}</Description>}
      <Button
        data-testid="medical-reason-open"
        isDisabled={!picked}
        onPress={() => picked && onOpen(picked)}
      >
        {t("console.medicalReason.reason.open")}
      </Button>
    </div>
  );
}

function CardBody({
  card,
  heldBack,
}: {
  card: NonNullable<NonNullable<ReturnType<typeof useMedicalCard>["data"]>["card"]>;
  heldBack: boolean;
}) {
  const t = useT();
  return (
    <>
      <DrawerSection title={t("console.care.sessionCard.allergies")}>
        {card.allergies.length ? (
          <ul className="space-y-2">
            {card.allergies.map((a, i) => {
              // An unknown word (an old or seeded row) still shows, as itself.
              const sev = SEVERITY[a.severity];
              return (
                <li
                  key={`${a.name}-${i}`}
                  className="space-y-1 rounded-surface border border-separator p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{a.name}</span>
                    <Chip color={sev?.tone ?? "default"} size="sm" variant="soft">
                      <Chip.Label>{sev ? t(sev.label) : a.severity}</Chip.Label>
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
              <p className="type-small text-muted">{t("console.care.sessionCard.noneRecorded")}</p>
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
              <p className="type-small text-muted">{t("console.care.sessionCard.noneRecorded")}</p>
            )}
          </DrawerSection>
        </>
      )}

      <DrawerSection title={t("console.care.sessionCard.emergencyContacts")}>
        {card.emergencyContacts.length ? (
          <ul className="divide-y divide-separator rounded-surface border border-separator">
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
        ) : (
          <p className="type-small text-muted">{t("console.care.sessionCard.noContacts")}</p>
        )}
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
    </>
  );
}
