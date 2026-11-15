import type { SiteContactSectionV2 } from "@academorix/domain";
import type { ReactNode } from "react";

import { httpsUrl, joinParts } from "@/lib/site-url";
import { SECTIONS } from "@/lib/strings/sections";
import { OUTBOUND_REL } from "@/lib/v2-view";

import { gridCols, Head } from "../authored/head";
import { Directions } from "../authored/links";
import { FallbackLine, langOf, shownIn } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic, type IconName } from "../icons";
import { Section } from "../kit";

/*
 * The academy's contact details (canvas SiteContact, the block beside the branches; SiteSectionsText).
 * One card per way to reach it: call, email, visit (the written address with "Get directions", a
 * plain link to a map search) and follow (its own public profiles). Phone numbers and addresses on
 * the web stay left to right in Arabic. The enquiry form on the board is not built: sending a
 * question needs an endpoint the backend does not have yet.
 */
export function ContactSection({
  s,
  ctx,
  first,
}: {
  s: SiteContactSectionV2;
  ctx: SiteCtx;
  first: boolean;
}) {
  const words = SECTIONS[ctx.locale];
  const country = s.country ? regionName(s.country, ctx) : "";
  const address = joinParts(
    [t(ctx, s.address), t(ctx, s.city), t(ctx, s.region), s.postalCode ?? "", country],
    ctx.locale,
  );
  // The address in the language its first part is shown in (all parts fall back together).
  const addressLang = shownIn(ctx, s.address) ? langOf(ctx, s.address) : langOf(ctx, s.city);
  const social = (s.social ?? []).flatMap((u) => httpsUrl(u) ?? []);
  const phone = s.phone?.trim();
  const email = s.email?.trim();

  const cards: ReactNode[] = [];
  if (phone)
    cards.push(
      <Card icon="phone" key="phone" title={words.call}>
        <a className="st-link" dir="ltr" href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>
          {phone}
        </a>
      </Card>,
    );
  if (email)
    cards.push(
      <Card icon="mail" key="email" title={words.email}>
        <a className="st-link st-break" dir="ltr" href={`mailto:${email}`} lang="en">
          {email}
        </a>
      </Card>,
    );
  if (address)
    cards.push(
      <Card icon="pin" key="visit" title={words.visit}>
        <p className="st-small" {...addressLang}>
          {address}
        </p>
        <Directions address={address} ctx={ctx} place={t(ctx, s.address) || address} />
      </Card>,
    );
  if (social.length)
    cards.push(
      <Card icon="globe" key="follow" title={words.follow}>
        <ul className="st-contact-links">
          {social.map((u) => (
            <li key={u}>
              <a className="st-link" dir="ltr" href={u} rel={`${OUTBOUND_REL} me`} target="_blank">
                {u.replace(/^https:\/\/(www\.)?/i, "").replace(/\/$/, "")}
                <Ic name="ext" size={16} />
                <span className="sr"> {ctx.v2.newTab}</span>
              </a>
            </li>
          ))}
        </ul>
      </Card>,
    );
  if (cards.length === 0 && !t(ctx, s.title)) return null;
  return (
    <Section ctx={ctx} s={s}>
      <FallbackLine ctx={ctx} s={s} />
      <Head ctx={ctx} first={first} title={s.title} />
      {cards.length ? <ul className={`st-grid ${gridCols(cards.length)}`}>{cards}</ul> : null}
    </Section>
  );
}

function Card({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="st-card st-contact">
      <span className="st-pict">
        <Ic name={icon} />
      </span>
      <h3 className="st-h4">{title}</h3>
      {children}
    </li>
  );
}

/** "AE" → "United Arab Emirates", in the visited language; the code itself if unknown. */
function regionName(code: string, ctx: SiteCtx): string {
  try {
    return new Intl.DisplayNames([ctx.locale], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
