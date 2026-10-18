/**
 * Figentra file contract:
 * Purpose: the data-driven feature compositions — FeatureReel (9:16, 20–30 s), FeatureStory (9:16, 3 × 5 s),
 *          FeatureCarousel (4:5 stills ×5) and FeaturePost (1:1 still) — plus their calculateMetadata (media + voice).
 * Scope: apps/reels compositions.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  type CalculateMetadataFunction,
  Img,
  interpolate,
  Sequence,
  staticFile,
} from "remotion";
import { FORMATS } from "../brand/formats";
import { Lockup, Pattern } from "../brand/marks";
import { FPS, msToFrames } from "../brand/motion";
import { bodyType, C, FONT, type Lang, Stage } from "../brand/theme";
import { FeatureCallout } from "../components/Callouts";
import { Captions, timeLines } from "../components/Captions";
import { CtaButton, EndCard, SpeedBar } from "../components/Cards";
import { DeviceFrame } from "../components/DeviceFrame";
import { KineticHeadline } from "../components/KineticHeadline";
import { MusicBed } from "../components/MusicBed";
import { CutSweeps } from "../components/Sweep";
import { type BeatMedia, FEATURES, featureKey, resolveMedia, resolveMusic, resolveVoice } from "../content/load";
import type { Feature, WordTiming } from "../content/schema";
import { LAUNCH, STRINGS } from "../content/strings";
import { BeatScene, HookScene, NoScreen, SampleTag } from "./scenes";

/** The end card's headline: the copywriter's last carousel title (feature-specific; the trial terms follow it). */
const endLine = (copy: Feature["en"]): string => copy.carousel[4]!.title;

export type FeatureProps = {
  feature: string; // featureKey, e.g. f01-one-system
  lang: Lang;
  /** Resolved by calculateMetadata. */
  media?: (BeatMedia | null)[];
  /** Carousel slide screens (visuals.slides, else media). */
  slideMedia?: (BeatMedia | null)[];
  voice?: { src: string; words: WordTiming[] } | null;
  /** Music bed (public/music/bed.mp3), mixed under the voice in FeatureReel. */
  music?: string | null;
  slide?: number;
};

const byKey = (key: string): Feature => {
  const f = FEATURES.find((x) => featureKey(x) === key);
  if (!f) throw new Error(`No content/features/${key}.json`);
  return f;
};

// FeatureReel timeline (frames @30): hook 0–2 s, three beats, end card.
const HOOK = 60;
const END = 150;
const SILENT_BEAT = 160;
const MIN_TOTAL = 20 * FPS;
const MAX_TOTAL = 30 * FPS;

/** Reel length: voice length + end card, clamped to 20–30 s; 23 s on the silent track. */
export function reelTiming(voiceMs: number | undefined) {
  const total = voiceMs
    ? Math.min(MAX_TOTAL, Math.max(MIN_TOTAL, msToFrames(voiceMs) + 20 + END))
    : HOOK + 3 * SILENT_BEAT + END;
  const beat = Math.floor((total - HOOK - END) / 3);
  const cuts = [HOOK, HOOK + beat, HOOK + 2 * beat, HOOK + 3 * beat];
  return { total, beat, cuts, endAt: HOOK + 3 * beat };
}

export const featureMetadata: CalculateMetadataFunction<FeatureProps> = async ({
  props,
  abortSignal,
}) => {
  const f = byKey(props.feature);
  const media = await resolveMedia(f.visuals.clips, props.lang, 3, abortSignal);
  const slideMedia = f.visuals.slides
    ? await resolveMedia(f.visuals.slides, props.lang, 4, abortSignal)
    : media;
  const voice = await resolveVoice(f.id, props.lang, abortSignal);
  const timing = reelTiming(voice?.durationMs || undefined);
  return {
    durationInFrames: timing.total,
    props: {
      ...props,
      media,
      slideMedia,
      voice: voice ? { src: voice.src, words: voice.words } : null,
      music: await resolveMusic(abortSignal),
    },
  };
};

// Bed gains for a −20 LUFS bed against a −15 LUFS voice: ≈ −33 LUFS under the voice, ≈ −24 LUFS over the end card.
const BED_UNDER = 0.22;
const BED_END = 0.63;

/** Bed volume per frame: fade in (0.5 s), ducked under the voice, lifted after it, faded out over the last 1.5 s. */
export function bedVolume(frame: number, total: number, voiceEnd: number) {
  voiceEnd = Math.min(voiceEnd, total - 64); // keeps the ramps in order when the voice nearly fills the reel
  return interpolate(
    frame,
    [0, 15, voiceEnd, voiceEnd + 18, total - 45, total - 1],
    [0, BED_UNDER, BED_UNDER, BED_END, BED_END, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
}

/**
 * Silent-track captions: the first onScreen line under the hook only. During the beats the callout is the caption —
 * the copy's onScreen lines do not map one-to-one onto the beats, and two different lines on screen contradict.
 */
function silentWords(lines: string[], hookEnd: number): WordTiming[] {
  const ms = (f: number) => (f / FPS) * 1000;
  return lines[0] ? timeLines([{ text: lines[0], startMs: ms(6), endMs: ms(hookEnd - 4) }]) : [];
}

/** FeatureReel — 9:16, 20–30 s: hook → three device beats with callouts → trial end card. */
export function FeatureReel({ feature, lang, media = [], voice, music }: FeatureProps) {
  const f = byKey(feature);
  const copy = f[lang];
  const format = FORMATS["9x16"];
  const words = voice?.words.length ? voice.words : null;
  const t = reelTiming(words ? words[words.length - 1]!.endMs : undefined);
  const capWords = words ?? silentWords(copy.onScreen, HOOK);
  return (
    <Stage lang={lang}>
      <Sequence durationInFrames={HOOK}>
        <HookScene text={copy.hook} format={format} />
      </Sequence>
      {copy.beats.map((text, i) => (
        <Sequence key={i} from={t.cuts[i]} durationInFrames={t.beat} premountFor={FPS}>
          <BeatScene
            media={media[i] ?? null}
            text={text}
            step={i + 1}
            pictogram={f.visuals.pictogram}
            illustration={f.visuals.illustration}
            format={format}
            durationInFrames={t.beat}
          />
        </Sequence>
      ))}
      <Sequence from={t.endAt} premountFor={FPS}>
        <EndCard cta={endLine(copy)} format={format} />
      </Sequence>
      <Sequence durationInFrames={t.endAt - 4}>
        <Captions words={capWords} bottom={format.safe.bottom + 24} scale={1.15} />
      </Sequence>
      {voice ? <Audio src={staticFile(voice.src)} /> : null}
      {music ? (
        <Audio
          src={staticFile(music)}
          loop
          volume={(frame) =>
            bedVolume(frame, t.total, words ? msToFrames(words[words.length - 1]!.endMs) : t.endAt)
          }
        />
      ) : null}
      <CutSweeps cuts={t.cuts} />
    </Stage>
  );
}

/** FeatureStory — 9:16, three frames × 5 s: hook, the three beats over one device, the end card. */
export function FeatureStory({ feature, lang, media = [] }: FeatureProps) {
  const f = byKey(feature);
  const copy = f[lang];
  const format = FORMATS["9x16"];
  const { safe } = format;
  const F = 5 * FPS;
  const m = media.find((x) => x) ?? null;
  return (
    <Stage lang={lang}>
      <MusicBed />
      <Sequence durationInFrames={F}>
        <HookScene text={copy.hook} format={format} pattern="lanes" />
      </Sequence>
      <Sequence from={F} durationInFrames={F} premountFor={FPS}>
        <AbsoluteFill>
          <Pattern kind="tick-rows" opacity={0.6} drift={10} />
          <AbsoluteFill style={{ paddingTop: safe.top, paddingInline: safe.inline, gap: 18 }}>
            {copy.beats.map((b, i) => (
              <FeatureCallout
                key={i}
                text={b}
                step={i + 1}
                pictogram={f.visuals.pictogram}
                start={6 + i * 24}
                size={0.78}
              />
            ))}
          </AbsoluteFill>
          <AbsoluteFill
            style={{
              top: safe.top + 500,
              height: "auto",
              bottom: m ? 0 : safe.bottom,
              alignItems: "center",
              justifyContent: m ? "flex-start" : "center",
              gap: 16,
            }}
          >
            {m ? (
              <>
                <SampleTag start={8} />
                <DeviceFrame
                  device={m.device}
                  media={m}
                  scale={m.device === "phone" ? 0.8 : 0.56}
                  start={4}
                  durationInFrames={F}
                />
              </>
            ) : (
              <NoScreen
                illustration={f.visuals.illustration}
                pictogram={f.visuals.pictogram}
                size={640}
                start={8}
              />
            )}
          </AbsoluteFill>
        </AbsoluteFill>
      </Sequence>
      <Sequence from={2 * F} premountFor={FPS}>
        <EndCard cta={endLine(copy)} format={format} />
      </Sequence>
      <CutSweeps cuts={[F, 2 * F]} />
    </Stage>
  );
}

/** Small brand footer for stills: lockup at the reading start, the page index at the end. */
function StillFooter({ index, total }: { index?: number; total?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <Lockup height={40} />
      {index !== undefined ? (
        <span
          dir="ltr"
          style={{
            fontFamily: FONT.display,
            fontWeight: 800,
            fontStyle: "italic",
            fontSize: 34,
            color: C.muted,
          }}
        >
          <span style={{ color: C.foreground }}>{String(index).padStart(2, "0")}</span> /{" "}
          {String(total).padStart(2, "0")}
        </span>
      ) : null}
    </div>
  );
}

const LANDED = -60; // stills render frame 0: start every entrance well before it so the frame shows the settled state

/** FeatureCarousel — one 4:5 slide (`slide` 1–5): title, body, a device on slides 1–4, the trial CTA on 5. */
export function FeatureCarousel({
  feature,
  lang,
  media = [],
  slideMedia = media,
  slide = 1,
}: FeatureProps) {
  const f = byKey(feature);
  const s = f[lang].carousel[slide - 1]!;
  const format = FORMATS["4x5"];
  const { safe, width } = format;
  const last = slide === 5;
  const m = slideMedia[slide - 1] ?? null;
  return (
    <Stage lang={lang}>
      <Pattern kind={slide % 2 ? "slash-field" : "lanes"} fade="bottom" opacity={0.8} />
      <AbsoluteFill
        style={{ padding: safe.inline, paddingTop: safe.top, paddingBottom: safe.bottom }}
      >
        <div style={{ display: "grid", gap: 28 }}>
          <KineticHeadline
            text={s.title}
            width={(width - safe.inline * 2) * 0.86}
            maxSize={128}
            maxChars={13}
            start={LANDED}
          />
          <p style={{ ...bodyType(lang, 38, 400), color: C.muted, margin: 0, maxWidth: "26ch" }}>
            {s.body}
          </p>
        </div>
        {/* The band between copy and footer; a device is cropped by it, the footer rule makes the crop deliberate. */}
        <div
          style={{
            position: "relative",
            flex: 1,
            marginInline: -safe.inline,
            marginTop: 40,
            // Crop at the footer rule only: the tilted device rises a little above the band's top edge.
            clipPath: "inset(-200px 0 0 0)",
          }}
        >
          {last ? (
            <div
              style={{
                position: "absolute",
                inset: 0,
                paddingInline: safe.inline,
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                paddingBottom: 40,
              }}
            >
              <CarouselCta lang={lang} />
              {f.visuals.illustration ? (
                <Img
                  src={staticFile(`brand/illustrations/${f.visuals.illustration}-dark.svg`)}
                  style={{ width: 420 }}
                />
              ) : null}
            </div>
          ) : m ? (
            <div
              style={{
                position: "absolute",
                top: 8,
                // The laptop bleeds past the right edge in EN; mirrored to the left in AR it reads as clipped, so AR centres it.
                insetInlineEnd: m.device === "phone" ? safe.inline + 40 : lang === "ar" ? 35 : -110,
              }}
            >
              <DeviceFrame
                device={m.device}
                media={m}
                scale={m.device === "phone" ? 0.9 : 0.6}
                start={LANDED}
                durationInFrames={1}
                tilt={8}
              />
            </div>
          ) : (
            <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
              <NoScreen
                illustration={f.visuals.illustration}
                pictogram={f.visuals.pictogram}
                size={520}
                start={LANDED}
              />
            </div>
          )}
        </div>
        <div
          style={{ borderTop: `1px solid ${C.border}`, paddingTop: 28, display: "grid", gap: 12 }}
        >
          {m ? <SampleTag start={LANDED} /> : null}
          <StillFooter index={slide} total={5} />
        </div>
      </AbsoluteFill>
    </Stage>
  );
}

function CarouselCta({ lang }: { lang: Lang }) {
  const s = STRINGS[lang];
  return (
    <div style={{ display: "grid", justifyItems: "start", gap: 24 }}>
      <CtaButton size={34}>{s.trialCta}</CtaButton>
      <span style={{ ...bodyType(lang, 32, 600) }}>{s.trialTerms}</span>
      <bdi dir="ltr" style={{ fontFamily: FONT.body, fontSize: 32, color: C.muted }}>
        {LAUNCH.url}
      </bdi>
    </div>
  );
}

/** FeaturePost — 1:1 still: the hook, one device, the lockup. */
export function FeaturePost({ feature, lang, media = [] }: FeatureProps) {
  const f = byKey(feature);
  const format = FORMATS["1x1"];
  const { safe, width } = format;
  const m = media.find((x) => x?.device === "phone") ?? media.find((x) => x) ?? null;
  const phone = m?.device === "phone";
  return (
    <Stage lang={lang}>
      <Pattern kind="slash-field" opacity={0.9} />
      <AbsoluteFill style={{ padding: safe.inline, justifyContent: "space-between" }}>
        <KineticHeadline
          text={f[lang].hook}
          width={(width - safe.inline * 2) * (phone ? 0.5 : 0.9)}
          maxSize={m && !phone ? 108 : 124}
          maxChars={phone ? 10 : m ? 16 : 14}
          maxLines={m && !phone ? 4 : 5}
          start={LANDED}
          accentLast
        />
        <div style={{ display: "grid", gap: 18 }}>
          {m ? <SampleTag start={LANDED} /> : null}
          <PostFooter lang={lang} />
        </div>
      </AbsoluteFill>
      {/* A phone stands beside the headline; a laptop is wider than half the square, so it sits under the
          headline in the corner opposite the footer and bleeds off the edge. */}
      {m ? (
        <div
          style={
            phone
              ? { position: "absolute", insetInlineEnd: safe.inline, top: safe.inline * 1.4 }
              : { position: "absolute", insetInlineEnd: -150, bottom: safe.inline }
          }
        >
          <DeviceFrame
            device={m.device}
            media={m}
            scale={phone ? 0.98 : 0.44}
            start={LANDED}
            durationInFrames={1}
            tilt={8}
          />
        </div>
      ) : null}
    </Stage>
  );
}

function PostFooter({ lang }: { lang: Lang }) {
  const s = STRINGS[lang];
  return (
    <div style={{ display: "grid", gap: 26, justifyItems: "start", position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <SpeedBar width={12} height={40} />
        <span style={{ ...bodyType(lang, 32, 600) }}>{s.trialTerms}</span>
      </div>
      <Lockup height={44} />
    </div>
  );
}
