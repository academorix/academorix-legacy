import type { ShowcasePieceListItem } from "@academorix/api";
import { useCreateShowcasePiece, useShowcaseHome, useShowcasePieces } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { Button, Input, Label, Modal, TextField } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { ChoiceCards } from "@/components/platform/choice-cards";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { PageShell } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { PieceStatusChip, SHOWCASE_PATH, useShowcaseWords } from "./shared";

/*
 * /marketing/showcase — Showcase home (board ProductionHome, spec 059). The month's renders
 * against the allowance (rendering never stops; a failed render is never counted), what is
 * rendering, waiting and failed, and the academy's pieces newest-changed first. "Start a piece"
 * asks the kind and a title; the editor takes it from there. The video kind waits for the video
 * renderer (SC-1): offered disabled, with the reason. Every figure is the server's.
 */

type Kind = "collage" | "photo_set" | "clip";
const KINDS: readonly Kind[] = ["collage", "photo_set", "clip"];

function KindPreview({ kind }: { kind: Kind }) {
  // Token-drawn: four squares, a row of slides, or a tall frame.
  if (kind === "photo_set")
    return (
      <span aria-hidden className="flex h-12 gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-8 rounded-control bg-surface-tertiary" />
        ))}
      </span>
    );
  if (kind === "clip")
    return <span aria-hidden className="block h-12 w-7 rounded-control bg-surface-tertiary" />;
  return (
    <span aria-hidden className="grid h-12 w-12 grid-cols-2 gap-1">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="rounded-control bg-surface-tertiary" />
      ))}
    </span>
  );
}

function StartPiece({ videoRenderer, onClose }: { videoRenderer: boolean; onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const w = useShowcaseWords();
  const create = useCreateShowcasePiece();
  const track = useTrack();
  const [kind, setKind] = useState<Kind>("collage");
  const [title, setTitle] = useState("");
  const start = () =>
    create.mutate(
      { kind, title, layout: kind === "collage" ? "four_squares" : null },
      {
        onSuccess: (d) => {
          track("showcase_piece_created", { kind });
          onClose();
          void navigate(`${SHOWCASE_PATH}/${d.piece.id}`);
        },
        onError: (e) => notify.apiError(e),
      },
    );
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="md">
        <Modal.Dialog aria-label={t("console.showcase.start.title")}>
          <Modal.CloseTrigger aria-label={t("console.showcase.cancel")} />
          <Modal.Header>
            <Modal.Heading>{t("console.showcase.start.title")}</Modal.Heading>
            <p className="type-small text-muted">{t("console.showcase.start.body")}</p>
          </Modal.Header>
          <Modal.Body className="space-y-4">
            <ChoiceCards
              ariaLabel={t("console.showcase.start.kind")}
              options={KINDS.map((k) => ({
                id: k,
                label: w.kind(k),
                description:
                  k === "clip" && !videoRenderer
                    ? t("console.showcase.refusal.videoOff")
                    : t(
                        k === "collage"
                          ? "console.showcase.start.collage"
                          : k === "photo_set"
                            ? "console.showcase.start.photoSet"
                            : "console.showcase.start.clip",
                      ),
                preview: <KindPreview kind={k} />,
                isDisabled: k === "clip" && !videoRenderer,
              }))}
              value={kind}
              onChange={setKind}
            />
            <TextField isRequired maxLength={80} value={title} onChange={setTitle}>
              <Label>{t("console.showcase.start.name")}</Label>
              <Input placeholder={t("console.showcase.start.namePlaceholder")} />
            </TextField>
            <p className="type-caption text-muted">{t("console.showcase.names.rule")}</p>
          </Modal.Body>
          <Modal.Footer>
            <Button size="sm" variant="secondary" onPress={onClose}>
              {t("console.showcase.cancel")}
            </Button>
            <Button
              isDisabled={title.trim() === "" || create.isPending}
              size="sm"
              variant="primary"
              onPress={start}
            >
              {t("console.showcase.start.action")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function pieceColumns(
  t: ReturnType<typeof useT>,
  w: ReturnType<typeof useShowcaseWords>,
  date: (iso: string) => string,
): ResourceColumn<ShowcasePieceListItem>[] {
  return [
    {
      id: "title",
      header: t("console.showcase.col.piece"),
      value: (p) => p.title,
      isPrimary: true,
    },
    {
      id: "kind",
      header: t("console.showcase.col.kind"),
      value: (p) => w.kind(p.kind),
      card: "subtitle",
    },
    {
      id: "formats",
      header: t("console.showcase.col.formats"),
      value: (p) => p.formats.map(w.format).join(" · "),
      card: "field",
    },
    {
      id: "status",
      header: t("console.showcase.col.status"),
      value: (p) => p.status,
      cell: (p) => <PieceStatusChip status={p.status} />,
      card: "status",
    },
    {
      id: "updated",
      header: t("console.showcase.col.updated"),
      value: (p) => p.updatedAt,
      cell: (p) => date(p.updatedAt),
      card: "field",
    },
  ];
}

export function ShowcaseHomeView() {
  const { t, format } = useI18n();
  const w = useShowcaseWords();
  const navigate = useNavigate();
  const home = useShowcaseHome();
  const pieces = useShowcasePieces();
  const list = useResource({ noun: "piece", plural: "pieces", list: pieces });
  const [starting, setStarting] = useState(false);
  const date = (iso: string) =>
    format.date(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const month = home.data?.month;
  return (
    <PageShell
      actions={
        <>
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void navigate(`${SHOWCASE_PATH}/renders`)}
          >
            {t("console.showcase.renders.title")}
          </Button>
          <Button size="sm" variant="primary" onPress={() => setStarting(true)}>
            {t("console.showcase.start.action")}
          </Button>
        </>
      }
      description={t("console.showcase.intro")}
      title={t("nav.item.showcase")}
      variant="list"
    >
      <div className="space-y-5">
        {home.isPending ? (
          <KpiStripSkeleton count={4} label={t("console.showcase.figures")} />
        ) : home.error ? (
          <ErrorNote error={home.error} onRetry={() => void home.refetch()} />
        ) : (
          <KpiStrip label={t("console.showcase.figures")}>
            <MetricKpi
              display={
                month
                  ? t("console.showcase.month.of", { used: month.used, allowance: month.allowance })
                  : undefined
              }
              label={t("console.showcase.month.label")}
              value={month?.used ?? null}
            />
            <MetricKpi
              label={t("console.showcase.status.rendering")}
              value={home.data?.rendering ?? null}
            />
            <MetricKpi
              label={t("console.showcase.job.waiting")}
              value={home.data?.waiting ?? null}
            />
            <MetricKpi
              label={t("console.showcase.job.failedToday")}
              value={home.data?.failed ?? null}
            />
          </KpiStrip>
        )}
        {month && month.state !== "ok" ? (
          <Notice
            kind={month.state === "reached" ? "warning" : "info"}
            title={t("console.showcase.month.label")}
          >
            {t(
              month.state === "reached"
                ? "console.showcase.month.reached"
                : "console.showcase.month.nearly",
              {
                used: month.used,
                allowance: month.allowance,
              },
            )}
          </Notice>
        ) : null}
        <Notice kind="info" title={t("console.showcase.where.title")}>
          {t("console.showcase.where.body")}
        </Notice>
        {pieces.error ? (
          <ErrorNote error={pieces.error} onRetry={() => void pieces.refetch()} />
        ) : pieces.isPending ? (
          <RowsSkeleton label={t("console.showcase.pieces")} rows={4} />
        ) : (
          <ResourceTable
            ariaLabel={t("console.showcase.pieces")}
            autoLayouts={false}
            columns={pieceColumns(t, w, date)}
            csvFilename="showcase-pieces"
            empty={{
              title: t("console.showcase.empty.title"),
              description: t("console.showcase.empty.why"),
              pictogram: "message",
              action: (
                <Button size="sm" variant="primary" onPress={() => setStarting(true)}>
                  {t("console.showcase.start.action")}
                </Button>
              ),
            }}
            getRowId={(p) => p.id}
            initialSort={{ column: "updated", direction: "descending" }}
            resource={list}
            onView={(p) =>
              void navigate(
                p.status === "draft"
                  ? `${SHOWCASE_PATH}/${p.id}`
                  : `${SHOWCASE_PATH}/${p.id}/output`,
              )
            }
          />
        )}
      </div>
      {starting ? (
        <StartPiece
          videoRenderer={home.data?.videoRenderer ?? false}
          onClose={() => setStarting(false)}
        />
      ) : null}
    </PageShell>
  );
}
