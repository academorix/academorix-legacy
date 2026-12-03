/**
 * The heroes of the trust area (canvas v43, 15 Nov), each its own page's subject (PAGE-TYPES
 * section 1 and 4): the trust centre's scene of who reads the data and who helps run it
 * (`trustHero`, board LandSecurity, redrawn for ACA-2317), the layers a request passes through
 * beside the access log (`securityHero`, board LandSecurityPage) and the map with the UAE lit
 * (`residencyHero`, board LandDataResidency). Light, no slanted lime panel. Server components.
 */
import { Check, CircleCheck } from "@gravity-ui/icons";
import {
  dataRegion,
  defaultDataRegion,
  hostedDataRegion,
} from "@/src/functions/marketing/residency.function";
import { getResidencyView } from "@/src/functions/marketing/residency-status.function";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import { LOCALE_META } from "@/src/functions/i18n/locale.function";

import type {
  Cta as CtaRef,
  ResidencyHeroSection,
  SecurityHeroSection,
  TrustHeroSection,
} from "@/src/constants/marketing/content";

import { Bars, Cap, Eyebrow, More, Picto, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Lift } from "../../kit/frames";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { CountryFlag as Flag, isCountryCode as isFlagCode } from "../../kit/country-flag";
import { HOSTING_PLACES } from "./geo";
import { ResidencyHeroMap } from "./hero-map";
import { HOME_MS, LATE_MS, PLACE_MS, arcArrive, delay } from "./map-motion";
import { ProviderName } from "./provider-name";
import { TrustSceneFigure } from "./scene-motion";
import { splitMark } from "@/src/functions/marketing/mark-split.function";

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
  const m = splitMark(title, mark);
  return (
    <h1 className="ld-display tr-h1" id={`${id}-heading`}>
      {!m ? (
        title
      ) : (
        <>
          {m.before}
          <em>{m.mark}</em>
          {m.after}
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
  // Doha, where academy data is stored (ACA-2543 r4): the home glow and the live label sit here.
  // 11.2 of the site map's 1200 units west of the UAE point (geo.ts `GEO.qa`), 2.2 of these 235.
  qa: { x: 177.2, y: 43.4, left: 71.7, top: 63, w: 290 },
  ksa: { x: 170, y: 44, ring: true, left: 44, top: 44, w: 270 },
  "se-ai": { x: 143, y: 8.7, c: [161.2, 16.2], left: 64, top: 4, w: 270 },
  "us-ai": { x: 27, y: 29, c: [103.2, 6.35], left: 14, top: 30, w: 270 },
};

/**
 * Live or coming for a data region of the registry, or for a hosting place the registry does not
 * list (`HOSTING_PLACES`: Doha, Qatar is live); `undefined` for any other place.
 */
function regionStatus(key?: string): "live" | "coming" | "planned" | undefined {
  if (!key) return undefined;
  const r = dataRegion(key);
  if (!r) return Object.hasOwn(HOSTING_PLACES, key) ? HOSTING_PLACES[key] : undefined;
  return r.status === "live" ? "live" : r.status === "planned" ? "planned" : "coming";
}

const flagOf = (key: string | undefined, flag?: string) => {
  const code = ((key ? dataRegion(key)?.country : undefined) ?? flag)?.toUpperCase();
  return isFlagCode(code) ? code : undefined;
};

/** `residencyHero` — the question and its answer, over the map with Doha, Qatar lit. */
export function ResidencyHero({ section, site }: SectionProps<ResidencyHeroSection>) {
  const id = section.anchor ?? section._key;
  const dir = LOCALE_META[site.locale].dir;
  const pins = section.map.pins.flatMap((p) => {
    const geo = PIN_GEO[p.key];
    const status = regionStatus(p.key);
    return geo && status !== "planned" ? [{ ...p, geo, status, flag: flagOf(p.key, p.flag) }] : [];
  });
  const home = pins.find((p) => p.status === "live")?.geo ?? PIN_GEO.qa;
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

/**
 * `trustHero` (ACA-2317) — the page title as a split head (as /security and /trust/data-residency),
 * then the scene of who reads the data and who helps run it on the full column under it. One DOM for
 * every width: a figure whose caption (screen readers) describes the whole scene, two labelled lists
 * of cards and the hub between them. From 900 px of scene the three columns are joined by lines
 * (`scene-motion.tsx`); below that the cards stand in one column in reading order beside a spine.
 * The cards are buttons: hover, focus or a press lifts one and lights its line. Every word stays
 * visible at rest. The hub's flag is where the data is hosted today (`hosting.country`), read at
 * request time (ACA-3137 wave h3, `getResidencyView`): the running interim place (IT, FR) while the API
 * names one, the registry's place while it answers with the cell's own region, and no flag at all when
 * the API can't be reached (a check mark stands in; never a Gulf flag as where data is).
 */
export async function TrustHero({ section }: SectionProps<TrustHeroSection>) {
  const id = section.anchor ?? section._key;
  const view = await getResidencyView();
  const home = defaultDataRegion();
  const region =
    view.kind === "interim"
      ? (hostedDataRegion(home.id, view.active.key) ?? home)
      : view.kind === "registry"
        ? home
        : null;
  const hosting = region?.hosting?.country.toUpperCase();
  const homeFlag = isFlagCode(hosting) ? hosting : null;
  const [button, link] = section.ctas ?? [];
  const scene = section.scene;
  return (
    <section aria-labelledby={`${id}-heading`} className="tr-hx" id={id}>
      <Bars className="abs end-34 top-10 max-[899px]:hidden" size="sm" />
      <div className="ld-wrap flex flex-col gap-14 max-md:gap-10">
        <div className="tr-hsplit">
          <div className="flex min-w-0 flex-col items-start gap-6">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
              {section.title}
            </Title>
          </div>
          <div className="flex min-w-0 flex-col items-start gap-6">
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
        </div>
        {scene ? (
          <TrustSceneFigure label={scene.label}>
            <div className="tr-hx-col r">
              <span className="ld-label" id={`${id}-readers`}>
                {scene.readersLabel}
              </span>
              <ul aria-labelledby={`${id}-readers`} className="tr-hx-ul">
                {scene.readers.map((r, i) => (
                  <li key={r.title}>
                    <button
                      aria-pressed="false"
                      className="tr-hx-card tr-hx-p"
                      data-k={`r${i}`}
                      type="button"
                    >
                      {r.icon ? <Picto icon={r.icon} size="sm" /> : null}
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <b className="tr-hx-t">{r.title}</b>
                        <span className="tr-hx-b">{r.body}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="tr-hx-hub" data-hub="">
              <span aria-hidden="true" className="tr-hx-halo" />
              <span className="flex items-center gap-2 text-sm font-semibold">
                {homeFlag ? <Flag code={homeFlag} /> : null}
                {scene.hub.label}
              </span>
              <b className="tr-hx-big">{scene.hub.title}</b>
              <span className="tr-hx-b">{scene.hub.body}</span>
              {scene.hub.chips.length ? (
                <ul className="flex flex-wrap gap-2">
                  {scene.hub.chips.map((c) => (
                    <li key={c} className="ld-chip inline-flex items-center gap-1.5">
                      <CircleCheck aria-hidden="true" className="size-3.5 text-mark" />
                      {c}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="tr-hx-col h">
              <span className="ld-label" id={`${id}-helpers`}>
                {scene.helpersLabel}
              </span>
              <ul aria-labelledby={`${id}-helpers`} className="tr-hx-ul">
                {scene.helpers.map((h, i) => {
                  const flag = h.flag?.toUpperCase();
                  // the last helper runs only when the Assistant is on: dashed, card and line
                  const dashed = i === 2;
                  return (
                    <li key={h.title}>
                      <button
                        aria-pressed="false"
                        className={cn("tr-hx-card tr-hx-r", dashed && "dash")}
                        data-dashed={dashed ? "" : undefined}
                        data-k={`h${i}`}
                        type="button"
                      >
                        <span className="flex items-center gap-2">
                          {isFlagCode(flag) ? <Flag code={flag} /> : null}
                          <b className="tr-hx-t">{h.title}</b>
                        </span>
                        {h.providers?.length ? (
                          <span className="flex flex-wrap gap-1.5">
                            {h.providers.map((p) => (
                              <ProviderName key={p} name={p} small />
                            ))}
                          </span>
                        ) : null}
                        <span className="tr-hx-b">{h.body}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </TrustSceneFigure>
        ) : null}
      </div>
    </section>
  );
}
