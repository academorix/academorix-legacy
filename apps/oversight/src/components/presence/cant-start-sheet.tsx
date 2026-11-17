import type { PresenceCase, VisitChecklist } from "@academorix/oversight-api";
import { ArrowRight } from "@gravity-ui/icons";
import { useState, type ReactNode } from "react";

import { ApprovalForm, CodeForm } from "@/components/presence/way-start-forms";
import {
  AttemptForm,
  ClosedForm,
  ProposePlaceForm,
  RefusedForm,
} from "@/components/presence/way-report-forms";
import {
  CannotMakeForm,
  ConflictForm,
  HelpForm,
  RescheduleForm,
} from "@/components/presence/way-leave-forms";
import { OverlaySheet } from "@/components/overlay";
import { ActionLink, Pressable } from "@/components/pressable";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useVisitPackView } from "@/lib/inspector-outbox";
import { WAY_ORDER, WAYS, wayAvailability, type WayForm } from "@/lib/presence";
import { clockOf } from "@/lib/visit-overlay";
import { settingsHref } from "@/lib/settings-window";

/*
 * "I can't start here" (PRESENCE-AND-PROOF.md section 4, the table of what happens): the lock is a check, never a
 * wall without a door. This sheet lists the sixteen ways through, each with what it is and what the app does about
 * it, and opens the right form for the ones the inspector fills in (`lib/presence.ts` `WAYS`: one entry per case, so
 * a way cannot be left out). The others are explained in a sentence and say where they are done. Every way through
 * is counted in the reports and reviewed by a second person; the sheet says so once, at the top.
 */

type Body = (props: {
  checklist: VisitChecklist;
  onDone: () => void;
  onBack: () => void;
}) => ReactNode;

const FORMS: Partial<Record<WayForm, Body>> = {
  code: (p) => <CodeForm {...p} />,
  propose_place: (p) => <ProposePlaceForm {...p} />,
  attempt: (p) => <AttemptForm {...p} />,
  closed: (p) => <ClosedForm {...p} />,
  refused: (p) => <RefusedForm {...p} />,
  help: (p) => <HelpForm {...p} />,
  cannot_make: (p) => <CannotMakeForm {...p} />,
  conflict: (p) => <ConflictForm {...p} />,
  approval: (p) => <ApprovalForm {...p} />,
  reschedule: (p) => <RescheduleForm {...p} />,
};

function InfoLine({ way, checklist }: { way: PresenceCase; checklist: VisitChecklist }) {
  const { t } = useI18n();
  const { time } = useFmt();
  const pack = useVisitPackView(checklist.inspection.id);
  if (way === "no_signal_or_phone")
    return (
      <ActionLink href={settingsHref("devices")}>{t("oversight.presence.way.devices")}</ActionLink>
    );
  if (way === "no_fixed_place" && pack.data)
    return (
      <span className="block text-xs text-muted">
        {t(`oversight.presence.way.no_fixed_place.${pack.data.place.kind}`)}
      </span>
    );
  if (way === "reassigned" && checklist.reassignedAt)
    return (
      <span className="block text-xs text-muted">
        {t("oversight.presence.way.reassigned.at", {
          time: clockOf(checklist.reassignedAt) || time(checklist.reassignedAt),
        })}
      </span>
    );
  return null;
}

export function CantStartSheet({
  checklist,
  onClose,
}: {
  checklist: VisitChecklist;
  onClose: () => void;
}) {
  const { t, text } = useI18n();
  const [way, setWay] = useState<PresenceCase | null>(null);
  const visit = { state: checklist.state, reassigned: checklist.reassignedAt !== undefined };
  const form = way ? FORMS[WAYS[way].form] : undefined;
  return (
    <OverlaySheet
      kicker={text(checklist.inspection.academy.name)}
      title={way ? t(`oversight.presence.way.${way}.title`) : t("oversight.presence.cant.title")}
      width="standard"
      onClose={onClose}
    >
      {way && form ? (
        form({ checklist, onDone: onClose, onBack: () => setWay(null) })
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">{t("oversight.presence.cant.intro")}</p>
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {WAY_ORDER.map((id) => {
              const spec = WAYS[id];
              const open = wayAvailability(id, visit);
              const body = (
                <span className="block min-w-0 space-y-0.5 text-start">
                  <span className="block text-sm font-semibold">
                    {t(`oversight.presence.way.${id}.title`)}
                  </span>
                  <span className="block text-sm text-muted">
                    {t(`oversight.presence.way.${id}.what`)}
                  </span>
                  {!open.available ? (
                    <span className="block text-xs text-muted">
                      {t(`oversight.presence.way.unavailable.${open.why}`)}
                    </span>
                  ) : null}
                </span>
              );
              return (
                <li key={id} className="p-3" data-way={id}>
                  {spec.form !== "none" && open.available ? (
                    <Pressable className="w-full" look="row" onPress={() => setWay(id)}>
                      <span className="flex items-center justify-between gap-3">
                        {body}
                        <ArrowRight
                          aria-hidden
                          className="size-4 shrink-0 text-muted rtl:-scale-x-100"
                        />
                      </span>
                    </Pressable>
                  ) : (
                    <div className="space-y-1">
                      {body}
                      {spec.form === "none" ? <InfoLine checklist={checklist} way={id} /> : null}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted">{t("oversight.presence.cant.counted")}</p>
        </div>
      )}
    </OverlaySheet>
  );
}
