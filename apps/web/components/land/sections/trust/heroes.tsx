/**
 * The heroes of the trust area (canvas v43, 15 Nov), each its own page's subject (PAGE-TYPES
 * section 1 and 4): the trust centre's scene of who reads the data and who helps run it
 * (`trustHero`, board LandSecurity), the layers a request passes through beside the access log
 * (`securityHero`, board LandSecurityPage) and the map with the UAE lit (`residencyHero`, board
 * LandDataResidency). Light, no slanted lime panel. Server components.
 */
import { Check, CircleCheck } from "@gravity-ui/icons";
import { dataRegion, defaultDataRegion } from "@/lib/marketing/residency";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import { LOCALE_META } from "@/lib/i18n/locale";

import type {
  Cta as CtaRef,
  ResidencyHeroSection,
  SecurityHeroSection,
  TrustHeroSection,
} from "@/lib/marketing/content";

import { Bars, Cap, Eyebrow, More, Picto, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Lift } from "../../kit/frames";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { Flag, isFlagCode } from "./flag";
import { ResidencyHeroMap } from "./hero-map";
import { HOME_MS, LATE_MS, PLACE_MS, arcArrive, delay } from "./map-motion";
import { SceneLines, scenePath } from "./map-drawing";
import { ProviderName } from "./provider-name";

/** A document action's variant as a button: the page's lime one, an outline, or a quiet one. */
const variantOf = (c: CtaRef, i: number) =>
  c.variant === "tertiary"
    ? "ghost"
    : c.variant === "secondary"
      ? "secondary"
      : c.variant === "primary"
        ? "primary"
        : i
          ? "secondary"
          : "primary";

/** The label with its audience: "Security · For IT, procurement and data protection officers". */
function Label({ eyebrow, audience }: { eyebrow?: string; audience?: string }) {
  if (!eyebrow && !audience) return null;
  return (
    <p className="tr-label">
      {eyebrow ? <b>{eyebrow}</b> : null}
      {eyebrow && audience ? <span aria-hidden="true">·</span> : null}
      {audience}
    </p>
  );
}

/** A display title whose marked words take the mark colour (the boards' `em`). */
function EmTitle({ id, title, mark }: { id: string; title: string; mark?: string }) {
  const at = mark ? title.indexOf(mark) : -1;
  return (
    <h1 className="ld-display tr-h1" id={`${id}-heading`}>
      {at < 0 || !mark ? (
        title
      ) : (
        <>
          {title.slice(0, at)}
          <em>{mark}</em>
          {title.slice(at + mark.length)}
        </>
      )}
    </h1>
  );
}

/** The head of the security and residency heroes: words on the start side, lead and actions on the end side. */
function SplitHero({
  id,
  eyebrow,
  audience,
  title,
  mark,
  body,
  ctas,
}: {
  id: string;
  eyebrow?: string;
  audience?: string;
  title: string;
  mark?: string;
  body: string;
  ctas?: CtaRef[];
}) {
  return (
    <div className="tr-hsplit">
      <div className="flex min-w-0 flex-col items-start gap-6">
        <Label audience={audience} eyebrow={eyebrow} />
        <EmTitle id={id} mark={mark} title={title} />
      </div>
      <div className="flex min-w-0 flex-col items-start gap-6">
        <p className="ld-lead text-muted">{body}</p>
        {ctas?.length ? (
          <Actions>
            {ctas.map((c, i) => (
              <Cta key={c.href + c.label} href={c.href} size="lg" variant={variantOf(c, i)}>
                {c.label}
              </Cta>
            ))}
          </Actions>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------- /security */

/** `securityHero` — the layers a request passes through, beside the cropped access log. */
export function SecurityHero({ section, site }: SectionProps<SecurityHeroSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="tr-hero tr-guides" id={id}>
      <Bars className="abs end-34 top-22 max-[899px]:hidden" size="sm" />
      <div className="ld-wrap flex flex-col gap-14 max-md:gap-10">
        <SplitHero
          audience={section.audience}
          body={section.body}
          ctas={section.ctas}
          eyebrow={section.eyebrow}
          id={id}
          mark={section.titleMark}
          title={section.title}
        />
        <div className="tr-scene">
          <ol aria-label={section.layersLabel} className="tr-stack">
            {section.layers.map((l, i) => (
              <li key={l.title} className="tr-ly">
                <span aria-hidden="true" className="tr-ly-n">
                  {i + 1}
                </span>
                <b>{l.title}</b>
                <span className="tr-ly-d">{l.body}</span>
                {l.chips?.length ? (
                  <span className="tr-ly-c">
                    {l.chips.map((c) =>
                      c.tone === "ok" ? (
                        <Status key={c.text} kind="ok">
                          {c.text}
                        </Status>
                      ) : (
                        <span key={c.text} className={cn("ld-st", c.tone === "warn" && "warn")}>
                          {c.text}
                        </span>
                      ),
                    )}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
          <figure className="tr-logw">
            <Shot
              priority
              caption={false}
              flush="b"
              shot={section.shot}
              sizes="(max-width: 899px) 92vw, 560px"
              tray
              words={site.settings.land.status}
            />
            {section.lift ? (
              <Lift className="tr-logw-lift">
                <b>{section.lift.title}</b>
                <span>{section.lift.body}</span>
              </Lift>
            ) : null}
          </figure>
        </div>
        {section.caption ? <Cap>{section.caption}</Cap> : null}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- /trust/data-residency */

/** Where each place sits on the map (235 × 80 units) and its label (per cent of the map, px wide). */
const PIN_GEO: Record<
  string,
  {
    x: number;
    y: number;
    /** The arc's control point, for a processing-only place. */
    c?: readonly [number, number];
    /** A coming region is drawn as a ring at this point instead. */
    ring?: boolean;
    left: number;
    top: number;
    w: number;
  }
> = {
  uae: { x: 179.4, y: 43.7, left: 72.6, top: 63, w: 290 },
  ksa: { x: 170, y: 44, ring: true, left: 44, top: 44, w: 270 },
  "se-ai": { x: 143, y: 8.7, c: [161.2, 16.2], left: 64, top: 4, w: 270 },
  "us-ai": { x: 27, y: 29, c: [103.2, 6.35], left: 14, top: 30, w: 270 },
};

/** Live or coming for a data region of the registry; `undefined` for any other place. */
function regionStatus(key?: string): "live" | "coming" | "planned" | undefined {
  if (!key) return undefined;
  const r = dataRegion(key);
  if (!r) return undefined;
  return r.status === "live" ? "live" : r.status === "planned" ? "planned" : "coming";
}

const flagOf = (key: string | undefined, flag?: string) => {
  const code = ((key ? dataRegion(key)?.country : undefined) ?? flag)?.toUpperCase();
  return isFlagCode(code) ? code : undefined;
};

/** `residencyHero` — the question and its answer, over the map with the UAE lit. */
export function ResidencyHero({ section, site }: SectionProps<ResidencyHeroSection>) {
  const id = section.anchor ?? section._key;
  const dir = LOCALE_META[site.locale].dir;
  const pins = section.map.pins.flatMap((p) => {
    const geo = PIN_GEO[p.key];
    const status = regionStatus(p.key);
    return geo && status !== "planned" ? [{ ...p, geo, status, flag: flagOf(p.key, p.flag) }] : [];
  });
  const home = pins.find((p) => p.status === "live")?.geo ?? PIN_GEO.uae;
  const ring = pins.find((p) => p.status === "coming" && p.geo.ring)?.geo;
  // when each label rises: with its point (the live region, the ring) or as its arc arrives
  const rise = pins.map((p, i) =>
    p.geo.c
      ? arcArrive(pins.slice(0, i).filter((q) => q.geo.c).length)
      : p.status === "live"
        ? HOME_MS + 80
        : PLACE_MS + 80,
  );

  return (
    <section aria-labelledby={`${id}-heading`} className="tr-hero tr-guides pb" id={id}>
      <Bars className="abs end-34 top-10 max-[899px]:hidden" size="sm" />
      <div className="ld-wrap flex flex-col gap-12 max-md:gap-8">
        <SplitHero
          audience={section.audience}
          body={section.body}
          ctas={section.ctas}
          eyebrow={section.eyebrow}
          id={id}
          mark={section.titleMark}
          title={section.title}
        />
        {/* geography: the map and its labels keep their places in every language; each point is a
            button with a popover (hero-map.tsx) */}
        <ResidencyHeroMap
          card={section.map.card}
          dir={dir}
          home={home}
          label={section.map.label}
          points={pins.map((p) => ({
            key: p.key,
            name: p.name,
            kind: p.status === "live" ? "stored" : p.status === "coming" ? "future" : "ai",
            chip: p.chip,
            flag: p.flag,
            happens: p.happens,
            providerRegion: p.providerRegion,
            facts: p.facts,
            x: p.geo.x,
            y: p.geo.y,
            c: p.geo.c,
          }))}
          ring={ring}
        >
          {pins.map((p, i) => (
            <div
              key={p.key}
              aria-hidden="true"
              className={cn("dr-lbl mp-rise", p.status === "live" ? "live" : "soon")}
              dir={dir}
              style={
                {
                  insetInlineStart: `${p.geo.left}%`,
                  top: `${p.geo.top}%`,
                  width: `${p.geo.w}px`,
                  ...delay(rise[i] ?? PLACE_MS),
                } as CSSProperties
              }
            >
              <span className="flex items-center gap-2">
                {p.flag ? <Flag code={p.flag} /> : null}
                <b className="min-w-0 flex-1 text-sm font-semibold">{p.name}</b>
                {p.chip ? (
                  <Status kind={p.status === "live" ? "ok" : "coming"}>{p.chip}</Status>
                ) : null}
              </span>
              <span className="ld-fine text-muted">{p.body}</span>
            </div>
          ))}
          <Lift className="dr-lift mp-rise" style={delay(LATE_MS)}>
            <span className="ld-label" dir={dir}>
              {section.map.lift.label}
            </span>
            <b dir={dir}>{section.map.lift.title}</b>
            <span className="ld-fine text-muted" dir={dir}>
              {section.map.lift.body}
            </span>
          </Lift>
        </ResidencyHeroMap>
        <ul aria-hidden="true" className="dr-legend">
          {section.map.legend.map((l) => {
            const status = regionStatus(l.key);
            const flag = flagOf(l.key, l.flag);
            return (
              <li key={l.name}>
                {flag ? <Flag code={flag} /> : null}
                <b>{l.name}</b>
                {l.chip ? (
                  <Status kind={status === "live" ? "ok" : "coming"}>{l.chip}</Status>
                ) : null}
                {l.body ? <span className="ld-fine text-muted">{l.body}</span> : null}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------------------- /trust */

/** The scene's layout in px (board LandSecurity): three columns, the hub in the middle. */
const SCENE = {
  w: 726,
  h: 498,
  readers: { x: 0, w: 214, top: 30, h: 84, step: 96 },
  hub: { x: 254, w: 190, top: 150, h: 250 },
  helpers: [
    { top: 30, h: 122 },
    { top: 164, h: 112 },
    { top: 288, h: 200 },
  ],
  helpersX: 484,
  helpersW: 242,
} as const;

/** `trustHero` — the page title, and the scene of who reads the data and who helps run it. */
export function TrustHero({ section }: SectionProps<TrustHeroSection>) {
  const id = section.anchor ?? section._key;
  const region = defaultDataRegion();
  const homeFlag = isFlagCode(region.country) ? region.country : null;
  const [button, link] = section.ctas ?? [];
  const scene = section.scene;
  const hubY = SCENE.hub.top + SCENE.hub.h / 2;
  return (
    <section aria-labelledby={`${id}-heading`} className="tr-hx" id={id}>
      <div className="ld-wrap tr-hx-grid">
        <div className="flex min-w-0 flex-col items-start gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title
            as="h1"
            className="tr-hx-h1"
            id={`${id}-heading`}
            mark={section.titleMark}
            size="display"
          >
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {button || link ? (
            <Actions className="items-center">
              {button ? (
                <Cta href={button.href} size="lg" variant={variantOf(button, 1)}>
                  {button.label}
                </Cta>
              ) : null}
              {link ? <More href={link.href}>{link.label}</More> : null}
            </Actions>
          ) : null}
          {section.chips?.length ? (
            <ul className="flex flex-wrap gap-2">
              {section.chips.map((c) => (
                <li key={c.text} className="ld-chip inline-flex items-center gap-1.5">
                  {c.flag && homeFlag ? (
                    <Flag code={homeFlag} />
                  ) : (
                    <Check aria-hidden="true" className="size-3.5 text-mark" />
                  )}
                  {c.text}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {scene ? (
          <div aria-label={scene.label} className="tr-hx-scene" role="img">
            <div aria-hidden="true" className="tr-hx-canvas" dir="ltr">
              <SceneLines
                h={SCENE.h + 12}
                lines={[
                  ...scene.readers.map((_, i) => {
                    const y = SCENE.readers.top + i * SCENE.readers.step + SCENE.readers.h / 2;
                    const d = scenePath(SCENE.hub.x, hubY, SCENE.readers.w, y);
                    return { k: `r${i}`, d, x: SCENE.readers.w, y };
                  }),
                  ...SCENE.helpers.map((g, i) => {
                    const y = g.top + (i === 2 ? 90 : g.h / 2);
                    const d = scenePath(SCENE.hub.x + SCENE.hub.w, hubY, SCENE.helpersX, y);
                    return { k: `h${i}`, d, x: SCENE.helpersX, y, dashed: i === 2 };
                  }),
                ]}
                w={SCENE.w}
              />
              <span className="ld-label tr-hx-col r">{scene.readersLabel}</span>
              <span className="ld-label tr-hx-col h">{scene.helpersLabel}</span>
              {scene.readers.map((r, i) => (
                <div
                  key={r.title}
                  className="tr-hx-card tr-hx-p"
                  style={{ top: SCENE.readers.top + i * SCENE.readers.step }}
                >
                  {r.icon ? <Picto icon={r.icon} size="sm" /> : null}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <b className="ld-small font-semibold">{r.title}</b>
                    <span className="ld-fine text-muted">{r.body}</span>
                  </span>
                </div>
              ))}
              <div className="tr-hx-card tr-hx-hub">
                <span className="flex items-center gap-2">
                  {homeFlag ? <Flag code={homeFlag} /> : null}
                  <b className="ld-small font-semibold">{scene.hub.label}</b>
                </span>
                <b className="tr-hx-big">{scene.hub.title}</b>
                <span className="ld-fine text-muted">{scene.hub.body}</span>
                <span className="flex flex-col items-start gap-1.5">
                  {scene.hub.chips.map((c) => (
                    <span key={c} className="ld-chip inline-flex items-center gap-1.5">
                      <CircleCheck aria-hidden="true" className="size-3.5 text-mark" />
                      {c}
                    </span>
                  ))}
                </span>
              </div>
              {scene.helpers.map((h, i) => {
                const g = SCENE.helpers[i] ?? SCENE.helpers[2];
                const flag = h.flag?.toUpperCase();
                return (
                  <div
                    key={h.title}
                    className={cn("tr-hx-card tr-hx-r", i === 2 && "dash")}
                    style={{ top: g.top, minHeight: g.h }}
                  >
                    <span className="flex items-center gap-2">
                      {isFlagCode(flag) ? <Flag code={flag} /> : null}
                      <b className="ld-small font-semibold">{h.title}</b>
                    </span>
                    {h.providers?.length ? (
                      <span className="flex flex-wrap gap-1.5">
                        {h.providers.map((p) => (
                          <ProviderName key={p} name={p} small />
                        ))}
                      </span>
                    ) : null}
                    <span className="ld-fine text-muted">{h.body}</span>
                  </div>
                );
              })}
            </div>
            {/* below the scene's width: the same cards, stacked, without the lines */}
            <div aria-hidden="true" className="tr-hx-list">
              <span className="ld-label">{scene.readersLabel}</span>
              {scene.readers.map((r) => (
                <div key={r.title} className="tr-hx-card tr-hx-p">
                  {r.icon ? <Picto icon={r.icon} size="sm" /> : null}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <b className="ld-small font-semibold">{r.title}</b>
                    <span className="ld-fine text-muted">{r.body}</span>
                  </span>
                </div>
              ))}
              <div className="tr-hx-card tr-hx-hub">
                <span className="flex items-center gap-2">
                  {homeFlag ? <Flag code={homeFlag} /> : null}
                  <b className="ld-small font-semibold">{scene.hub.label}</b>
                </span>
                <b className="tr-hx-big">{scene.hub.title}</b>
                <span className="ld-fine text-muted">{scene.hub.body}</span>
              </div>
              <span className="ld-label">{scene.helpersLabel}</span>
              {scene.helpers.map((h, i) => {
                const flag = h.flag?.toUpperCase();
                return (
                  <div key={h.title} className={cn("tr-hx-card tr-hx-r", i === 2 && "dash")}>
                    <span className="flex items-center gap-2">
                      {isFlagCode(flag) ? <Flag code={flag} /> : null}
                      <b className="ld-small font-semibold">{h.title}</b>
                    </span>
                    {h.providers?.length ? (
                      <span className="flex flex-wrap gap-1.5">
                        {h.providers.map((p) => (
                          <ProviderName key={p} name={p} small />
                        ))}
                      </span>
                    ) : null}
                    <span className="ld-fine text-muted">{h.body}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
