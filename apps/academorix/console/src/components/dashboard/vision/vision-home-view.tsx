import { isApiError, type CameraHealthView, type CamerasOverviewView } from "@academorix/api";
import { useCamerasOverview, useVenues } from "@academorix/api/react";
import {
  BroadcastSignal,
  CircleCheck,
  CirclePause,
  CircleXmark,
  Display,
  Plus,
  Smartphone,
  TriangleExclamation,
  Video,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { Notice } from "@/components/platform/notice";
import { StatusChip } from "@/components/platform/status";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { formatInZone } from "../datetime";
import { PageShell } from "../layout";
import { stateChip, type ChipIcon, type StateChip } from "../venue/cameras/camera-words";
import {
  cameraWay,
  consentWords,
  footage,
  nextSessionChip,
  visionLayout,
  type CameraWay,
} from "../venue/cameras/stream-words";

/*
 * The Vision home's camera part (ACA-2830, board VisionAddStream: dark empty, light running, Arabic right to left; the
 * three are one page in the theme and language the person uses). With no camera yet it explains "Add a stream" and
 * what to have ready (video analysis consent, marking the pitch, footage this month, who may add a stream). Once
 * cameras run it shows their health, any camera offline and what still records, venues with no camera, and the next
 * recorded sessions with how many on each roster may be filmed (counts only, never a name). "Add a stream" opens
 * "Add a camera" (board VenueCameraAdd) on the venue's Cameras page; it shows only when the server says the person may
 * add one (`canAdd`). Served by `camerasOverview` behind `venue.cameras.available` + `venue.cameras` (off everywhere):
 * while either is off the server answers not_found and the page says cameras are not switched on. Refreshes every 30
 * seconds.
 */

type IconType = typeof Video;

const CHIP_ICONS: Record<ChipIcon, IconType> = {
  dot: Video,
  warning: TriangleExclamation,
  pause: CirclePause,
  unreachable: CircleXmark,
};

const WAY_ICONS: Record<CameraWay, IconType> = {
  recorder: Display,
  own_stream: BroadcastSignal,
  phone: Smartphone,
};

export function VisionHomeView() {
  const t = useT();
  const navigate = useNavigate();
  const q = useCamerasOverview();
  const venues = useVenues();
  const o = q.data;
  const firstVenue = venues.data?.venues[0]?.venueId ?? null;
  const addStream = (venueId: string | null) =>
    void navigate(venueId ? `/venue/cameras?venue=${venueId}&add=1` : "/venue/cameras?add=1");
  const uploadMatch = () => void navigate("/competition/fixtures");

  const title = t("console.visionHome.title");
  const description = t("console.visionHome.description");

  if (q.isError && isApiError(q.error, "not_found"))
    return (
      <PageShell description={description} title={title} variant="list">
        <EmptyState
          illustration="primer-camera"
          title={t("console.venueCameras.off.title")}
          why={t("console.venueCameras.off.why")}
        />
      </PageShell>
    );

  const layout = visionLayout(o);
  const actions = (
    <>
      <Button size="sm" variant="secondary" onPress={uploadMatch}>
        {t("console.visionHome.upload")}
      </Button>
      {o?.canAdd && layout === "running" ? (
        <Button size="sm" variant="primary" onPress={() => addStream(firstVenue)}>
          <Plus aria-hidden className="size-4" />
          {t("console.visionHome.addStream")}
        </Button>
      ) : null}
    </>
  );

  return (
    <PageShell actions={actions} description={description} title={title} variant="list">
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {o && layout === "empty" ? (
        <EmptyHome
          overview={o}
          onAdd={() => addStream(firstVenue)}
          onOpenConsents={() => void navigate("/health/consents")}
          onUpload={uploadMatch}
        />
      ) : null}
      {o && layout === "running" ? (
        <RunningHome
          overview={o}
          onAddThere={(venueId) => addStream(venueId)}
          onOpenCameras={() => void navigate("/venue/cameras")}
          onOpenSchedule={() => void navigate("/schedule")}
        />
      ) : null}
    </PageShell>
  );
}

function EmptyHome({
  overview: o,
  onAdd,
  onUpload,
  onOpenConsents,
}: {
  overview: CamerasOverviewView;
  onAdd: () => void;
  onUpload: () => void;
  onOpenConsents: () => void;
}) {
  const t = useT();
  const { timezone: timeZone } = useAcademyDefaults();
  const used = footage(o.footageMinutesThisMonth);
  const resets = formatInZone(o.resetsAt, timeZone, { day: "numeric", month: "short" });
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-surface border border-separator bg-surface">
        <EmptyState
          action={
            o.canAdd ? (
              <span className="flex flex-col items-center gap-2">
                <span className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" onPress={onAdd}>
                    <Plus aria-hidden className="size-4" />
                    {t("console.visionHome.addStream")}
                  </Button>
                  <Button variant="secondary" onPress={onUpload}>
                    {t("console.visionHome.uploadInstead")}
                  </Button>
                </span>
                <span className="type-small text-muted">{t("console.visionHome.opensAdd")}</span>
              </span>
            ) : (
              <Button variant="secondary" onPress={onUpload}>
                {t("console.visionHome.uploadInstead")}
              </Button>
            )
          }
          illustration="primer-camera"
          title={t("console.visionHome.empty.title")}
          why={t("console.visionHome.empty.why")}
        />
      </section>
      <ul className="grid gap-4 md:grid-cols-3">
        <Feature
          icon={BroadcastSignal}
          text={t("console.visionHome.feature.live.text")}
          title={t("console.visionHome.feature.live.title")}
        />
        <Feature
          icon={CircleCheck}
          text={t("console.visionHome.feature.numbers.text")}
          title={t("console.visionHome.feature.numbers.title")}
        />
        <Feature
          icon={Video}
          text={t("console.visionHome.feature.reels.text")}
          title={t("console.visionHome.feature.reels.title")}
        />
      </ul>
      <section className="flex flex-col gap-4 rounded-surface border border-separator bg-surface p-5">
        <h2 className="type-h3">{t("console.visionHome.before.title")}</h2>
        <dl className="grid gap-4 md:grid-cols-2">
          <BeforeItem
            action={
              <Button size="sm" variant="ghost" onPress={onOpenConsents}>
                {t("console.visionHome.before.consent.open")}
              </Button>
            }
            text={
              o.analysisConsent
                ? t("console.visionHome.before.consent.counts", {
                    withConsent: o.analysisConsent.withConsent,
                    athletes: o.analysisConsent.athletes,
                  })
                : t("console.visionHome.before.consent.unknown")
            }
            title={t("console.visionHome.before.consent.title")}
          />
          <BeforeItem
            text={t("console.visionHome.before.pitch.text")}
            title={t("console.visionHome.before.pitch.title")}
          />
          <BeforeItem
            text={t("console.visionHome.before.footage.text", {
              hours: used.hours,
              minutes: used.minutes,
              date: resets,
            })}
            title={t("console.visionHome.before.footage.title")}
          />
          <BeforeItem
            text={t("console.visionHome.before.who.text")}
            title={t("console.visionHome.before.who.title")}
          />
        </dl>
      </section>
    </div>
  );
}

function Feature({ icon: Icon, title, text }: { icon: IconType; title: string; text: string }) {
  return (
    <li className="flex flex-col gap-2 rounded-surface border border-separator bg-surface p-5">
      <span
        aria-hidden
        className="grid size-9 place-items-center rounded-control bg-surface-secondary text-muted"
      >
        <Icon className="size-4" />
      </span>
      <h3 className="type-body font-semibold text-foreground">{title}</h3>
      <p className="type-small text-muted">{text}</p>
    </li>
  );
}

function BeforeItem({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="type-body font-medium text-foreground">{title}</dt>
      <dd className="type-small text-muted">{text}</dd>
      {action ? <dd>{action}</dd> : null}
    </div>
  );
}

function RunningHome({
  overview: o,
  onAddThere,
  onOpenCameras,
  onOpenSchedule,
}: {
  overview: CamerasOverviewView;
  onAddThere: (venueId: string) => void;
  onOpenCameras: () => void;
  onOpenSchedule: () => void;
}) {
  const t = useT();
  const { timezone: timeZone } = useAcademyDefaults();
  const time = (iso: string) => formatInZone(iso, timeZone, { hour: "2-digit", minute: "2-digit" });
  const day = (iso: string) =>
    formatInZone(iso, timeZone, { weekday: "short", day: "numeric", month: "short" });
  const team = (name: string | null) => name ?? t("console.venueCameras.line.session");

  const chipWord = (c: StateChip): string => {
    const since = c.since ? time(c.since) : "";
    switch (c.key) {
      case "recording":
        return t("console.venueCameras.state.recording");
      case "connected":
        return t("console.venueCameras.state.connected");
      case "idle":
        return t("console.venueCameras.state.idle");
      case "offline":
        return t("console.venueCameras.state.offline", { time: since });
      case "offlineNoTime":
        return t("console.venueCameras.state.offlineNoTime");
      case "unreachable":
        return t("console.venueCameras.state.unreachable", { time: since });
      case "unreachableNoTime":
        return t("console.venueCameras.state.unreachableNoTime");
    }
  };

  const lineOf = (c: CameraHealthView): string => {
    if (c.state === "unreachable") return t("console.venueCameras.line.recorderOffline");
    if (c.state === "offline") return t("console.venueCameras.line.noPicture");
    if (c.state === "recording" && c.now)
      return t("console.venueCameras.line.until", {
        team: team(c.now.teamName),
        time: time(c.now.endsAt),
      });
    if (c.next)
      return t("console.venueCameras.line.next", {
        team: team(c.next.teamName),
        time: time(c.next.startsAt),
      });
    if (cameraWay(c.connection) === "phone") return t("console.venueCameras.line.fromPhone");
    return t("console.venueCameras.line.nothing");
  };

  const connectedBy = (c: CameraHealthView): { main: string; sub: string } => {
    const way = cameraWay(c.connection);
    if (way === "own_stream")
      return {
        main: t("console.venueCameras.way.ownStream"),
        sub: t("console.venueCameras.recorder.none"),
      };
    if (way === "phone")
      return {
        main: t("console.venueCameras.way.phone"),
        sub: t("console.venueCameras.recorder.none"),
      };
    return {
      main: c.recorderName ?? t("console.venueCameras.recorder.none"),
      sub:
        c.recorderOnline === true
          ? t("console.visionHome.health.online")
          : c.recorderOnline === false
            ? t("console.visionHome.health.offline")
            : "",
    };
  };

  const columns: SummaryColumn<CameraHealthView>[] = [
    {
      id: "camera",
      header: t("console.venueCameras.col.camera"),
      cell: (c) => {
        const WayIcon = WAY_ICONS[cameraWay(c.connection)];
        return (
          <span className="flex items-center gap-3">
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-control bg-surface-secondary text-muted"
            >
              <WayIcon className="size-4" />
            </span>
            <span className="type-body font-medium text-foreground">{c.name}</span>
          </span>
        );
      },
    },
    { id: "space", header: t("console.venueCameras.col.space"), cell: (c) => c.spaceName },
    {
      id: "state",
      header: t("console.venueCameras.col.state"),
      cell: (c) => {
        const chip = stateChip(c.state, c.since);
        return (
          <span className="flex flex-col items-start gap-1">
            <StatusChip icon={CHIP_ICONS[chip.icon]} label={chipWord(chip)} tone={chip.tone} />
            <span className="type-small text-muted">{lineOf(c)}</span>
          </span>
        );
      },
    },
    {
      id: "by",
      header: t("console.visionHome.health.by"),
      cell: (c) => {
        const by = connectedBy(c);
        return (
          <span className="flex flex-col">
            <span className="type-body text-foreground">{by.main}</span>
            {by.sub ? <span className="type-small text-muted">{by.sub}</span> : null}
          </span>
        );
      },
    },
  ];

  const lead = o.offline[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      {lead ? (
        <Notice kind="warning" layout="card" role="status">
          {lead.stillRecording.length && lead.teamName
            ? t("console.visionHome.offline.still", {
                camera: lead.name,
                time: lead.since ? time(lead.since) : "",
                team: lead.teamName,
                others: lead.stillRecording.join(", "),
              })
            : lead.teamName
              ? t("console.venueCameras.notice.cameraOffline", {
                  camera: lead.name,
                  time: lead.since ? time(lead.since) : "",
                  team: lead.teamName,
                })
              : t("console.venueCameras.notice.cameraOfflineNoTeam", {
                  camera: lead.name,
                  time: lead.since ? time(lead.since) : "",
                })}
        </Notice>
      ) : null}
      <section className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="type-h3">{t("console.visionHome.health.title")}</h2>
            <p className="type-small text-muted">
              {t("console.visionHome.health.checked", { time: time(o.checkedAt) })}
            </p>
          </div>
          <Button size="sm" variant="ghost" onPress={onOpenCameras}>
            {t("console.visionHome.health.open")}
          </Button>
        </div>
        <SummaryTable
          caption={t("console.visionHome.health.title")}
          columns={columns}
          getRowId={(c) => c.cameraId}
          rows={o.health}
        />
      </section>
      {o.venuesWithoutCamera.map((v) => (
        <Notice key={v.venueId} kind="info" layout="card">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>{t("console.visionHome.noCameraAt", { venue: v.name })}</span>
            {o.canAdd ? (
              <Button size="sm" variant="ghost" onPress={() => onAddThere(v.venueId)}>
                {t("console.visionHome.addThere")}
              </Button>
            ) : null}
          </span>
        </Notice>
      ))}
      <section className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="type-h3">{t("console.visionHome.next.title")}</h2>
          <Button size="sm" variant="ghost" onPress={onOpenSchedule}>
            {t("console.visionHome.next.schedule")}
          </Button>
        </div>
        {o.nextSessions.length ? (
          <ul className="flex flex-col divide-y divide-separator">
            {o.nextSessions.map((s) => {
              const consent = consentWords(s);
              const chip = nextSessionChip(s);
              return (
                <li key={s.sessionId} className="flex flex-wrap items-center gap-4 py-3">
                  <span className="flex w-24 flex-col tabular-nums">
                    <span className="type-small text-muted">{day(s.startsAt)}</span>
                    <span className="type-body font-medium text-foreground">
                      {time(s.startsAt)}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="type-body font-medium text-foreground">
                      {team(s.teamName)}
                    </span>
                    <span className="type-small text-muted">
                      {s.cameras.length
                        ? t("console.visionHome.next.where", {
                            space: s.spaceName,
                            cameras: s.cameras.map((c) => c.name).join(", "),
                          })
                        : s.spaceName}
                    </span>
                    <span className="type-small text-muted">
                      {consent.key === "counts"
                        ? t("console.visionHome.next.consent", {
                            withConsent: consent.withConsent,
                            athletes: consent.athletes,
                          })
                        : t("console.visionHome.next.consentUnknown")}
                    </span>
                  </span>
                  <StatusChip
                    icon={chip.tone === "warning" ? TriangleExclamation : CircleCheck}
                    label={
                      chip.key === "cameraOffline"
                        ? t("console.visionHome.next.cameraOffline")
                        : t("console.visionHome.next.recordingOn")
                    }
                    tone={chip.tone}
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="type-small text-muted">{t("console.visionHome.next.none")}</p>
        )}
        <p className="type-small text-muted">{t("console.visionHome.next.footnote")}</p>
      </section>
    </div>
  );
}
