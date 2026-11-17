import type { OperatorRelease } from "@academorix/api";
import { useOperatorReleases, useSetOperatorRelease } from "@academorix/api/react";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { Facts, LoadError, Loading, PageHeader, ReasonDialog, RefreshAction, Section } from "@/ui";

/*
 * Releases (ACA-505): each platform's release policy from config — below `minimumVersion` an app
 * shows a dismissible "update available" notice, below `forceUpdateBelow` it must update first.
 * Every operator can read it; changing it needs roster `releases` and a reason (operator trail).
 * EAS channels and store builds stay in EAS / App Store Connect / Play Console.
 */
export function ReleasesScreen() {
  const { t } = useI18n();
  const q = useOperatorReleases();
  const [target, setTarget] = useState<OperatorRelease | null>(null);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.releases.note")}
        title={t("ops.releases.title")}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        {q.data.releases.map((r) => (
          <Section
            key={r.platform}
            actions={
              q.data.canEdit ? (
                <Button
                  aria-label={t("ops.releases.editOf", {
                    platform: t(`ops.releases.platform.${r.platform}`),
                  })}
                  size="sm"
                  variant="secondary"
                  onPress={() => setTarget(r)}
                >
                  {t("ops.releases.edit")}
                </Button>
              ) : null
            }
            title={t(`ops.releases.platform.${r.platform}`)}
          >
            <Facts
              items={[
                {
                  label: t("ops.releases.minimum"),
                  value: <span dir="ltr">{r.minimumVersion}</span>,
                },
                {
                  label: t("ops.releases.force"),
                  value: <span dir="ltr">{r.forceUpdateBelow}</span>,
                },
                {
                  label: t("ops.releases.url"),
                  value: r.updateUrl ? (
                    <span className="break-all" dir="ltr">
                      {r.updateUrl}
                    </span>
                  ) : (
                    t("ops.releases.defaultStore")
                  ),
                },
              ]}
            />
          </Section>
        ))}
      </div>
      {!q.data.canEdit ? (
        <p className="type-caption text-muted">{t("ops.releases.readOnly")}</p>
      ) : null}
      {target ? <ReleaseDialog release={target} onClose={() => setTarget(null)} /> : null}
    </div>
  );
}

const VERSION = /^\d+(\.\d+){0,2}$/;

function ReleaseDialog({ release, onClose }: { release: OperatorRelease; onClose: () => void }) {
  const { t } = useI18n();
  const set = useSetOperatorRelease();
  const [minimum, setMinimum] = useState(release.minimumVersion);
  const [force, setForce] = useState(release.forceUpdateBelow);
  const [url, setUrl] = useState(release.updateUrl ?? "");
  const valid =
    VERSION.test(minimum.trim()) &&
    VERSION.test(force.trim()) &&
    (url.trim() === "" || url.trim().startsWith("https://"));
  return (
    <ReasonDialog
      body={t("ops.releases.dialogBody")}
      canConfirm={valid}
      confirmLabel={t("ops.flags.save")}
      error={set.error}
      isOpen
      isPending={set.isPending}
      title={t("ops.releases.editOf", { platform: t(`ops.releases.platform.${release.platform}`) })}
      onClose={onClose}
      onConfirm={(reason) =>
        set.mutate(
          {
            platform: release.platform,
            minimumVersion: minimum.trim(),
            forceUpdateBelow: force.trim(),
            updateUrl: url.trim() || null,
            reason,
          },
          { onSuccess: onClose },
        )
      }
    >
      <TextField isRequired name="minimum" value={minimum} onChange={setMinimum}>
        <Label>{t("ops.releases.minimum")}</Label>
        <Input dir="ltr" inputMode="decimal" />
      </TextField>
      <TextField isRequired name="force" value={force} onChange={setForce}>
        <Label>{t("ops.releases.force")}</Label>
        <Input dir="ltr" inputMode="decimal" />
      </TextField>
      <TextField name="url" value={url} onChange={setUrl}>
        <Label>{t("ops.releases.url")}</Label>
        <Input dir="ltr" placeholder="https://" type="url" />
      </TextField>
    </ReasonDialog>
  );
}
