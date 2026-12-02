import { isApiError, type VenueCameraView } from "@academorix/api";
import {
  useRemoveVenueCamera,
  useUnpairRecorder,
  useUpdateVenueCamera,
  useVenueCameras,
  useVenues,
} from "@academorix/api/react";
import {
  BroadcastSignal,
  CirclePause,
  CircleXmark,
  Display,
  LayoutHeaderCellsLarge,
  Pencil,
  Plus,
  Smartphone,
  TrashBin,
  TriangleExclamation,
  Video,
} from "@gravity-ui/icons";
import { Button, Dropdown, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { usePageCrumb } from "@/components/platform/shell";
import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../../crud";
import { formatInZone } from "../../datetime";
import { DrawerSection, OverlaySheet } from "../../drawer";
import { PickSelect } from "../../development/kit";
import { PageShell } from "../../layout";

import {
  cameraOrder,
  leadNotice,
  pitchPart,
  stateChip,
  stateLine,
  type ChipIcon,
  type StateChip,
} from "./camera-words";
import { AddCamera } from "./add-camera";
import { PairRecorder } from "./pair-recorder";
import { PhoneCamera } from "./phone-camera";
import { StreamCamera } from "./stream-camera";
import { cameraWay, phoneLine, wayWords, type CameraWay } from "./stream-words";

/*
 * Venue → Cameras (ACA-2832, board VenueCameras): a venue's fixed cameras, the state of each (icon + word), the
 * session it records now or next (a team's name, never a session title), its recorder and its last recording, with
 * "Pair a recorder" for owners and admins. Served by services/academy/facilities (`recorder-staff.ts`) behind
 * `venue.cameras.available` + `venue.cameras`: while either is off the server answers not_found and the page says
 * cameras are not switched on. Permissions are the server's answer (`canManage`), never recomputed here. The list
 * refreshes every 30 seconds. "Add a camera" (ACA-2830, Cameras 1; board VenueCameraAdd) asks how the camera connects:
 * a recorder, a camera that sends its own stream (an address and key shown once) or a phone on a tripod; those two
 * show here as "Sends its own stream" / "Phone on a tripod" with no recorder. A camera that sees only part of the
 * pitch says how much (its pitch marks, ACA-2831): under its name, and in the notice when a session is left recorded
 * by it alone.
 */

const WAY_ICONS: Record<CameraWay, typeof Video> = {
  recorder: Video,
  own_stream: BroadcastSignal,
  phone: Smartphone,
};

const ICONS: Record<ChipIcon, typeof Video> = {
  dot: Video,
  warning: TriangleExclamation,
  pause: CirclePause,
  unreachable: CircleXmark,
};

export function VenueCamerasView() {
  const t = useT();
  const { timezone: timeZone } = useAcademyDefaults();
  const [params, setParams] = useSearchParams();
  const venues = useVenues();
  const all = venues.data?.venues ?? [];
  const venueId = params.get("venue") ?? all[0]?.venueId ?? null;
  const q = useVenueCameras(venueId);
  const [pairing, setPairing] = useState(false);
  // `?add=1` (Vision's "Add a stream", board VisionAddStream) opens "Add a camera" at once.
  const [adding, setAddingState] = useState<"choose" | "own_stream" | "phone" | null>(
    params.get("add") === "1" ? "choose" : null,
  );
  const setAdding = (next: "choose" | "own_stream" | "phone" | null) => {
    setAddingState(next);
    if (next === null && params.has("add")) {
      const kept = new URLSearchParams(params);
      kept.delete("add");
      setParams(kept, { replace: true });
    }
  };
  const [editing, setEditing] = useState<VenueCameraView | null>(null);
  const remove = useRemoveVenueCamera();
  const unpair = useUnpairRecorder();
  const data = q.data;
  // The venue's name in the top bar's breadcrumb (the cameras are Vision's page, so they name the crumb themselves).
  usePageCrumb(data?.venueName ?? all.find((v) => v.venueId === venueId)?.name);

  const time = (iso: string) => formatInZone(iso, timeZone, { hour: "2-digit", minute: "2-digit" });
  const day = (iso: string) =>
    formatInZone(iso, timeZone, { weekday: "short", day: "numeric", month: "short" });

  const rows = useMemo(() => [...(data?.cameras ?? [])].sort(cameraOrder), [data]);
  const resource = useResource<VenueCameraView>({
    noun: t("console.venueCameras.noun"),
    plural: t("console.venueCameras.title"),
    module: "M11",
    list: { ...q, data: rows },
  });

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

  const lineWords = (c: VenueCameraView): string => {
    if (phoneLine(c) === "fromPhone") return t("console.venueCameras.line.fromPhone");
    const l = stateLine(c);
    const team = (name: string | null) => name ?? t("console.venueCameras.line.session");
    switch (l.key) {
      case "until":
        return t("console.venueCameras.line.until", { team: team(l.team), time: time(l.time) });
      case "next":
        return t("console.venueCameras.line.next", { team: team(l.team), time: time(l.time) });
      case "noPicture":
        return t("console.venueCameras.line.noPicture");
      case "recorderOffline":
        return t("console.venueCameras.line.recorderOffline");
      case "nothing":
        return t("console.venueCameras.line.nothing");
    }
  };

  const recorderWords = (c: VenueCameraView): string => {
    if (wayWords(c).key) return t("console.venueCameras.recorder.none");
    const r = data?.recorders.find((x) => x.id === c.recorderId);
    if (!r) return t("console.venueCameras.recorder.none");
    if (r.online) return t("console.venueCameras.recorder.online");
    return r.lastSeenAt
      ? t("console.venueCameras.recorder.offline", { time: time(r.lastSeenAt) })
      : t("console.venueCameras.recorder.never");
  };

  const columns: ResourceColumn<VenueCameraView>[] = [
    {
      id: "camera",
      header: t("console.venueCameras.col.camera"),
      isPrimary: true,
      value: (c) => c.name,
      cell: (c) => {
        const WayIcon = WAY_ICONS[cameraWay(c.connection)];
        const part = pitchPart(c.pitchShare);
        return (
          <span className="flex items-center gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-control bg-surface-secondary text-muted">
              <WayIcon aria-hidden className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="type-body font-medium text-foreground">{c.name}</span>
              {part !== null ? (
                <span className="type-small text-muted">
                  {t("console.venueCameras.pitch.part", { percent: part })}
                </span>
              ) : null}
            </span>
          </span>
        );
      },
    },
    { id: "space", header: t("console.venueCameras.col.space"), value: (c) => c.spaceName },
    {
      id: "state",
      header: t("console.venueCameras.col.state"),
      card: "status",
      value: (c) => chipWord(stateChip(c.state, c.since)),
      cell: (c) => {
        const chip = stateChip(c.state, c.since);
        return (
          <span className="flex flex-col items-start gap-1">
            <StatusChip icon={ICONS[chip.icon]} label={chipWord(chip)} tone={chip.tone} />
            <span className="type-small text-muted">{lineWords(c)}</span>
          </span>
        );
      },
    },
    {
      id: "recorder",
      header: t("console.venueCameras.col.recorder"),
      value: (c) => c.recorderName ?? "",
      cell: (c) => (
        <span className="flex flex-col">
          <span className="type-body text-foreground">
            {wayWords(c).key === "ownStream"
              ? t("console.venueCameras.way.ownStream")
              : wayWords(c).key === "phone"
                ? t("console.venueCameras.way.phone")
                : (c.recorderName ?? "—")}
          </span>
          <span className="type-small text-muted">{recorderWords(c)}</span>
        </span>
      ),
    },
    {
      id: "last",
      header: t("console.venueCameras.col.last"),
      value: (c) => c.lastRecording?.startedAt ?? "",
      cell: (c) => {
        const l = c.lastRecording;
        if (!l)
          return (
            <span className="type-small text-muted">{t("console.venueCameras.last.none")}</span>
          );
        const team = l.teamName ?? t("console.venueCameras.line.session");
        return (
          <span className="flex flex-col">
            <span className="type-body tabular-nums text-foreground">
              {t("console.venueCameras.last.line", {
                when: `${day(l.startedAt)} ${time(l.startedAt)}`,
                minutes: l.minutes,
              })}
            </span>
            <span className="type-small text-muted">
              {l.cutShort ? t("console.venueCameras.last.cutShort", { team }) : team}
            </span>
          </span>
        );
      },
    },
  ];

  const rowActions: RowAction<VenueCameraView>[] = data?.canManage
    ? [
        {
          id: "edit",
          label: t("console.venueCameras.action.edit"),
          icon: <Pencil aria-hidden className="size-4" />,
          onAction: (c) => setEditing(c),
        },
        {
          id: "unpair",
          label: t("console.venueCameras.action.unpair"),
          icon: <Display aria-hidden className="size-4" />,
          tone: "danger",
          isAvailable: (c) => c.recorderId !== null,
          confirm: (c) => ({
            title: t("console.venueCameras.unpair.title", { recorder: c.recorderName ?? "" }),
            body: t("console.venueCameras.unpair.body"),
            confirmLabel: t("console.venueCameras.action.unpair"),
            tone: "danger",
          }),
          onAction: async (c) => {
            const r = data.recorders.find((x) => x.id === c.recorderId);
            if (!r) return;
            try {
              await unpair.mutateAsync({ recorderId: r.id, version: r.version });
              notify.success(t("console.venueCameras.toast.unpaired"));
            } catch (e) {
              notify.apiError(e);
            }
          },
        },
        {
          id: "remove",
          label: t("console.venueCameras.action.remove"),
          icon: <TrashBin aria-hidden className="size-4" />,
          tone: "danger",
          confirm: (c) => ({
            title: t("console.venueCameras.remove.title", { camera: c.name }),
            body: t("console.venueCameras.remove.body"),
            confirmLabel: t("console.venueCameras.action.remove"),
            tone: "danger",
          }),
          onAction: async (c) => {
            try {
              await remove.mutateAsync({ cameraId: c.id, version: c.version });
              notify.success(t("console.venueCameras.toast.removed"));
            } catch (e) {
              notify.apiError(e);
            }
          },
        },
      ]
    : [];

  const title = t("console.venueCameras.title");
  const description = t("console.venueCameras.description", {
    venue: data?.venueName ?? all.find((v) => v.venueId === venueId)?.name ?? "",
  });

  if (venues.isSuccess && !venueId)
    return (
      <PageShell title={title} variant="list">
        <EmptyState
          illustration="primer-camera"
          title={t("console.venueCameras.noVenue.title")}
          why={t("console.venueCameras.noVenue.why")}
        />
      </PageShell>
    );

  if (q.isError && isApiError(q.error, "not_found"))
    return (
      <PageShell title={title} variant="list">
        <EmptyState
          illustration="primer-camera"
          title={t("console.venueCameras.off.title")}
          why={t("console.venueCameras.off.why")}
        />
      </PageShell>
    );

  const picker =
    all.length > 1 ? (
      <Dropdown>
        <Button aria-label={t("console.venueCameras.pickVenue")} size="sm" variant="secondary">
          <LayoutHeaderCellsLarge aria-hidden className="size-4" />
          <span className="max-w-56 truncate">{data?.venueName ?? ""}</span>
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.venueCameras.pickVenue")}
            onAction={(k) => setParams({ venue: String(k) })}
          >
            {all.map((v) => (
              <Dropdown.Item key={v.venueId} id={v.venueId} textValue={v.name}>
                {v.name}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    ) : null;

  const pairButton = data?.canManage ? (
    <Button size="sm" variant="secondary" onPress={() => setPairing(true)}>
      <Display aria-hidden className="size-4" />
      {t("console.venueCameras.pair")}
    </Button>
  ) : null;
  // The page's one primary action (board VenueCameras): "Add a camera" asks how it connects.
  const addButton = data?.canManage ? (
    <Button size="sm" variant="primary" onPress={() => setAdding("choose")}>
      <Plus aria-hidden className="size-4" />
      {t("console.venueCameras.add.button")}
    </Button>
  ) : null;
  const pickWay = (way: CameraWay) => {
    if (way === "recorder") {
      setAdding(null);
      setPairing(true);
    } else setAdding(way);
  };

  const lead = data ? leadNotice(data.cameras, data.recorders) : null;

  return (
    <PageShell
      actions={
        <>
          {picker}
          {pairButton}
          {addButton}
        </>
      }
      description={description}
      title={title}
      variant="list"
    >
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {lead?.kind === "recorder" ? (
        <Notice kind="danger" layout="banner" role="alert">
          {t("console.venueCameras.notice.recorderOffline", {
            recorder: lead.recorder.name,
            time: lead.since ? time(lead.since) : "",
          })}
        </Notice>
      ) : lead?.kind === "camera" ? (
        <Notice kind="warning" layout="banner" role="status">
          {lead.team && lead.cover && lead.cover.percent !== null
            ? t("console.venueCameras.notice.cameraOfflineCovered", {
                camera: lead.camera.name,
                time: lead.since ? time(lead.since) : "",
                team: lead.team,
                other: lead.cover.name,
                percent: lead.cover.percent,
              })
            : lead.team && lead.cover
              ? t("console.venueCameras.notice.cameraOfflineCoveredWhole", {
                  camera: lead.camera.name,
                  time: lead.since ? time(lead.since) : "",
                  team: lead.team,
                  other: lead.cover.name,
                })
              : lead.team
                ? t("console.venueCameras.notice.cameraOffline", {
                    camera: lead.camera.name,
                    time: lead.since ? time(lead.since) : "",
                    team: lead.team,
                  })
                : t("console.venueCameras.notice.cameraOfflineNoTeam", {
                    camera: lead.camera.name,
                    time: lead.since ? time(lead.since) : "",
                  })}
        </Notice>
      ) : null}
      {!q.isError ? (
        <ResourceTable
          ariaLabel={title}
          columns={columns}
          csvFilename="venue-cameras"
          empty={{
            title: t("console.venueCameras.empty.title", { venue: data?.venueName ?? "" }),
            description: data?.canManage
              ? t("console.venueCameras.empty.whyAdd")
              : t("console.venueCameras.empty.why"),
            illustration: "primer-camera",
            action:
              addButton || pairButton ? (
                <span className="flex flex-wrap justify-center gap-2">
                  {addButton}
                  {pairButton}
                </span>
              ) : undefined,
          }}
          getRowId={(c) => c.id}
          resource={resource}
          rowActions={rowActions}
          searchPlaceholder={t("console.venueCameras.search")}
        />
      ) : null}
      <OverlaySheet
        ariaLabel={t("console.venueCameras.pairDialog.title")}
        isOpen={pairing}
        size="lg"
        onOpenChange={setPairing}
      >
        {pairing && data ? (
          <PairRecorder
            spaces={data.spaces}
            venueId={data.venueId}
            venueName={data.venueName}
            onDone={() => setPairing(false)}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.venueCameras.add.title")}
        isOpen={adding === "choose"}
        size="lg"
        onOpenChange={(o) => !o && setAdding(null)}
      >
        {adding === "choose" && data ? (
          <AddCamera venueName={data.venueName} onClose={() => setAdding(null)} onPick={pickWay} />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.venueCameras.stream.title")}
        isOpen={adding === "own_stream"}
        size="lg"
        onOpenChange={(o) => !o && setAdding(null)}
      >
        {adding === "own_stream" && data ? (
          <StreamCamera
            spaces={data.spaces}
            venueId={data.venueId}
            venueName={data.venueName}
            onDone={() => setAdding(null)}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.venueCameras.phone.title")}
        isOpen={adding === "phone"}
        size="lg"
        onOpenChange={(o) => !o && setAdding(null)}
      >
        {adding === "phone" && data ? (
          <PhoneCamera
            spaces={data.spaces}
            venueId={data.venueId}
            venueName={data.venueName}
            onDone={() => setAdding(null)}
          />
        ) : null}
      </OverlaySheet>
      <OverlaySheet
        ariaLabel={t("console.venueCameras.edit.title")}
        isOpen={editing !== null}
        size="md"
        onOpenChange={(o) => !o && setEditing(null)}
      >
        {editing && data ? (
          <EditCamera camera={editing} spaces={data.spaces} onDone={() => setEditing(null)} />
        ) : null}
      </OverlaySheet>
    </PageShell>
  );
}

function EditCamera({
  camera,
  spaces,
  onDone,
}: {
  camera: VenueCameraView;
  spaces: readonly { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useT();
  const update = useUpdateVenueCamera();
  const [name, setName] = useState(camera.name);
  const [spaceId, setSpaceId] = useState(camera.spaceId);
  const save = async () => {
    try {
      await update.mutateAsync({
        cameraId: camera.id,
        version: camera.version,
        name: name.trim(),
        spaceId,
      });
      notify.success(t("console.venueCameras.toast.saved"));
      onDone();
    } catch (e) {
      notify.apiError(e);
    }
  };
  return (
    <div className="flex flex-col gap-6 p-6">
      <h2 className="type-dialog-title">{t("console.venueCameras.edit.title")}</h2>
      <DrawerSection title={camera.name}>
        <div className="flex flex-col gap-4">
          <TextField className="w-full" value={name} onChange={setName}>
            <Label>{t("console.venueCameras.field.name")}</Label>
            <Input maxLength={60} />
          </TextField>
          <PickSelect
            className="w-full"
            label={t("console.venueCameras.field.space")}
            options={spaces.map((s) => ({ id: s.id, label: s.name }))}
            value={spaceId}
            onChange={setSpaceId}
          />
        </div>
      </DrawerSection>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onPress={onDone}>
          {t("console.venueCameras.cancel")}
        </Button>
        <Button
          isDisabled={!name.trim() || update.isPending}
          variant="primary"
          onPress={() => void save()}
        >
          {t("console.venueCameras.save")}
        </Button>
      </div>
    </div>
  );
}
