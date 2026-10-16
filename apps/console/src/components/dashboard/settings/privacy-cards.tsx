import { useAdminAthletes, useAthleteDataExport } from "@academorix/api/react";
import { DEFAULT_RETENTION, VISITOR_RETENTION_DAYS, type Id } from "@academorix/domain";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { EntityCombobox } from "../pickers";
import { FrameworkFields } from "./framework/framework-page";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Data & privacy (S.11, BL 2.6 / 3.1).
 *   Retention — what the daily retention jobs remove and when (the same constants they run on:
 *               messaging's purge, front desk's visitor redaction), then the academy's own
 *               retention periods for when it is closed (settings `privacy.retention.*`,
 *               docs/policies/tenant-erasure.md): platform defaults are floors — the server
 *               refuses a shorter value; an academy may only lengthen them.
 *   Data export — a data subject access request: one athlete's record, guardians, consents,
 *               documents (numbers masked) and history as a JSON file
 *               (`POST /people/athletes/:id/data-export`, `settings.tenant.edit`, audited as
 *               `record.exported` and shown in the family's access log).
 */

export function RetentionRows() {
  const { t } = useI18n();
  return (
    <>
      <SettingsRows>
      <SettingsRow
        description={t("console.settings.privacy.messagesBody")}
        label={t("console.settings.privacy.messages")}
        value={t("console.settings.privacy.messagesValue", {
          minor: DEFAULT_RETENTION.minorThreadYears,
          adult: DEFAULT_RETENTION.adultThreadYears,
        })}
      />
      <SettingsRow
        description={t("console.settings.privacy.visitorsBody")}
        label={t("console.settings.privacy.visitors")}
        value={t("console.settings.privacy.days", { count: VISITOR_RETENTION_DAYS })}
      />
      </SettingsRows>
      <div className="border-t border-separator px-4 pt-3 sm:px-5">
        <p className="text-sm font-semibold">{t("console.settings.privacy.afterClosure")}</p>
        <p className="type-small text-muted">{t("console.settings.privacy.afterClosureBody")}</p>
      </div>
      <FrameworkFields group="retention" page="privacy" scope="tenant" />
    </>
  );
}

/** Save a JSON document as a file in the browser (no server URL; nothing is uploaded). */
function download(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function DataExportBody() {
  const { t } = useI18n();
  const athletes = useAdminAthletes();
  const exportData = useAthleteDataExport();
  const [athleteId, setAthleteId] = useState<string | null>(null);

  const run = async () => {
    if (!athleteId) return;
    try {
      const doc = await exportData.mutateAsync({ athleteId: athleteId as Id<"athlete"> });
      const slug = `${doc.athlete.firstName}-${doc.athlete.lastName}`
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-");
      download(`academorix-data-export-${slug}-${doc.generatedAt.slice(0, 10)}.json`, doc);
      // The export holds medical notes: don't keep it in the mutation cache once saved.
      exportData.reset();
      notify.success(t("console.settings.privacy.exported"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="space-y-4">
      <p className="type-small text-muted">{t("console.settings.privacy.exportBody")}</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <EntityCombobox
          isLoading={athletes.isPending}
          label={t("console.settings.privacy.athlete")}
          options={(athletes.data ?? []).map((a) => ({
            id: a.athlete.id,
            label: `${a.athlete.firstName} ${a.athlete.lastName}`.trim(),
            description: a.teams.map((team) => team.name).join(", "),
          }))}
          placeholder={t("console.settings.privacy.searchAthletes")}
          value={athleteId}
          onChange={setAthleteId}
        />
        <Button
          isDisabled={!athleteId}
          isPending={exportData.isPending}
          variant="secondary"
          onPress={() => void run()}
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("console.settings.privacy.download")}
        </Button>
      </div>
      <p className="type-small text-muted">{t("console.settings.privacy.exportScope")}</p>
    </div>
  );
}
