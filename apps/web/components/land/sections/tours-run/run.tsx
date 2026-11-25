/**
 * What the Pay, Finance, Coaching, app and Messaging boards (canvas-v21-4) draw beyond the
 * capability template: the hero with the product's lockup, chips or store tiles, the split with a
 * chip, a titled problem box, a fine note or a tray of live rows, the card fee by plan, full-width
 * rows under hairlines, and the closing band whose actions keep their own styles. Built on the
 * template's own parts and classes (`../modules/parts`, styles/land/modules.css), so the pages read
 * as one family. Server components; every word comes from the section.
 *
 * Motion (PAGE-TYPES 8 and 13), through the kit's attributes only: the hero's marker sweeps and its
 * screen wipes in, then loops one live moment (styles/land/tours-run.css writes each screen's
 * moment as `.axl .<board class>` rules); chips, store tiles, the tray's rows and the list rise 60
 * ms apart; the card fees roll; the closing band's speed bars sweep. Every one shows its settled
 * end state without JavaScript or with reduced motion.
 */
import { Check, Clock } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import type {
  Cta as CtaLink,
  RunClosingSection,
  RunFeesSection,
  RunHeroSection,
  RunListSection,
  RunRow,
  RunSplitSection,
  RunStore,
  SectionBase,
  ShipStatus,
  SiteSettingsDoc,
} from "@/lib/marketing/content";
import { inReviewWord } from "@/lib/marketing/status-words";
import type { Locale } from "@/lib/i18n/locale";

import { Icon } from "../../brand/icon";
import { Bars, Eyebrow, More, Section, Status } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { FamilyLockup } from "../../kit/family";
import { Roll, WipeBars, motion } from "../../kit/motion";
import { Photo } from "../../kit/photo";
import { SmartLink } from "../../util/smart-link";
import { ANCHOR_CLASS, CheckList, Guides, Label, MarkTitle, Pic } from "../modules/parts";
import type { SectionProps } from "../types";

const TONE: Record<string, string> = { default: "", muted: "alt", night: "dark ld-band" };

type PhoneWords = { phoneTitle?: string; phoneLede?: string };

/** A chip in the page's words, or nothing for a shipped part. */
function Chip({ status, settings }: { status?: ShipStatus; settings: SiteSettingsDoc }) {
  if (!status || status === "shipped") return null;
  return <Status kind={status}>{settings.land.status[status]}</Status>;
}

/** Words with the shorter version the phone board uses below 768 px. */
function Words({ text, phone, className }: { text?: string; phone?: string; className: string }) {
  if (!text) return null;
  if (!phone) return <p className={className}>{text}</p>;
  return (
    <>
      <p className={cn(className, "max-md:hidden")}>{text}</p>
      <p className={cn(className, "md:hidden")}>{phone}</p>
    </>
  );
}

function H2({ section }: { section: SectionBase & PhoneWords }) {
  if (!section.title) return null;
  const id = section.anchor ?? section._key;
  const title = <MarkTitle mark={section.titleMark} title={section.title} />;
  return (
    <h2 className="ld-h2" id={`${id}-heading`}>
      {section.phoneTitle ? (
        <>
          <span className="max-md:hidden">{title}</span>
          <span className="md:hidden">
            <MarkTitle mark={section.titleMark} title={section.phoneTitle} />
          </span>
        </>
      ) : (
        title
      )}
    </h2>
  );
}

/** The template's frame: anchor offset under the header and the product bar, tone; named by its title or, without one, its eyebrow. */
const BAND = {
  head: false,
  kind: `mod-sec ${ANCHOR_CLASS}`,
  ownHead: true,
  wrapKind: "relative",
} as const;

/** Label and title on the start side, the lede on the far side (the boards' head in halves). */
function Head({ section, after }: { section: SectionBase & PhoneWords; after?: ReactNode }) {
  return (
    <header className="mod-head is-split run-head">
      <div className="flex flex-col gap-4">
        {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
        <H2 section={section} />
      </div>
      {section.lede || after ? (
        <div className="flex flex-col gap-4">
          <Words className="mod-lede text-muted" phone={section.phoneLede} text={section.lede} />
          {after}
        </div>
      ) : null}
    </header>
  );
}

/* --------------------------------------------------------------------------------- stores */

/**
 * The Google Play tile is the Android app, which is in review (owner, 25 Nov 2026): whatever the
 * document's chip says ("Coming" in the dataset until the next import), it reads "In review" and
 * is never a link. Matched on the store's name in the page's words (`labels.store.googlePlay`).
 */
function StoreTile({
  store,
  settings,
  locale,
}: {
  store: RunStore;
  settings: SiteSettingsDoc;
  locale: Locale;
}) {
  const review = store.store === settings.labels.store.googlePlay;
  const inner = (
    <>
      <small className="run-store-p">{store.platform}</small>
      <span className="run-store-n">{store.store}</span>
      {review ? (
        <Status kind="review">{inReviewWord(settings.land.status.review, locale)}</Status>
      ) : (
        <Chip settings={settings} status={store.status} />
      )}
    </>
  );
  if (!store.href || review) return <span className="run-store">{inner}</span>;
  return (
    <SmartLink
      aria-label={store.label}
      className="run-store is-link hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[0.98] active:bg-surface-tertiary motion-reduce:active:scale-100"
      href={store.href}
      icon={false}
    >
      {inner}
    </SmartLink>
  );
}

function Stores({
  stores,
  settings,
  locale,
  className,
}: {
  stores?: RunStore[];
  settings: SiteSettingsDoc;
  locale: Locale;
  className?: string;
}) {
  if (!stores?.length) return null;
  return (
    <div className={cn("run-stores", className)} {...motion("stagger")}>
      {stores.map((s) => (
        <StoreTile key={s.store} locale={locale} settings={settings} store={s} />
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------------------------- hero */

export function RunHero({ section, site }: SectionProps<RunHeroSection>) {
  const id = section.anchor ?? section._key;
  const split = section.layout === "split";
  const scene = (
    <div
      className={cn("mod-hero-scene", split && "is-split")}
      {...motion("wipe", "live")}
      style={
        {
          "--wipe-bg": "var(--background)",
          "--live-dur": "5000ms",
          ...(!split && section.sceneHeight
            ? { "--mod-scene-ratio": `1200 / ${section.sceneHeight}` }
            : {}),
        } as CSSProperties
      }
    >
      <div className={cn(section.phoneShot && "max-md:hidden")}>
        <Pic priority shot={section.shot} sizes="(max-width: 1279px) 94vw, 1200px" />
      </div>
      {section.phoneShot ? (
        <div className="md:hidden">
          <Pic priority shot={section.phoneShot} sizes="94vw" />
        </div>
      ) : null}
      <WipeBars />
    </div>
  );
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("mod-hero run-hero", split ? "is-split" : "is-center")}
      id={id}
    >
      <div className={cn("ld-wrap", split && "mod-hero-grid")}>
        <div className="mod-hero-t" {...motion("mark")}>
          {section.lockup && section.lockupLabel ? (
            <span className="run-lockup">
              <FamilyLockup
                form="stacked"
                label={section.lockupLabel}
                locale={site.locale}
                product={section.lockup}
                size={30}
              />
            </span>
          ) : section.eyebrow ? (
            split ? (
              <Label note={section.eyebrowNote}>{section.eyebrow}</Label>
            ) : (
              <Eyebrow>{section.eyebrow}</Eyebrow>
            )
          ) : null}
          <h1 className="mod-h1" id={`${id}-heading`}>
            <MarkTitle mark={section.titleMark} look={section.markStyle} title={section.title} />
          </h1>
          <Words className="ld-lead text-muted" phone={section.phoneBody} text={section.body} />
          {section.ctas?.length ? (
            <Actions className={split ? undefined : "justify-center"}>
              {section.ctas.map((c, i) => (
                <Cta
                  key={c.href + c.label}
                  href={c.href}
                  size="lg"
                  variant={
                    c.variant === "tertiary"
                      ? "ghost"
                      : (c.variant ?? (i ? "secondary" : "primary"))
                  }
                >
                  {c.label}
                </Cta>
              ))}
            </Actions>
          ) : null}
          {section.chips?.length ? (
            <ul className={cn("run-chips", !split && "justify-center")} {...motion("stagger")}>
              {section.chips.map((c) => (
                <li key={c} className="ld-chip">
                  {c}
                </li>
              ))}
            </ul>
          ) : null}
          <Stores
            className={split ? undefined : "justify-center"}
            locale={site.locale}
            settings={site.settings}
            stores={section.stores}
          />
          {section.note ? <p className="ld-fine">{section.note}</p> : null}
        </div>
        {split ? scene : null}
      </div>
      {split ? null : <div className="ld-wrap">{scene}</div>}
    </section>
  );
}

/* ---------------------------------------------------------------------------------- split */

/** One live row in a split's tray: a tick, an icon, a staff photo or drawn avatars; words; a chip. */
function Row({ row, site }: { row: RunRow; site: SectionProps<RunSplitSection>["site"] }) {
  let lead: ReactNode;
  if (row.photo)
    lead = (
      <span className="run-row-pic">
        <Photo
          alt={row.photoName ?? ""}
          id={row.photo}
          locale={site.locale}
          ratio="1 / 1"
          sizes="40px"
        />
      </span>
    );
  else if (row.avatars?.length)
    lead = (
      <span className="run-row-avs">
        {row.avatars.map((a) => (
          <Image
            key={a}
            alt=""
            height={32}
            src={`/shots/tours-run/avatars/${a}.svg`}
            unoptimized
            width={32}
          />
        ))}
      </span>
    );
  else if (row.icon) lead = <Icon className="run-row-i" name={row.icon} />;
  else lead = <Check aria-hidden="true" className="run-row-i" />;
  return (
    <li className="run-row">
      {lead}
      <span className="run-row-t">
        <b>{row.title}</b>
        {row.body ? <small>{row.body}</small> : null}
      </span>
      {row.tag ? <span className="run-row-tag">{row.tag}</span> : null}
      <Chip settings={site.settings} status={row.status} />
    </li>
  );
}

export function RunSplit({ section, site }: SectionProps<RunSplitSection>) {
  const id = section.anchor ?? section._key;
  const rows = section.rows?.length ? section.rows : null;
  const bleed = !rows && (section.scene ?? "bleed") === "bleed" && !section.card;
  const words = (
    <div className="mod-split-t">
      {section.eyebrow || section.status ? (
        <div className="flex flex-col items-start gap-2.5">
          {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
          <Chip settings={site.settings} status={section.status} />
        </div>
      ) : null}
      <H2 section={section} />
      {section.quote ? (
        section.quoteStyle === "quote" ? (
          <blockquote className="mod-quote">{section.quote}</blockquote>
        ) : (
          <p className="mod-pain run-pain">
            {section.quoteTitle ? <b>{section.quoteTitle} </b> : null}
            {section.quote}
          </p>
        )
      ) : null}
      <Words className="ld-lead text-muted" phone={section.phoneLede} text={section.lede} />
      <Words className="mod-p run-body" phone={section.phoneBody} text={section.body} />
      {section.points?.length ? (
        <ul className="mod-points">
          {section.points.map((p) => (
            <li key={p.title}>
              {p.icon ? <Icon className="mod-point-i" name={p.icon} /> : <span />}
              <span className="flex flex-col gap-1">
                <b>{p.title}</b>
                <span className="text-muted">{p.body}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {section.checks?.length ? (
        <CheckList items={section.checks.map((text) => ({ text }))} settings={site.settings} />
      ) : null}
      {section.note ? (
        <p className="run-note">
          <span>{section.note}</span>
          <Chip settings={site.settings} status={section.noteStatus} />
        </p>
      ) : null}
      {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
    </div>
  );
  const scene = rows ? (
    <ul className="run-rows" {...motion("stagger", "live")}>
      {rows.map((r) => (
        <Row key={r.title} row={r} site={site} />
      ))}
    </ul>
  ) : section.shot ? (
    <div
      className={cn("mod-split-s", bleed ? "is-bleed" : "is-tray")}
      {...motion("wipe", "live")}
      style={
        {
          "--wipe-bg": "var(--surface-secondary)",
          "--live-dur": "5000ms",
          ...(section.sceneWidth && !bleed ? { maxWidth: section.sceneWidth } : {}),
        } as CSSProperties
      }
    >
      <div className={cn(section.phoneShot && "max-md:hidden")}>
        <Pic shot={section.shot} sizes="(max-width: 767px) 100vw, 820px" />
      </div>
      {section.phoneShot ? (
        <div className="md:hidden">
          <Pic shot={section.phoneShot} sizes="100vw" />
        </div>
      ) : null}
      <WipeBars />
    </div>
  ) : null;
  return (
    <section
      aria-label={section.title ? undefined : section.eyebrow}
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec mod-sec mod-split run-split",
        ANCHOR_CLASS,
        TONE[section.tone ?? "default"],
        bleed && "is-bleed",
        rows && "has-rows",
      )}
      id={id}
    >
      {section.guides ? <Guides split /> : null}
      <div className={cn("ld-wrap mod-split-g relative", section.flip && "is-flip")}>
        {words}
        {scene}
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------- fees */

export function RunFees({ section }: SectionProps<RunFeesSection>) {
  return (
    <Section {...BAND} label={section.eyebrow} section={section}>
      <Head section={section} />
      <dl className="run-fees">
        {section.items.map((it, i) => (
          <div key={it.label}>
            <dt className="run-fee-k">{it.label}</dt>
            <dd className="run-fee-v">
              <Roll delay={i * 60} value={it.value} />
            </dd>
            <dd className="run-fee-d">{it.body}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/* ----------------------------------------------------------------------------------- list */

export function RunList({ section, site }: SectionProps<RunListSection>) {
  return (
    <Section {...BAND} label={section.eyebrow} section={section}>
      <Head section={section} />
      <Stores
        className="run-stores-list"
        locale={site.locale}
        settings={site.settings}
        stores={section.stores}
      />
      <ul className="run-list" {...motion("stagger", "live")}>
        {section.items.map((it) => {
          const coming = it.status && it.status !== "shipped";
          return (
            <li key={it.text}>
              {coming ? (
                <Clock aria-hidden="true" className="run-list-i" />
              ) : (
                <Check aria-hidden="true" className="run-list-i" />
              )}
              <span className="flex-1">{it.text}</span>
              <Chip settings={site.settings} status={it.status} />
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/* -------------------------------------------------------------------------------- closing */

/** A closing action's look: lime only where the document says `primary`. */
const LOOK: Record<NonNullable<CtaLink["variant"]>, "primary" | "secondary" | "ghost"> = {
  primary: "primary",
  secondary: "secondary",
  tertiary: "ghost",
};

/**
 * The template's light closing band (`moduleClosing`, kit LandCtaBand) with each action's own
 * variant, so a page whose one lime action sits elsewhere (the app: "Download the app") keeps the
 * band's demo as a secondary button. Same classes as the template (styles/land/modules.css).
 */
export function RunClosing({ section }: SectionProps<RunClosingSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="mod-cta"
      data-ld-lime-slab=""
      id={id}
      {...motion("wipe", "mark")}
      style={{ "--wipe-bg": "var(--volt)" } as CSSProperties}
    >
      <Bars className="mod-cta-bars max-md:hidden" size="sm" />
      <div className="ld-wrap mod-cta-grid">
        <div className="flex flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <h2 className="ld-h1" id={`${id}-heading`}>
            <MarkTitle look="slab" mark={section.titleMark} title={section.title} />
          </h2>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <div className="mod-cta-act">
          <Cta
            block
            href={section.primary.href}
            size="lg"
            variant={LOOK[section.primary.variant ?? "primary"]}
          >
            {section.primary.label}
          </Cta>
          {section.secondary ? (
            <Cta
              block
              href={section.secondary.href}
              size="lg"
              variant={LOOK[section.secondary.variant ?? "secondary"]}
            >
              {section.secondary.label}
            </Cta>
          ) : null}
          {section.fine ? <p className="ld-fine">{section.fine}</p> : null}
        </div>
      </div>
      <WipeBars />
    </section>
  );
}
