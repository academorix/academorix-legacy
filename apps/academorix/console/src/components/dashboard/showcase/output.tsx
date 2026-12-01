import type { ShowcaseJob, ShowcaseOutput } from "@academorix/api";
import {
  useCancelShowcaseRender,
  useDownloadShowcaseOutput,
  usePublishShowcaseRender,
  useRetryShowcaseRender,
  useShowcaseOutputs,
  useShowcasePiece,
} from "@academorix/api/react";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import { useTrack } from "@academorix/analytics/react";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { EmptyState } from "@/components/platform";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { SubPageHeader } from "@/components/platform/sub-page-header";
import { useI18n } from "@/components/i18n/i18n";

import { EnumCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { CheckCard, JobStateChip, SHOWCASE_PATH, useShowcaseWords } from "./shared";

/*
 * /marketing/showcase/:pieceId/output — the piece's renders and files (board ProductionOutput,
 * spec 059). Each file is shown only through a 5-minute link the server signs after checking
 * again that every picture is still listed and everyone shown still consents; a taken-down file
 * shows why and nothing else. Publishing (owners and admins, `canPublish` from the server) goes to
 * the academy community, to an audience no wider than any picture's own; the server checks
 * everything again at that moment. Never a social channel. Only a file with nobody in it may be
 * downloaded, and every download is recorded.
 */

function Files({ outputs, canDownload }: { outputs: ShowcaseOutput[]; canDownload: boolean }) {
  const { t } = useI18n();
  const w = useShowcaseWords();
  const download = useDownloadShowcaseOutput();
  if (outputs.length === 0) return null;
  return (
    <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3">
      {outputs.map((o) => (
        <li
          key={o.id}
          className="overflow-hidden rounded-surface border border-separator bg-surface"
        >
          {o.url ? (
            <img
              alt={t("console.showcase.output.fileAlt", {
                format: w.format(o.format),
                n: o.slide + 1,
              })}
              className="aspect-square w-full bg-surface-secondary object-cover"
              loading="lazy"
              src={o.url}
            />
          ) : (
            <div className="type-caption flex aspect-square items-center justify-center bg-surface-secondary p-3 text-center text-muted">
              {o.state === "taken_down"
                ? w.takedown(o.takedownReason)
                : t("console.showcase.output.hidden")}
            </div>
          )}
          <div className="space-y-2 p-2">
            <p className="type-caption text-muted">
              {o.state === "published"
                ? t("console.showcase.status.published")
                : o.state === "taken_down"
                  ? t("console.showcase.status.takenDown")
                  : t("console.showcase.status.ready")}
            </p>
            {canDownload && o.downloadable ? (
              <Button
                isDisabled={download.isPending}
                size="sm"
                variant="secondary"
                onPress={() =>
                  download.mutate(
                    { id: o.id },
                    {
                      onSuccess: (r) => {
                        const a = document.createElement("a");
                        a.href = r.url;
                        a.download = r.name;
                        a.rel = "noopener";
                        a.click();
                      },
                      onError: (e) => notify.apiError(e),
                    },
                  )
                }
              >
                {t("console.showcase.output.download")}
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Render({
  job,
  outputs,
  canPublish,
  altReady,
  audiences,
  onPublish,
  publishing,
}: {
  job: ShowcaseJob;
  outputs: ShowcaseOutput[];
  canPublish: boolean;
  altReady: boolean;
  audiences: { id: string; label: string }[];
  onPublish: (jobId: string, scopePath: string) => void;
  publishing: boolean;
}) {
  const { t, format } = useI18n();
  const w = useShowcaseWords();
  const cancel = useCancelShowcaseRender();
  const retry = useRetryShowcaseRender();
  const [audience, setAudience] = useState<string | null>(audiences[0]?.id ?? null);
  const live = job.state === "queued" || job.state === "rendering";
  const published = outputs.some((o) => o.state === "published");
  const taken = outputs.some((o) => o.state === "taken_down");
  return (
    <section
      aria-label={`${w.format(job.format)} · ${w.language(job.language)}`}
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="type-heading min-w-0 flex-1">
          {w.format(job.format)} · <span lang={job.language}>{w.language(job.language)}</span>
        </h2>
        <JobStateChip job={job} />
        <span className="type-caption text-muted">
          {format.date(job.createdAt, {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      </div>
      {job.state === "failed" ? (
        <Notice kind="warning" title={t("console.showcase.job.failedNotCounted")}>
          {w.failure(job.failure)}
        </Notice>
      ) : null}
      <Files canDownload={canPublish} outputs={outputs} />
      <div className="flex flex-wrap items-end gap-2">
        {live ? (
          <Button
            isDisabled={cancel.isPending}
            size="sm"
            variant="danger-soft"
            onPress={() => cancel.mutate({ id: job.id }, { onError: (e) => notify.apiError(e) })}
          >
            {t("console.showcase.job.cancel")}
          </Button>
        ) : null}
        {job.state === "failed" ? (
          <Button
            isDisabled={retry.isPending}
            size="sm"
            variant="secondary"
            onPress={() => retry.mutate({ id: job.id }, { onError: (e) => notify.apiError(e) })}
          >
            {t("console.showcase.job.retry")}
          </Button>
        ) : null}
        {job.state === "done" && canPublish && !published && !taken ? (
          <>
            <div className="min-w-56">
              <EnumCombobox
                label={t("console.showcase.publish.audience")}
                options={audiences}
                value={audience}
                onChange={setAudience}
              />
            </div>
            <Button
              isDisabled={publishing || !audience || !altReady}
              size="sm"
              variant="primary"
              onPress={() => (audience ? onPublish(job.id, audience) : undefined)}
            >
              {t("console.showcase.publish.action")}
            </Button>
          </>
        ) : null}
      </div>
      {job.state === "done" && canPublish && !published && !taken && !altReady ? (
        <p className="type-caption text-muted">{t("console.showcase.publish.altNeeded")}</p>
      ) : null}
    </section>
  );
}

/** Output ids whose take-down this session already counted (one event per output). */
const SEEN_TAKEDOWNS = new Set<string>();
type TakedownReason =
  | "source_taken_down"
  | "consent_withdrawn"
  | "athlete_archived"
  | "post_removed";
const TAKEDOWN_REASONS: readonly TakedownReason[] = [
  "source_taken_down",
  "consent_withdrawn",
  "athlete_archived",
  "post_removed",
];
const reasonOf = (r: string | null): TakedownReason =>
  TAKEDOWN_REASONS.find((x) => x === r) ?? "source_taken_down";

export function ShowcaseOutputView() {
  const { t } = useI18n();
  const track = useTrack();
  const navigate = useNavigate();
  const { pieceId } = useParams();
  const piece = useShowcasePiece(pieceId);
  const q = useShowcaseOutputs(pieceId);
  const publish = usePublishShowcaseRender();
  const taken = (q.data?.renders ?? [])
    .flatMap((r) => r.outputs)
    .filter((x) => x.state === "taken_down");
  useEffect(() => {
    for (const x of taken) {
      if (SEEN_TAKEDOWNS.has(x.id)) continue;
      SEEN_TAKEDOWNS.add(x.id);
      track("showcase_output_taken_down", { reason: reasonOf(x.takedownReason) });
    }
  }, [taken, track]);
  const { scopes } = useScopeLevels();
  const scopeLabel = useScopeLabel();
  const audiences = scopes
    .filter((s) => !("status" in s && s.status === "archived"))
    .map((s) => ({ id: s.path, label: `${s.name} · ${scopeLabel(s.type)}` }));
  if (q.error || piece.error)
    return (
      <div className="space-y-4">
        <SubPageHeader fallback={SHOWCASE_PATH} title={t("nav.item.showcase")} />
        <ErrorNote error={q.error ?? piece.error} onRetry={() => void q.refetch()} />
      </div>
    );
  if (!q.data || !piece.data) return <RowsSkeleton label={t("nav.item.showcase")} rows={5} />;
  const data = q.data;
  const detail = piece.data;
  const onPublish = (jobId: string, scopePath: string) =>
    publish.mutate(
      { id: jobId, destination: "community", scopePath },
      {
        onSuccess: (r) => {
          track("showcase_output_published", {
            destination: "community",
            files: r.outputs.length,
            people: r.outputs[0]?.athleteCount ?? 0,
          });
          notify.success(t("console.showcase.publish.done"));
        },
        onError: (e) => notify.apiError(e),
      },
    );
  return (
    <div className="space-y-5" data-testid="showcase-output">
      <SubPageHeader
        actions={
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`${SHOWCASE_PATH}/${detail.piece.id}`)}
          >
            {t("console.showcase.output.edit")}
          </Button>
        }
        fallback={SHOWCASE_PATH}
        title={detail.piece.title}
      />
      <CheckCard check={detail.check} people={detail.piece.athleteIds.length} />
      <Notice kind="info" title={t("console.showcase.where.goes")}>
        {t("console.showcase.where.never")}
      </Notice>
      {data.renders.length === 0 ? (
        <EmptyState
          className="py-10"
          pictogram="message"
          title={t("console.showcase.output.empty")}
          why={t("console.showcase.output.emptyWhy")}
        />
      ) : (
        data.renders.map((r) => (
          <Render
            key={r.job.id}
            altReady={data.altTextReady[r.job.language] ?? false}
            audiences={audiences}
            canPublish={data.canPublish}
            job={r.job}
            outputs={r.outputs}
            publishing={publish.isPending}
            onPublish={onPublish}
          />
        ))
      )}
      <p className="type-caption text-muted">{t("console.showcase.output.recorded")}</p>
    </div>
  );
}
