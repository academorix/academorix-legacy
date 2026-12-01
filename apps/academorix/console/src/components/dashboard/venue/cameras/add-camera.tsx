import { useCamerasOverview } from "@academorix/api/react";
import { BroadcastSignal, Cloud, Copy, Display, Smartphone, Video, Xmark } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import type { ComponentType, ReactNode } from "react";

import { Notice } from "@/components/platform/notice";
import { useT } from "@/components/i18n/i18n";

import type { CameraWay } from "./stream-words";

/*
 * "Add a camera" (ACA-2830, board VenueCameraAdd "Three ways to connect"; Vision's "Add a stream" opens the same, board
 * VisionAddStream): how does the camera connect? A recorder at the venue (recommended: it records only booked sessions
 * with recording switched on), a camera that sends its own stream (an address and a key to copy into it), or a phone on
 * a tripod (a coach starts it from the Academorix app). The card picked opens its own dialog; every camera shows in the
 * same list. The own-stream and phone ways need the streaming provider: while the server says none is available here
 * (`streamsAvailable`), their buttons are off and a note says so. Only reached by people the server lets manage
 * cameras (`canManage` / `canAdd`).
 */

type IconType = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

export function AddCamera({
  venueName,
  onPick,
  onClose,
}: {
  venueName: string;
  onPick: (way: CameraWay) => void;
  onClose: () => void;
}) {
  const t = useT();
  const overview = useCamerasOverview();
  const streams = overview.data?.streamsAvailable ?? false;
  return (
    <div className="flex flex-col">
      <header className="flex items-start gap-3 border-b border-separator px-6 py-4">
        <Button
          isIconOnly
          aria-label={t("console.venueCameras.add.close")}
          size="sm"
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
        <div className="min-w-0">
          <h2 className="type-dialog-title">{t("console.venueCameras.add.title")}</h2>
          <p className="type-small text-muted">
            {t("console.venueCameras.add.subtitle", { venue: venueName })}
          </p>
        </div>
      </header>
      <section className="flex flex-col items-center gap-6 px-6 py-10">
        <div className="flex max-w-xl flex-col items-center gap-2 text-center">
          <h3 className="type-stage-heading">{t("console.venueCameras.add.heading")}</h3>
          <p className="type-body text-muted">{t("console.venueCameras.add.why")}</p>
        </div>
        <ul className="grid w-full max-w-5xl gap-4 md:grid-cols-3">
          <WayCard
            action={
              <Button variant="primary" onPress={() => onPick("recorder")}>
                {t("console.venueCameras.pair")}
              </Button>
            }
            chain={[
              { icon: Video, label: t("console.venueCameras.add.chain.camera") },
              { icon: Display, label: t("console.venueCameras.add.chain.recorder") },
              { icon: Cloud, label: t("console.venueCameras.add.chain.academorix") },
            ]}
            icon={Display}
            recommended
            text={t("console.venueCameras.add.recorder.text")}
            title={t("console.venueCameras.add.recorder.title")}
          />
          <WayCard
            action={
              <Button
                isDisabled={!streams}
                variant="secondary"
                onPress={() => onPick("own_stream")}
              >
                <Copy aria-hidden className="size-4" />
                {t("console.venueCameras.add.stream.action")}
              </Button>
            }
            chain={[
              { icon: Video, label: t("console.venueCameras.add.chain.camera") },
              { icon: Cloud, label: t("console.venueCameras.add.chain.academorix") },
            ]}
            icon={BroadcastSignal}
            text={t("console.venueCameras.add.stream.text")}
            title={t("console.venueCameras.add.stream.title")}
          />
          <WayCard
            action={
              <Button isDisabled={!streams} variant="secondary" onPress={() => onPick("phone")}>
                {t("console.venueCameras.add.phone.action")}
              </Button>
            }
            chain={[
              { icon: Smartphone, label: t("console.venueCameras.add.chain.phone") },
              { icon: Cloud, label: t("console.venueCameras.add.chain.academorix") },
            ]}
            icon={Smartphone}
            text={t("console.venueCameras.add.phone.text")}
            title={t("console.venueCameras.add.phone.title")}
          />
        </ul>
        {overview.isSuccess && !streams ? (
          <Notice kind="info" layout="card">
            {t("console.venueCameras.add.noStreams")}
          </Notice>
        ) : null}
      </section>
    </div>
  );
}

function WayCard({
  icon: Icon,
  title,
  text,
  chain,
  action,
  recommended = false,
}: {
  icon: IconType;
  title: string;
  text: string;
  chain: readonly { icon: IconType; label: string }[];
  action: ReactNode;
  recommended?: boolean;
}) {
  const t = useT();
  return (
    <li
      className={`flex flex-col gap-4 rounded-surface border border-separator p-5 text-start ${
        recommended ? "bg-accent-soft" : "bg-surface"
      }`}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-control border border-separator bg-surface text-foreground"
        >
          <Icon className="size-4" />
        </span>
        <h4 className="type-body flex-1 font-semibold text-foreground">{title}</h4>
        {recommended ? (
          <Chip color="accent" size="sm" variant="soft">
            {t("console.venueCameras.add.recommended")}
          </Chip>
        ) : null}
      </div>
      <p className="type-small text-muted">{text}</p>
      <ol aria-label={t("console.venueCameras.add.chainLabel")} className="flex items-start gap-2">
        {chain.map((c, i) => (
          <li key={c.label} className="flex flex-1 items-start gap-2 last:flex-none">
            <span className="flex flex-col items-center gap-1">
              <span
                aria-hidden
                className="grid size-9 place-items-center rounded-control bg-surface-secondary text-muted"
              >
                <c.icon className="size-4" />
              </span>
              <span className="type-caption text-muted">{c.label}</span>
            </span>
            {i < chain.length - 1 ? (
              <span
                aria-hidden
                className="mt-4 h-px flex-1 border-t border-dashed border-separator"
              />
            ) : null}
          </li>
        ))}
      </ol>
      <div className="mt-auto">{action}</div>
    </li>
  );
}
