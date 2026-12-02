import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import type { SettingKey } from "@academorix/api";
import { Description, Label, Switch } from "@heroui/react";
import { useState } from "react";

import { ErrorState, notify } from "@/components/platform";
import { Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { useT, useTn } from "@/components/i18n/i18n";

/*
 * My profile › The academy website (sites revamp, content contract §4): the staff member's own
 * answer to "Show me on the academy website". Off until they turn it on. The academy's editor
 * may choose them for a coaches section, but the site shows them only while this answer is yes
 * (marketing `site-coaches.ts`); turning it off takes them off the site from the next page load.
 *
 * The answer is a per-academy user setting (`marketing.website.showMe`); the Settings Service
 * keeps every change with who and when (value history + audit). Whether the person may change it
 * is the server's `editable`, never recomputed here.
 */

const KEY: SettingKey = "marketing.website.showMe";

export function WebsitePresence() {
  const t = useT();
  const tn = useTn();
  const settings = useEffectiveSettings("user");
  const save = useSaveSetting();
  // The answer being saved, shown at once; cleared when the write settles (server wins after).
  const [pending, setPending] = useState<boolean | null>(null);
  const entry = settings.data?.entries.find((e) => e.key === KEY);
  // Not declared for this person (no entry in a loaded answer): nothing to ask here.
  if (!settings.isError && settings.data && !entry) return null;
  const on = pending ?? entry?.value === true;
  const labelId = "website-presence-label";

  const change = (value: boolean) => {
    setPending(value);
    save.mutate(
      { scope: "user", key: KEY, value, expectedVersion: entry?.rowVersion },
      {
        onError: (e) => notify.apiError(e),
        onSettled: () => setPending(null),
      },
    );
  };

  return (
    <Panel
      description={t("console.myProfile.website.description")}
      title={t("console.myProfile.website.title")}
    >
      {settings.isError ? (
        <ErrorState compact error={settings.error} onRetry={() => void settings.refetch()} />
      ) : !entry ? (
        <RowsSkeleton label={t("console.myProfile.website.loading")} rows={1} />
      ) : (
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col">
            <Label id={labelId}>{tn("console.myProfile.website.showMe")}</Label>
            <Description>
              {!entry.editable
                ? t("console.myProfile.website.locked")
                : on
                  ? t("console.myProfile.website.onHelp")
                  : t("console.myProfile.website.offHelp")}
            </Description>
          </div>
          <Switch
            aria-labelledby={labelId}
            isDisabled={!entry.editable || save.isPending}
            isSelected={on}
            onChange={change}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        </div>
      )}
    </Panel>
  );
}
