/**
 * Figentra file contract:
 * Purpose: DeviceFrame — a phone (390×844) or laptop (1440×900) frame that plays a screen recording or shows a still,
 *          with a subtle 3D tilt that eases to rest and a slow parallax drift. Flat graphite hardware: no glass, no
 *          glare, no top-line highlight.
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Video } from "@remotion/media";
import type { CSSProperties } from "react";
import { Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE, msToFrames } from "../brand/motion";
import { C, useLang } from "../brand/theme";

export type DeviceKind = "phone" | "laptop";
export type ScreenMedia = { src: string; kind: "video" | "image"; w: number; h: number };

const SCREEN = { phone: { w: 390, h: 844 }, laptop: { w: 1440, h: 900 } } as const;

function Screen({
  media,
  device,
  frame,
  durationInFrames,
}: {
  media: ScreenMedia;
  device: DeviceKind;
  frame: number;
  durationInFrames: number;
}) {
  const screen = SCREEN[device];
  const style: CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  };
  if (media.kind === "video") {
    return (
      <Video
        src={staticFile(media.src)}
        muted
        loop
        style={{ ...style, objectFit: undefined }}
        objectFit="cover"
      />
    );
  }
  // A still taller than the screen scrolls slowly from the top: the screen feels used, not printed.
  const overflow =
    durationInFrames > 1 ? Math.max(0, (media.h / media.w) * screen.w - screen.h) : 0; // stills: top
  const scroll = interpolate(
    frame,
    [durationInFrames * 0.25, durationInFrames],
    [0, Math.min(overflow, screen.h * 0.6)],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: EASE.sweep,
    },
  );
  return (
    <Img
      src={staticFile(media.src)}
      style={{ ...style, height: "auto", objectFit: undefined, translate: `0px ${-scroll}px` }}
    />
  );
}

/**
 * A device showing `media`. `scale` sizes it (1 = the device's logical pixels). `start` is when it lands: it tilts
 * in from the reading start and settles to a slight resting angle; `tilt` (deg) sets that rest angle.
 */
export function DeviceFrame({
  device,
  media,
  scale = 1,
  start = 0,
  durationInFrames,
  tilt = 6,
  style,
}: {
  device: DeviceKind;
  media: ScreenMedia;
  scale?: number;
  start?: number;
  durationInFrames?: number;
  tilt?: number;
  style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const { durationInFrames: total } = useVideoConfig();
  const { dir } = useLang();
  const dur = durationInFrames ?? total - start;
  const local = frame - start;
  const land = interpolate(local, [0, msToFrames(700)], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE.burst,
  });
  // Rest angle turns the screen toward the reading direction; a slow drift keeps it alive (parallax vs. the ground).
  const drift = interpolate(local, [0, dur], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const rotY = (-tilt * 2.2 * (1 - land) - tilt + drift * tilt * 0.6) * dir;
  const rotX = 4 * (1 - land) + 2 - drift * 1.5;
  const y = 80 * (1 - land) - drift * 24;
  const screen = SCREEN[device];

  const body =
    device === "phone" ? (
      <div
        style={{
          position: "relative",
          width: screen.w + 28,
          height: screen.h + 28,
          padding: 14,
          borderRadius: 64,
          background: C.graphite,
          boxShadow: "0 0 0 2px oklch(0.28 0.008 120), 0 60px 120px -40px oklch(0 0 0 / 0.75)",
        }}
      >
        <div
          style={{
            position: "relative",
            width: screen.w,
            height: screen.h,
            borderRadius: 50,
            overflow: "hidden",
            background: C.night,
          }}
        >
          <Screen media={media} device={device} frame={local} durationInFrames={dur} />
          <span
            aria-hidden
            style={{
              position: "absolute",
              top: 11,
              insetInline: 0,
              marginInline: "auto",
              width: 120,
              height: 35,
              borderRadius: 20,
              background: "black",
            }}
          />
        </div>
      </div>
    ) : (
      <div style={{ display: "grid", justifyItems: "center" }}>
        <div
          style={{
            width: screen.w + 36,
            height: screen.h + 36,
            padding: 18,
            borderRadius: 26,
            background: C.graphite,
            boxShadow: "0 0 0 2px oklch(0.28 0.008 120)",
          }}
        >
          <div
            style={{
              width: screen.w,
              height: screen.h,
              borderRadius: 8,
              overflow: "hidden",
              background: C.night,
            }}
          >
            <Screen media={media} device={device} frame={local} durationInFrames={dur} />
          </div>
        </div>
        <div
          style={{
            width: (screen.w + 36) * 1.14,
            height: 30,
            borderRadius: "0 0 22px 22px",
            background: "oklch(0.26 0.008 120)",
            boxShadow: "0 70px 120px -40px oklch(0 0 0 / 0.8)",
          }}
        />
      </div>
    );

  // The frame is drawn at logical size and scaled from its top-left corner inside a box of the scaled size, so
  // layout (centring, flex) sees the real footprint.
  const logical =
    device === "phone"
      ? { w: screen.w + 28, h: screen.h + 28 }
      : { w: (screen.w + 36) * 1.14, h: screen.h + 66 };
  return (
    <div
      style={{
        position: "relative",
        width: logical.w * scale,
        height: logical.h * scale,
        flex: "none",
        opacity: land > 0 ? 1 : 0,
        ...style,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0, // rtl-physical: scale origin of a fixed-size box, mirrored by the rotation instead
          width: logical.w,
          height: logical.h,
          display: "grid",
          justifyItems: "center",
          transformOrigin: "0 0",
          transform: `scale(${scale})`,
          perspective: 2400,
        }}
      >
        <div
          style={{
            transformOrigin: "center",
            transform: `translateY(${y}px) rotateX(${rotX}deg) rotateY(${rotY}deg)`,
          }}
        >
          {body}
        </div>
      </div>
    </div>
  );
}
