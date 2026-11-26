import { CirclePause as Pause, Lock, Play } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useRef, useState, type ReactNode } from "react";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { useT } from "@/lib/i18n";

import { clsx as cn } from "clsx";

import { bannerHeight, bannerParts, canPlayClip, type BannerClip } from "./model";

/*
 * The settings banner (UI-STANDARD-NOTICE B1 to B9): one strip above a settings page's first section
 * that shows what the page controls. The composition is a React node drawn from tokens and real parts
 * (never a bitmap); this frame gives it the one size, the card's radius and keyline, and the fade at
 * the lower edge. `dir` is inherited, so a composition built with logical properties mirrors in Arabic.
 */

export interface BannerFoot {
  title: string;
  sentence: string;
  action: { label: string; onPress: () => void };
}

export interface SettingsBannerProps {
  /** Drawn from real parts. Decorative: the page's own titles describe it (B5). */
  composition?: ReactNode;
  /** B5: the page's one main action. */
  foot?: BannerFoot;
  /** B6: a clip of at most 30 s, with captions. */
  clip?: BannerClip;
  /** B7: a capability the academy lacks: dimmed, the plan or add-on chip and the upgrade action. */
  locked?: { chip: string; action: { label: string; onPress: () => void } };
  /** B8: false when "Pictures in settings" is off or row height is Dense; only the foot remains. */
  pictures?: boolean;
  pageId?: string;
}

export function SettingsBanner({
  composition,
  foot,
  clip,
  locked,
  pictures = true,
  pageId,
}: SettingsBannerProps) {
  const t = useT();
  const phone = useMediaQuery("(max-width: 767px)");
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const parts = bannerParts({ hasComposition: !!composition, hasFoot: !!foot, pictures });
  const playable = canPlayClip(clip, reduced);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  if (!parts.picture && !parts.foot) return null;

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  };

  return (
    <section
      className="flex w-full flex-col gap-2"
      data-banner-page={pageId}
      data-testid="settings-banner"
    >
      {parts.picture ? (
        <div
          aria-hidden={playable ? undefined : true}
          className={cn(
            "relative w-full overflow-hidden rounded-surface border border-separator bg-surface",
            locked && "opacity-60",
          )}
          style={{ height: bannerHeight(phone) }}
        >
          <div className="absolute inset-0">{composition}</div>
          {playable && clip ? (
            <video
              ref={video}
              aria-hidden
              className={cn("absolute inset-0 size-full object-cover", !playing && "hidden")}
              muted
              playsInline
              preload="none"
              onEnded={() => setPlaying(false)}
              onPause={() => setPlaying(false)}
              onPlay={() => setPlaying(true)}
            >
              <source src={clip.src} />
              <track default kind="captions" src={clip.captions} srcLang="en" />
            </video>
          ) : null}
          {/* The fade at the lower edge (B3). */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-surface to-transparent" />
          {playable ? (
            <Button
              isIconOnly
              aria-label={t(
                playing ? "console.settingsBanner.pause" : "console.settingsBanner.play",
              )}
              className="absolute end-2 bottom-2"
              size="sm"
              variant="secondary"
              onPress={toggle}
            >
              {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
            </Button>
          ) : null}
          {locked ? (
            <div className="absolute start-2 top-2 flex items-center gap-2">
              <Chip size="sm">
                <Lock aria-hidden className="size-3" />
                <Chip.Label>{locked.chip}</Chip.Label>
              </Chip>
              <Button size="sm" variant="secondary" onPress={locked.action.onPress}>
                {locked.action.label}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {parts.foot && foot ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="type-small font-semibold">{foot.title}</p>
            <p className="type-small text-muted">{foot.sentence}</p>
          </div>
          <Button size="sm" onPress={foot.action.onPress}>
            {foot.action.label}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
