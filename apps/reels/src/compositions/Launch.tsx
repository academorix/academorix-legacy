/**
 * Figentra file contract:
 * Purpose: the launch pieces — LaunchFilm (60 s, 16:9 and 9:16), Teaser ("2 Nov", 9:16), the Countdown story (9:16) and
 *          the Pricing still (4:5) — driven by content/launch.json, the feature files and the fixed campaign strings.
 * Scope: apps/reels compositions.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Audio } from "@remotion/media";
import { AbsoluteFill, type CalculateMetadataFunction, Sequence, staticFile } from "remotion";
import { FORMATS, type FormatId } from "../brand/formats";
import { Lockup, Pattern } from "../brand/marks";
import { FPS } from "../brand/motion";
import { bodyType, C, type Lang, Stage } from "../brand/theme";
import { Countdown as CountdownNumber, FeatureCallout, PricingCard } from "../components/Callouts";
import { Anim, EndCard, TitleCard } from "../components/Cards";
import { KineticHeadline } from "../components/KineticHeadline";
import { LogoReveal } from "../components/LogoReveal";
import { MusicBed } from "../components/MusicBed";
import { CutSweeps } from "../components/Sweep";
import {
  type BeatMedia,
  FEATURES,
  LAUNCH_CONTENT,
  resolveFilmVoice,
  resolveMedia,
} from "../content/load";
import { STRINGS } from "../content/strings";
import { BeatScene } from "./scenes";

export type LaunchProps = {
  lang: Lang;
  format: FormatId;
  heroMedia?: (BeatMedia | null)[];
  /** Voice clip per film section (scripts/voice.mjs `film`), keyed like FILM_AT. */
  filmVoice?: Record<string, string>;
};

/** LaunchFilm timeline (frames @30, 60 s). */
const T = {
  logo: 0, // LogoReveal 0–100 (3314 ms); its own exit sweep hands over at ~89
  problem: 89,
  doors: 420,
  heroes: 840,
  heroLen: 165,
  close: 1500,
  cta: 1620,
  total: 1800,
} as const;

/** Where each film voice section starts; scripts/voice.mjs FILM_SECTIONS says which script lines it reads. */
const FILM_AT: Record<string, number> = {
  problem: T.problem,
  doors: T.doors,
  hero1: T.heroes,
  hero2: T.heroes + T.heroLen,
  hero3: T.heroes + 2 * T.heroLen,
  hero4: T.heroes + 3 * T.heroLen,
  close: T.close, // runs on through the end card
};

export const launchMetadata: CalculateMetadataFunction<LaunchProps> = async ({
  props,
  abortSignal,
}) => {
  const heroMedia = await resolveMedia(LAUNCH_CONTENT.heroClips, props.lang, 4, abortSignal);
  const filmVoice = await resolveFilmVoice(props.lang, Object.keys(FILM_AT), abortSignal);
  return { props: { ...props, heroMedia, filmVoice } };
};

/** LaunchFilm — logo reveal → the problem → five doors → four hero features → trial CTA. */
export function LaunchFilm({ lang, format: formatId, heroMedia = [], filmVoice = {} }: LaunchProps) {
  const format = FORMATS[formatId];
  const c = LAUNCH_CONTENT[lang];
  const wide = formatId === "16x9";
  const { safe, width } = format;
  const pLen = Math.floor((T.doors - T.problem) / c.problem.length);
  const problemCuts = c.problem.map((_, i) => T.problem + i * pLen).slice(1);
  const heroCuts = [1, 2, 3].map((i) => T.heroes + i * T.heroLen);
  return (
    <Stage lang={lang}>
      {c.problem.map((line, i) => (
        <Sequence key={i} from={T.problem + i * pLen} durationInFrames={pLen} premountFor={FPS}>
          <AbsoluteFill>
            <Pattern kind="tick-rows" opacity={0.5} drift={8} />
            <AbsoluteFill
              style={{
                padding: safe.inline,
                paddingTop: safe.top,
                paddingBottom: safe.bottom,
                justifyContent: "center",
              }}
            >
              <KineticHeadline
                text={line}
                width={(width - safe.inline * 2) * (wide ? 0.7 : 0.88)}
                maxSize={wide ? 190 : 170}
                maxChars={wide ? 16 : 11}
                start={2}
              />
            </AbsoluteFill>
          </AbsoluteFill>
        </Sequence>
      ))}

      <Sequence from={T.doors} durationInFrames={T.heroes - T.doors} premountFor={FPS}>
        <Doors lang={lang} formatId={formatId} />
      </Sequence>

      {[0, 1, 2, 3].map((i) => {
        const id = LAUNCH_CONTENT.heroes[i]!;
        const f = FEATURES.find((x) => x.id === id);
        if (!f) return null;
        return (
          <Sequence
            key={i}
            from={T.heroes + i * T.heroLen}
            durationInFrames={T.heroLen}
            premountFor={FPS}
          >
            <BeatScene
              media={heroMedia[i] ?? null}
              text={c.heroLines[i]!}
              pictogram={f.visuals.pictogram}
              illustration={f.visuals.illustration}
              format={format}
              durationInFrames={T.heroLen}
              pattern={i % 2 ? "lanes" : "tick-rows"}
            />
          </Sequence>
        );
      })}

      <Sequence from={T.close} durationInFrames={T.cta - T.close} premountFor={FPS}>
        <TitleCard title={c.close} format={format} />
      </Sequence>
      <Sequence from={T.cta} premountFor={FPS}>
        <EndCard cta={c.cta} format={format} />
      </Sequence>

      <Sequence durationInFrames={110}>
        <LogoReveal
          symbolSize={wide ? 360 : 300}
          lockupHeight={wide ? 141 : 86}
          transparentAfterExit
        />
      </Sequence>
      <CutSweeps cuts={[...problemCuts, T.doors, T.heroes, ...heroCuts, T.close, T.cta]} />
      {Object.entries(filmVoice).map(([section, src]) => (
        <Sequence key={section} from={FILM_AT[section]! + 6}>
          <Audio src={staticFile(src)} />
        </Sequence>
      ))}
      <MusicBed level={Object.keys(filmVoice).length ? 0.25 : 1} />
    </Stage>
  );
}

/** Five doors: the title, then five pictogram cards arriving one by one. */
function Doors({ lang, formatId }: { lang: Lang; formatId: FormatId }) {
  const format = FORMATS[formatId];
  const c = LAUNCH_CONTENT[lang];
  const wide = formatId === "16x9";
  const { safe, width } = format;
  return (
    <AbsoluteFill>
      <Pattern kind="programme-field" opacity={0.5} drift={6} />
      <AbsoluteFill
        style={{
          padding: safe.inline,
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          flexDirection: wide ? "row" : "column",
          alignItems: wide ? "center" : "stretch",
          justifyContent: wide ? "space-between" : "center",
          gap: wide ? 80 : 56,
        }}
      >
        <KineticHeadline
          text={c.doorsTitle}
          width={wide ? width * 0.42 : (width - safe.inline * 2) * 0.9}
          maxSize={wide ? 150 : 130}
          maxChars={wide ? 12 : 13}
          start={2}
        />
        <div style={{ display: "grid", gap: wide ? 20 : 18, flex: wide ? "0 0 44%" : undefined }}>
          {c.doors.map((d, i) => (
            <FeatureCallout
              key={i}
              text={`${d.title} · ${d.body}`}
              step={i + 1}
              pictogram={d.pictogram}
              start={30 + i * 36}
              size={wide ? 0.82 : 0.8}
              maxWidth={2000}
            />
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** Teaser — 9:16, 8 s: the logo reveal on a pattern, then "2 Nov" and the line. */
export function Teaser({ lang }: { lang: Lang }) {
  const format = FORMATS["9x16"];
  const s = STRINGS[lang];
  const { safe, width } = format;
  return (
    <Stage lang={lang}>
      <MusicBed />
      <Pattern kind="slash-field" drift={30} />
      <Sequence from={89} premountFor={FPS}>
        <AbsoluteFill
          style={{
            paddingTop: safe.top,
            paddingBottom: safe.bottom,
            paddingInline: safe.inline,
            justifyContent: "space-between",
          }}
        >
          <Anim start={4}>
            <Lockup height={52} />
          </Anim>
          <div style={{ display: "grid", gap: 40 }}>
            <KineticHeadline
              text={s.launchDateShort}
              width={width - safe.inline * 2}
              maxSize={330}
              maxChars={8}
              start={6}
              accentLast
              bar={false}
            />
            <Anim start={6} delay={10}>
              <p style={{ ...bodyType(lang, 46, 500), margin: 0, maxWidth: "20ch" }}>
                {s.comingSoon}
              </p>
            </Anim>
          </div>
          <Anim start={6} delay={18}>
            <span style={{ ...bodyType(lang, 36, 600), color: C.muted }}>{s.launchDate}</span>
          </Anim>
        </AbsoluteFill>
      </Sequence>
      <Sequence durationInFrames={110}>
        <LogoReveal symbolSize={300} lockupHeight={86} background="transparent" />
      </Sequence>
    </Stage>
  );
}

/** Countdown story — 9:16, 6 s: the day number swaps in behind a sweep, then the date and the offer. */
export function CountdownStory({ lang, days }: { lang: Lang; days: number }) {
  const format = FORMATS["9x16"];
  const s = STRINGS[lang];
  const { safe } = format;
  return (
    <Stage lang={lang}>
      <MusicBed />
      <Pattern kind="lanes" opacity={0.7} drift={14} fade="bottom" />
      <AbsoluteFill
        style={{
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          paddingInline: safe.inline,
          justifyContent: "space-between",
        }}
      >
        <Anim start={0}>
          <Lockup height={52} />
        </Anim>
        <div style={{ display: "grid", gap: 36 }}>
          <CountdownNumber days={days} previous={days + 1} start={14} size={560} />
          <Anim start={26}>
            <span style={{ ...bodyType(lang, 48, 600) }}>{s.daysToGo(days)}</span>
          </Anim>
        </div>
        <Anim start={34} style={{ display: "grid", gap: 10 }}>
          <span style={{ ...bodyType(lang, 38, 600) }}>{s.launchDate}</span>
          <span style={{ ...bodyType(lang, 34, 500), color: C.muted }}>{s.trialTerms}</span>
        </Anim>
      </AbsoluteFill>
    </Stage>
  );
}

/** Pricing — 4:5 still: three plans, Pro highlighted with the founding offer. */
export function PricingStill({ lang }: { lang: Lang }) {
  const format = FORMATS["4x5"];
  const s = STRINGS[lang];
  const { safe, width } = format;
  return (
    <Stage lang={lang}>
      <Pattern kind="tick-rows" opacity={0.5} />
      <AbsoluteFill
        style={{
          padding: safe.inline,
          paddingTop: safe.top,
          paddingBottom: safe.bottom,
          gap: 26,
          justifyContent: "space-between",
        }}
      >
        <KineticHeadline
          text={s.trialTerms}
          width={(width - safe.inline * 2) * 0.9}
          maxSize={110}
          maxChars={16}
          start={-60}
        />
        <div style={{ display: "grid", gap: 18 }}>
          <PricingCard plan="pro" highlight founding start={-60} scale={0.92} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
            <PricingCard plan="starter" start={-60} scale={0.72} />
            <PricingCard plan="business" start={-60} scale={0.72} />
          </div>
        </div>
        <Lockup height={40} />
      </AbsoluteFill>
    </Stage>
  );
}
