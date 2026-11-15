import { useAlertRules } from "@academorix/oversight-api/react";
import { Clock, Lock } from "@gravity-ui/icons";

import { useCaseWords } from "@/components/case-kit";
import { LevelChip, QueryState, ToneChip } from "@/components/kit";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useTextRef } from "@/lib/text-ref";

/*
 * Alert rules (board CcAlerts, the button beside the title): what raises each kind of alert, how
 * often it is checked, at which level, which standard of the pack it follows and how many are open
 * now. Read only: the pack and the platform set the rules, and the sheet says so. Counts only; no
 * alert names a child, and the safeguarding rule says who sees the academy.
 */
export function AlertRulesSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const sentence = useTextRef();
  const caseWords = useCaseWords();
  const rules = useAlertRules();
  return (
    <OverlaySheet
      footer={<OverlayCancel>{t("oversight.drawer.close")}</OverlayCancel>}
      title={t("oversight.alerts.rules.title")}
      width="wide"
      onClose={onClose}
    >
      <p className="text-sm text-muted">{t("oversight.alerts.rules.intro")}</p>
      <QueryState query={rules} rows={6}>
        {(view) => (
          <ul className="divide-y divide-separator">
            {view.rules.map((r) => (
              <li key={r.signal} className="space-y-1.5 py-3 first:pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">
                    {t(`oversight.alerts.rules.signal.${r.signal}`)}
                  </h3>
                  {r.levels.map((level) => (
                    <LevelChip key={level} level={level} />
                  ))}
                  <span className="ms-auto text-sm text-muted">
                    {t("oversight.alerts.rules.open", { count: r.open, n: n(r.open) })}
                  </span>
                </div>
                <p className="text-sm">{sentence("oversight.alertRule.", r.rule)}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
                  <ToneChip
                    icon={Clock}
                    label={
                      r.cadence === "nightly"
                        ? t("oversight.alerts.rules.nightly", { time: view.nightlyAt })
                        : t("oversight.alerts.rules.live")
                    }
                    tone="default"
                  />
                  {r.standardKey ? (
                    <span>
                      {t("oversight.alerts.drawer.standard", {
                        standard: caseWords.standard(r.standardKey),
                        pillar: t(`oversight.pillar.${r.standardKey.split(".")[0] as "licensing"}`),
                        version: r.packVersion ?? "",
                      })}
                    </span>
                  ) : null}
                  {r.restrictedTo ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Lock aria-hidden className="size-3.5" />
                      {t("oversight.alerts.rules.restricted")}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      <p className="text-xs text-muted">{t("oversight.alerts.rules.foot")}</p>
    </OverlaySheet>
  );
}
