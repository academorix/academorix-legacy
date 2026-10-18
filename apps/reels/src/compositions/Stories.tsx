/**
 * Figentra file contract:
 * Purpose: the text-only pieces — StoryFrame (one 9:16 story frame, 5 s), TeaserReel (9:16, 10 s, one line per 2 s)
 *          and TextPost (4:5 / 1:1 still) — driven by teaser.json, countdown.json and launch-day.json. Stickers (link,
 *          poll, countdown) are added in the app when posting, so the lower safe band stays clear for them.
 * Scope: apps/reels compositions.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { AbsoluteFill, Sequence } from "remotion";
import { FORMATS } from "../brand/formats";
import { Lockup, Pattern, Pictogram } from "../brand/marks";
import { FPS } from "../brand/motion";
import { bodyType, C, type Lang, Stage, useLang } from "../brand/theme";
import { Anim, SpeedBar } from "../components/Cards";
import { KineticHeadline } from "../components/KineticHeadline";
import { MusicBed } from "../components/MusicBed";
import { CutSweeps } from "../components/Sweep";
import { FEATURES, STORY_SETS, TEASER_REEL, TEXT_POSTS } from "../content/load";

/** Lines longer than this read as a paragraph (Barlow / Tajawal), not display type. */
const DISPLAY_MAX = 40;

/** A long line as body type; on Night, `numbers` sets its figures in volt (the kit's "volt on the number only"). */
function Paragraph({ text, numbers, start }: { text: string; numbers: boolean; start: number }) {
  const { lang } = useLang();
  const parts = numbers ? text.split(/(\d[\d/.,]*)/) : [text];
  return (
    <Anim start={start} style={{ display: "flex", gap: 28, alignItems: "flex-start" }}>
      <SpeedBar width={18} height={64} style={{ marginTop: 14 }} />
      <p style={{ ...bodyType(lang, 66, 700), lineHeight: 1.3, margin: 0 }}>
        {parts.map((p, i) => (
          <span key={i} style={i % 2 ? { color: C.volt } : undefined}>
            {p}
          </span>
        ))}
      </p>
    </Anim>
  );
}

/** One story frame: lockup at the top of the safe area, the line, and (countdown frame 2) the 12 teaser pictograms. */
export function StoryFrame({ set, n, lang }: { set: string; n: number; lang: Lang }) {
  const frame = STORY_SETS[set]![lang][n - 1]!;
  const note = frame.note ?? "";
  const paper = /paper/.test(note);
  const format = FORMATS["9x16"];
  const { safe, width } = format;
  const inner = width - safe.inline * 2;
  const long = frame.onScreen.length > DISPLAY_MAX;
  return (
    <Stage lang={lang} theme={paper ? "light" : "dark"}>
      <MusicBed />
      <Pattern kind={paper ? "tick-rows" : "lanes"} opacity={0.6} drift={12} fade="bottom" />
      <AbsoluteFill
        style={{
          paddingTop: safe.top + 120,
          paddingBottom: safe.bottom,
          paddingInline: safe.inline,
          justifyContent: "center",
        }}
      >
        <Anim
          start={0}
          style={{ position: "absolute", top: safe.top, insetInlineStart: safe.inline }}
        >
          <Lockup height={52} />
        </Anim>
        <div style={{ display: "grid", gap: 64 }}>
          {long ? (
            <Paragraph text={frame.onScreen} numbers={!paper && /volt/.test(note)} start={6} />
          ) : (
            <KineticHeadline
              text={frame.onScreen}
              width={inner * 0.92}
              maxSize={190}
              maxChars={lang === "ar" ? 14 : 12}
              start={6}
              accentLast={!paper}
            />
          )}
          {/grid/.test(note) ? <PictogramGrid start={18} /> : null}
        </div>
      </AbsoluteFill>
    </Stage>
  );
}

/** The twelve teaser features as their pictograms (countdown "12 days. 12 features."). */
function PictogramGrid({ start }: { start: number }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 20 }}>
      {FEATURES.map((f, i) => (
        <Anim key={f.id} start={start} delay={i * 2}>
          <div
            style={{
              aspectRatio: "1",
              display: "grid",
              placeItems: "center",
              background: C.surface,
              borderRadius: 6,
            }}
          >
            {f.visuals.pictogram ? <Pictogram name={f.visuals.pictogram} size={84} /> : null}
          </div>
        </Anim>
      ))}
    </div>
  );
}

const LINE = 2 * FPS;

/** Teaser reel — 9:16, 10 s: one kinetic line every 2 s behind a sweep; the last (the date) holds with the lockup. */
export function TeaserReel({ lang }: { lang: Lang }) {
  const lines = TEASER_REEL[lang];
  const format = FORMATS["9x16"];
  const { safe, width } = format;
  const cuts = lines.map((_, i) => i * LINE).slice(1);
  return (
    <Stage lang={lang}>
      <MusicBed />
      <Pattern kind="slash-field" drift={30} />
      {lines.map((text, i) => {
        const last = i === lines.length - 1;
        return (
          <Sequence key={i} from={i * LINE} durationInFrames={last ? undefined : LINE}>
            <AbsoluteFill
              style={{
                paddingTop: safe.top,
                paddingBottom: safe.bottom,
                paddingInline: safe.inline,
                justifyContent: "space-between",
              }}
            >
              {last ? (
                <Anim start={4}>
                  <Lockup height={52} />
                </Anim>
              ) : (
                <span />
              )}
              <KineticHeadline
                text={text}
                width={width - safe.inline * 2}
                maxSize={last ? 330 : 200}
                maxChars={last ? 8 : 12}
                start={2}
                accentLast={last}
                bar={!last}
              />
              <span />
            </AbsoluteFill>
          </Sequence>
        );
      })}
      <CutSweeps cuts={cuts} />
    </Stage>
  );
}

/** Text post — still: the first line as the headline, the second (the date / the news) large in volt, the lockup. */
export function TextPost({ post, lang }: { post: string; lang: Lang }) {
  const p = TEXT_POSTS[post]!;
  const [a, b] = p[lang]!;
  const format = FORMATS[p.format];
  const { safe, width } = format;
  const inner = width - safe.inline * 2;
  return (
    <Stage lang={lang}>
      <Pattern kind="slash-field" opacity={0.9} />
      <AbsoluteFill style={{ padding: safe.inline, justifyContent: "space-between" }}>
        <Lockup height={48} />
        <div style={{ display: "grid", gap: 40 }}>
          <KineticHeadline
            text={a!}
            width={inner * 0.9}
            maxSize={b ? 110 : 160}
            maxChars={lang === "ar" ? 16 : 14}
            start={-60}
          />
          {b ? (
            <KineticHeadline
              text={b}
              width={inner}
              maxSize={p.format === "1x1" ? 150 : 260}
              maxChars={lang === "ar" ? 18 : 16}
              start={-60}
              bar={false}
              color={C.volt}
            />
          ) : null}
        </div>
      </AbsoluteFill>
    </Stage>
  );
}
