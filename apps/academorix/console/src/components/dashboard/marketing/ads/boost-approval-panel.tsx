import type { MetaAdsView } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { Persons } from "@gravity-ui/icons";
import { Description, Label, Switch } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { Panel, RowsSkeleton } from "../../ui";

/*
 * Ads → Channels → Approval (ACA-1521 round 2, CTO ruling 29 Nov). How boosts are approved in this
 * academy, from the server's answer (`boostApproval.secondApproverRequired`): off (the default), the
 * member who sends a boost approves it after confirming it's them, and it is recorded; on, another
 * member approves every boost. The switch is the Settings Service key
 * `marketing.boost.requireSecondApprover` (academy scope), saved through the usual settings write;
 * it is offered only when the server says this member may edit it (`editable`: owners and admins;
 * a member who can't read the academy's settings sees the rule only), and the server enforces the
 * rule at every approval whatever this page shows.
 */

export const SECOND_APPROVER_KEY = "marketing.boost.requireSecondApprover";

export function BoostApprovalPanel({
  m,
  onSaved,
}: {
  m: MetaAdsView;
  /** Read the connection again: its `boostApproval` words the New boost drawer. */
  onSaved: () => void;
}) {
  const t = useT();
  const settings = useEffectiveSettings("tenant");
  const save = useSaveSetting();
  const entry = settings.data?.entries.find((e) => e.key === SECOND_APPROVER_KEY) ?? null;
  // The settings service's value once read (it answers a save at once), else the connection's.
  const required = entry ? entry.value !== false : m.boostApproval.secondApproverRequired;

  const onChange = (next: boolean) => {
    if (!entry?.editable || next === required) return;
    save.mutate(
      { scope: "tenant", key: SECOND_APPROVER_KEY, value: next, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => {
          notify.success(t("settings.fw.saved"));
          onSaved();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <Panel title={t("marketing.ads.approval.title")}>
      <div className="space-y-4">
        <div className="flex gap-3">
          <Persons aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span>
            <span className="type-small block font-semibold">
              {required
                ? t("marketing.ads.rules.approveTitle")
                : t("marketing.ads.approval.selfTitle")}
            </span>
            <span className="type-small block text-muted">
              {required
                ? t("marketing.ads.rules.approveBody")
                : t("marketing.ads.approval.selfBody")}
            </span>
          </span>
        </div>
        {settings.isPending ? (
          <RowsSkeleton label={t("marketing.ads.approval.title")} rows={1} />
        ) : entry ? (
          <Switch
            isDisabled={!entry.editable || save.isPending}
            isSelected={required}
            onChange={onChange}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("setting.marketing.boost.requireSecondApprover")}</Label>
              <Description>
                {entry.editable
                  ? t("setting.marketing.boost.requireSecondApprover.description")
                  : t("marketing.ads.approval.readOnly")}
              </Description>
            </Switch.Content>
          </Switch>
        ) : null}
      </div>
    </Panel>
  );
}
