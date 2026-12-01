/**
 * The shell every add-on hero shares (the board's `.am-id`, `.am-capsule`, the crumb, the status
 * and the one action): the back link, the add-on's identity (its tile, its name, the Add-on chip
 * and, when it is not on sale, the Coming chip), the headline, the one-line promise, the price
 * capsule and the action row, plus the page navigation that takes the header's place on scroll.
 *
 * A page's own hero draws what is its own (the fan of payslips, the re-skinning stage, the typed
 * address) as `children` and its stage as `bg`, and keeps this shell for the rest, so all sixteen
 * heroes carry the same words in the same places while each looks like itself (PAGE-TYPES 19).
 *
 *   <AddOnHeroShell section={section} site={site} slug="payroll-wps" bg={…ticks…}>
 *     {visual}                       // the page's own picture, placed by its own CSS
 *   </AddOnHeroShell>
 *
 * Words come from the section (the document); the price capsule from the price book through the
 * document. Live: the action is the page's one lime action (Book a demo), the header's outline.
 * Coming: no price action; "Tell me when it is ready" opens the notify dialog.
 */
import { ChevronLeft } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { AoHeroBase, IconKey } from "@/src/constants/marketing/content";

import { Chip, More, Picto, Status } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { SiteLink } from "#components/land/kit/link";
import { Roll } from "#components/land/kit/motion";
import type { SiteContext } from "#components/land/sections/types";
import { AoMarked } from "./marked";
import { AddOnNotify } from "./notify";
import { AddOnSubnav } from "./subnav";

/** The tile icon of each add-on (decorative; the name beside it carries the meaning). */
const TILE: Record<string, IconKey> = {
  "own-domain": "globe",
  "white-label": "layers",
  "email-sender": "mail",
  "whatsapp-number": "comments",
  "sms-sender": "phone",
  "store-app": "phone",
  "video-analysis": "video",
  "payroll-wps": "card",
  "e-signatures": "file",
  "developer-api": "code",
  "live-streaming": "pulse",
  "ads-connector": "megaphone",
  "background-check": "shield",
  "showcase-studio": "medal",
  shop: "tag",
  workforce: "checklist",
};
export const tileIcon = (slug: string): IconKey => TILE[slug] ?? "layers";

export function AddOnHeroShell({
  section,
  site,
  bg,
  children,
  heading,
  className,
}: {
  section: AoHeroBase;
  site: SiteContext;
  /** The page's stage behind the words (decorative). */
  bg?: ReactNode;
  /** The page's own picture. */
  children?: ReactNode;
  /** The page's own rendering of the headline (the same words, split or laid out its own way). */
  heading?: ReactNode;
  className?: string;
}) {
  const s = section;
  const coming = s.status === "coming";
  const id = `ao-${s.slug}-h`;
  const words = site.settings.land.status;
  return (
    <section
      aria-labelledby={id}
      className={cn("ao-hero", `ao-${s.slug}-hero`, className)}
      data-motion="mark"
      id="overview"
    >
      {bg ? (
        <div aria-hidden="true" className="ao-hero-bg">
          {bg}
        </div>
      ) : null}
      <div className="ld-wrap ao-hero-in">
        <SiteLink className="ao-crumb" href={s.back.href}>
          {/* rtl-physical: mirrored with rtl:-scale-x-100 */}
          <ChevronLeft aria-hidden="true" className="rtl:-scale-x-100" />
          {s.back.label}
        </SiteLink>
        <div className="ao-hero-copy">
          <div className="ao-id">
            <Picto className="ao-id-tile" icon={tileIcon(s.slug)} size="lg" />
            <div className="ao-id-words">
              <div className="ao-id-row">
                <b className="ao-id-name">{s.name}</b>
                <Chip>{s.chip}</Chip>
                {coming ? <Status kind="coming">{words.coming}</Status> : null}
              </div>
              <small className="ao-id-built">{s.built}</small>
            </div>
          </div>
          <h1 className="ld-hero-t ao-h1" id={id}>
            {heading ?? <AoMarked mark={s.titleMark} title={s.title} />}
          </h1>
          <p className="ld-lead text-muted ao-lead">{s.body}</p>
        </div>
        <div className="ao-cap">
          <div className="ao-cap-p">
            <span className="ao-cap-big">
              {/* A price is one left-to-right run in every language: "AED 79.00", code first
                  (PAGE-TYPES 25), and its digits roll. A word lead ("Included", "Price shown at
                  checkout") is plain text in the page's own direction: it wraps and never rolls. */}
              {/\d/.test(s.capsule.lead) ? (
                <bdi dir="ltr">
                  <Roll value={s.capsule.lead} />
                </bdi>
              ) : (
                s.capsule.lead
              )}
            </span>
            {s.capsule.leadNote ? <p className="ao-cap-l">{s.capsule.leadNote}</p> : null}
          </div>
          {s.capsule.lines.length || (coming && s.comingNote) ? (
            <div className="ao-cap-f">
              {s.capsule.lines.map((l) => (
                <p className="ao-cap-l" key={l}>
                  {l}
                </p>
              ))}
              {coming && s.comingNote ? (
                <p className="ao-cap-l ao-cap-coming">{s.comingNote}</p>
              ) : null}
            </div>
          ) : null}
          <div className="ao-cap-a" data-ao-action="">
            {coming && s.notify ? (
              <AddOnNotify server={site.settings.forms.common.server} words={s.notify} />
            ) : s.action ? (
              <Cta href={s.action.href} size="lg">
                {s.action.label}
              </Cta>
            ) : null}
            <More href={s.all.href}>{s.all.label}</More>
          </div>
        </div>
      </div>
      {children}
      <AddOnSubnav
        action={!coming && s.action ? { label: s.action.label, href: s.action.href } : undefined}
        notifyLabel={coming ? s.notify?.button : undefined}
        words={s.subnav}
      />
    </section>
  );
}
