import { ExternalLink } from "@/components/platform/external-link";
import { isApiError } from "@academorix/api";
import {
  useAcademyClosure,
  useAdminAthletes,
  useAthleteDataExport,
  useCancelAcademyClosure,
  useCloseAcademy,
  useConfirmSecondFactor,
  usePublicWebsitePrivacyLead,
} from "@academorix/api/react";
import {
  DATA_REGION_HELP_URL,
  DEFAULT_RETENTION,
  RETENTION_WINDOWS,
  VISITOR_RETENTION_DAYS,
  dataRegion,
  dataRegionHosting,
  type Id,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Link, TextField } from "@heroui/react";
import { useState } from "react";

import { DataRegionHostingLabel, useHostedRegion } from "@/components/platform/data-region";
import { notify } from "@/components/platform/notify";
import { useI18n, useTn } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { EntityCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ErasureProgress } from "./erasure-progress";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Data & privacy (S.11, BL 2.6 / 3.1).
 *   Retention — what the daily retention jobs remove and when (the same constants they run on:
 *               messaging's purge, front desk's visitor redaction).
 *   Data export — a data subject access request: one athlete's record, guardians, consents,
 *               documents (numbers masked) and history as a JSON file
 *               (`POST /people/athletes/:id/data-export`, `settings.tenant.edit`, audited as
 *               `record.exported` and shown in the family's access log).
 */

/**
 * Where the academy's data is stored (ADR 0046): its home region, read-only, with the help
 * article. The region is the server's answer on the tenancy snapshot; nothing here edits it.
 */
export function DataRegionRows() {
  const { t, locale } = useI18n();
  const tn = useTn();
  const { tenant } = useTenant();
  const lead = usePublicWebsitePrivacyLead().data?.contact ?? null;
  const region = tenant?.dataRegion ? dataRegion(tenant.dataRegion) : undefined;
  // ACA-3137: on interim EU hosting the cell's own region reads the running place (Milan, Paris).
  const hosted = useHostedRegion(region);
  if (!region && !lead) return null;
  // ACA-2125: where the data is hosted today (DPA §8), never the region's name.
  const hosting = hosted ? dataRegionHosting(hosted, locale) : null;
  return (
    <SettingsRows>
      {region ? (
        <SettingsRow
          description={
            <>
              {tn("console.settings.privacy.regionRowBody")}
              {hosting ? ` ${hosting.note}` : ""}{" "}
              <ExternalLink href={DATA_REGION_HELP_URL}>{t("dataRegion.helpLink")}</ExternalLink>
            </>
          }
          label={t("dataRegion.storedIn")}
          value={<DataRegionHostingLabel region={region} />}
        />
      ) : null}
      {lead ? (
        // Owner decision 17 (C), ACA-2014: the platform's Privacy Lead where a DPO's contact would
        // be. The server's answer only (`GET /website/public/privacy-lead`); hidden while none is set.
        <SettingsRow
          description={tn("console.settings.privacy.privacyLeadBody", { role: lead.name })}
          label={t("console.settings.privacy.privacyLead")}
          value={
            <Link
              aria-label={t("console.settings.privacy.privacyLeadEmailA11y", {
                role: lead.name,
                email: lead.email,
              })}
              href={`mailto:${lead.email}`}
            >
              {lead.email}
            </Link>
          }
        />
      ) : null}
    </SettingsRows>
  );
}

export function RetentionRows() {
  const { t } = useI18n();
  return (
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

/**
 * Close the academy (apps/academorix/docs/src/internal/policies/tenant-erasure.md, row 7.10): the owner types the academy's
 * name; 30 read-only days follow, cancellable here, then the data is erased. Who may do it is the
 * server's answer (`GET /tenancy/close` refuses everyone but the owner).
 */
export function CloseAcademyBody() {
  const { t } = useI18n();
  // The registry default of `retention.academy.erasureGraceDays`: the same number the notice states.
  const period = t("retention.period.days", {
    count: RETENTION_WINDOWS["retention.academy.erasureGraceDays"].default,
  });
  const academy = useTenant().tenant?.name ?? "";
  const closure = useAcademyClosure();
  const close = useCloseAcademy();
  const cancel = useCancelAcademyClosure();
  const stepUp = useConfirmSecondFactor();
  const [confirm, setConfirm] = useState(false);
  const [code, setCode] = useState("");

  if (closure.isPending)
    return <RowsSkeleton label={t("console.settings.privacy.close.loading")} rows={1} />;
  if (closure.isError)
    return isApiError(closure.error, "permission_denied") ? (
      <p className="type-small text-muted">{t("console.settings.privacy.close.ownerOnly")}</p>
    ) : (
      <ErrorNote error={closure.error} onRetry={() => void closure.refetch()} />
    );
  const c = closure.data;

  if (c.status === "erased")
    return (
      <div className="space-y-3">
        <p className="type-small text-muted">{t("console.settings.privacy.close.erased")}</p>
        <ErasureProgress closure={c} />
      </div>
    );

  if (c.status === "erasing")
    return (
      <div className="space-y-3">
        <p className="type-small text-muted">{t("console.settings.privacy.close.erasing")}</p>
        <ErasureProgress closure={c} />
      </div>
    );

  if (c.status === "closing")
    return (
      <div className="space-y-3">
        <p className="type-small text-muted" role="status">
          {t("console.settings.privacy.close.closing", {
            date: c.eraseAfter ? formatDate(c.eraseAfter) : "",
          })}
        </p>
        <ErasureProgress closure={c} />
        <Button
          isPending={cancel.isPending}
          variant="secondary"
          onPress={() =>
            void cancel.mutateAsync({}).then(
              () => notify.success(t("console.settings.privacy.close.cancelled")),
              (e: unknown) => notify.apiError(e),
            )
          }
        >
          {t("console.settings.privacy.close.cancel")}
        </Button>
      </div>
    );

  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {t("console.settings.privacy.close.body", { period })}
      </p>
      <Button
        variant="danger"
        onPress={() => {
          setCode("");
          setConfirm(true);
        }}
      >
        {t("console.settings.privacy.close.action")}
      </Button>
      <ReasonDialog
        body={t("console.settings.privacy.close.confirmBody", { period })}
        confirmLabel={t("console.settings.privacy.close.action")}
        extra={
          // A fresh second factor (lib/step-up.ts); the server decides whether it is needed.
          <TextField className="w-full" name="code" value={code} onChange={setCode}>
            <Label>{t("console.settings.privacy.close.code")}</Label>
            <Input autoComplete="one-time-code" dir="ltr" maxLength={64} />
            <Description>{t("console.settings.privacy.close.codeHint")}</Description>
          </TextField>
        }
        isOpen={confirm}
        reasonHint={t("console.settings.privacy.close.typeHint")}
        reasonLabel={t("console.settings.privacy.close.typeName", { name: academy })}
        requiredMessage={t("console.settings.privacy.close.typeRequired")}
        title={t("console.settings.privacy.close.confirmTitle")}
        onConfirm={async (name) => {
          if (code.trim()) await stepUp.mutateAsync({ code: code.trim() });
          await close.mutateAsync({ academyName: name });
          notify.success(t("console.settings.privacy.close.started", { period }));
        }}
        onOpenChange={setConfirm}
      />
    </div>
  );
}
