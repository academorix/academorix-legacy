import type { ShowcaseCheck, ShowcaseJob } from "@academorix/api";
import { useAdminAthletes } from "@academorix/api/react";
import { CircleCheck, CircleExclamation } from "@gravity-ui/icons";
import { useCallback, useMemo } from "react";

import { Notice } from "@/components/platform/notice";
import { LifecycleChip, type Lifecycle } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

/*
 * Showcase (spec 059) shared parts: the words for kinds, formats, languages, states and the
 * server's refusal codes, the athlete names the member may already read (owners and admins; the
 * server never sends a name), and the check card ("Everyone shown has agreed" or the refusals as
 * counts). Every answer shown here is the server's (AGENTS.md rule 5).
 */

export const SHOWCASE_PATH = "/marketing/showcase";

export function useShowcaseWords() {
  const t = useT();
  return useMemo(
    () => ({
      kind: (k: string) =>
        k === "clip"
          ? t("console.showcase.kind.clip")
          : k === "photo_set"
            ? t("console.showcase.kind.photoSet")
            : t("console.showcase.kind.collage"),
      format: (f: string) =>
        f === "vertical_video"
          ? t("console.showcase.format.vertical")
          : f === "square_video"
            ? t("console.showcase.format.square")
            : f === "landscape_video"
              ? t("console.showcase.format.landscape")
              : f === "photo_set"
                ? t("console.showcase.kind.photoSet")
                : t("console.showcase.kind.collage"),
      language: (l: string) => (l === "ar" ? "العربية" : l === "ru" ? "Русский" : "English"),
      layout: (l: string) =>
        l === "one_big_three_small"
          ? t("console.showcase.layout.oneBig")
          : l === "strip_of_three"
            ? t("console.showcase.layout.strip")
            : t("console.showcase.layout.four"),
      refusal: (code: string, count: number) => {
        switch (code) {
          case "no_pictures":
            return t("console.showcase.refusal.noPictures", { count });
          case "too_many_pictures":
            return t("console.showcase.refusal.tooMany", { count });
          case "people_unconfirmed":
            return t("console.showcase.refusal.peopleUnconfirmed");
          case "source_unavailable":
            return t("console.showcase.refusal.sourceUnavailable", { count });
          case "athlete_inactive":
            return t("console.showcase.refusal.inactive", { count });
          case "photo_consent":
            return t("console.showcase.refusal.photo", { count });
          case "video_consent":
            return t("console.showcase.refusal.video", { count });
          case "marketing_consent":
            return t("console.showcase.refusal.marketing", { count });
          case "name_in_text":
            return t("console.showcase.refusal.name", { count });
          case "website_off":
            return t("console.showcase.refusal.websiteOff");
          case "video_renderer_off":
            return t("console.showcase.refusal.videoOff");
          case "alt_text_missing":
            return t("console.showcase.refusal.altText");
          default:
            return t("console.showcase.refusal.noDestination");
        }
      },
      failure: (f: string | null) =>
        f === "consent_changed"
          ? t("console.showcase.failure.consent")
          : f === "source_missing"
            ? t("console.showcase.failure.source")
            : f === "name_in_text"
              ? t("console.showcase.failure.name")
              : t("console.showcase.failure.renderer"),
      takedown: (r: string | null) =>
        r === "consent_withdrawn"
          ? t("console.showcase.takedown.consent")
          : r === "athlete_archived"
            ? t("console.showcase.takedown.archived")
            : r === "post_removed"
              ? t("console.showcase.takedown.post")
              : t("console.showcase.takedown.source"),
    }),
    [t],
  );
}

const PIECE_LIFECYCLE: Record<string, Lifecycle> = {
  draft: "draft",
  rendering: "processing",
  ready: "active",
  published: "published",
  taken_down: "archived",
};

export function PieceStatusChip({ status }: { status: string }) {
  const t = useT();
  const label =
    status === "rendering"
      ? t("console.showcase.status.rendering")
      : status === "ready"
        ? t("console.showcase.status.ready")
        : status === "published"
          ? t("console.showcase.status.published")
          : status === "taken_down"
            ? t("console.showcase.status.takenDown")
            : t("console.showcase.status.draft");
  return <LifecycleChip label={label} status={PIECE_LIFECYCLE[status] ?? "draft"} />;
}

const JOB_LIFECYCLE: Record<string, Lifecycle> = {
  queued: "pending",
  rendering: "processing",
  done: "active",
  failed: "failed",
  cancelled: "inactive",
  taken_down: "archived",
};

export function JobStateChip({ job }: { job: Pick<ShowcaseJob, "state"> }) {
  const t = useT();
  const label =
    job.state === "queued"
      ? t("console.showcase.job.waiting")
      : job.state === "rendering"
        ? t("console.showcase.status.rendering")
        : job.state === "done"
          ? t("console.showcase.job.finished")
          : job.state === "failed"
            ? t("console.showcase.job.failed")
            : job.state === "cancelled"
              ? t("console.showcase.job.cancelled")
              : t("console.showcase.status.takenDown");
  return <LifecycleChip label={label} status={JOB_LIFECYCLE[job.state] ?? "pending"} />;
}

/** Athlete id → the name the member may already read on the roster. */
export function useAthleteNames() {
  const athletes = useAdminAthletes();
  const byId = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of athletes.data ?? [])
      m.set(String(r.athlete.id), `${r.athlete.firstName} ${r.athlete.lastName}`.trim());
    return m;
  }, [athletes.data]);
  const name = useCallback((id: string) => byId.get(id) ?? "", [byId]);
  return { name, rows: athletes.data ?? [], isPending: athletes.isPending };
}

/** "Everyone shown has agreed", or each refusal as a count and a reason (never a name). */
export function CheckCard({ check, people }: { check: ShowcaseCheck; people: number }) {
  const t = useT();
  const w = useShowcaseWords();
  if (check.ok)
    return (
      <Notice icon={CircleCheck} kind="success" title={t("console.showcase.check.ok")}>
        {people === 0
          ? t("console.showcase.check.okNobody")
          : t("console.showcase.check.okPeople", { count: people })}
      </Notice>
    );
  return (
    <Notice icon={CircleExclamation} kind="warning" title={t("console.showcase.check.blocked")}>
      <ul className="m-0 list-disc space-y-1 ps-5">
        {check.refusals.map((r) => (
          <li key={r.code}>{w.refusal(r.code, r.count)}</li>
        ))}
      </ul>
    </Notice>
  );
}
