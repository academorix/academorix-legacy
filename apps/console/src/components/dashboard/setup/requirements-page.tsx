import { useReadiness } from "@academorix/api/react";
import type { ReadinessStep } from "@academorix/api";
import { Card } from "@heroui/react";

import { Notice } from "@/components/platform/notice";
import { useI18n } from "@/lib/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { SettingsPage } from "../settings/kit";
import { SetupStepList } from "./setup-checklist";
import { groupRequirements } from "./setup-model";

/*
 * Settings, Requirements (R1-45, ui.md 5f): what the academy still needs. Today the server's one
 * source is the go-live readiness (`GET /tenancy/readiness`), so the rows are its steps, required
 * first. There is no per-academy list of what a payment provider or the law requires yet; the page
 * says so and never invents one.
 */
export function RequirementsPage() {
  const { t } = useI18n();
  const readiness = useReadiness();
  const title = t("console.setup.requirements.title");

  return (
    <SettingsPage description={t("console.setup.requirements.description")} title={title}>
      {readiness.isPending ? (
        <FormSkeleton label={t("console.setup.loading")} rows={5} />
      ) : readiness.isError ? (
        <ErrorNote error={readiness.error} onRetry={() => void readiness.refetch()} />
      ) : (
        <RequirementsBody steps={readiness.data.steps} />
      )}
    </SettingsPage>
  );
}

function RequirementsBody({ steps }: { steps: readonly ReadinessStep[] }) {
  const { t } = useI18n();
  const g = groupRequirements(steps);
  const sections = [
    { key: "required", title: t("console.setup.requirements.required"), rows: g.required },
    { key: "optional", title: t("console.setup.requirements.optional"), rows: g.optional },
    { key: "done", title: t("console.setup.requirements.done"), rows: g.done },
  ].filter((x) => x.rows.length > 0);
  return (
    <>
      {sections.map((x) => (
        <Card key={x.key}>
          <Card.Header>
            <Card.Title>{x.title}</Card.Title>
          </Card.Header>
          <Card.Content>
            <SetupStepList steps={x.rows} />
          </Card.Content>
        </Card>
      ))}
      <Notice kind="info" layout="card" title={t("console.setup.requirements.sourceTitle")}>
        {t("console.setup.requirements.sourceBody")}
      </Notice>
    </>
  );
}
