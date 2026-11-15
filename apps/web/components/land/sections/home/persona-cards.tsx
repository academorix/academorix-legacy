import { ArrowRight, Check } from "@gravity-ui/icons";
import Image from "next/image";

import type { PersonaCard, PersonaCardsSection } from "@/lib/marketing/content";
import { PHOTOS, type PhotoId } from "@/lib/marketing/photos";

import { Checks, MoreLabel, Section } from "../../kit/base";
import { Photo } from "../../kit/photo";
import { Shot } from "../../kit/shot";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";

/** The verified mark on a staff member's official photo. */
function Verified() {
  return (
    <span aria-hidden="true" className="hp-vf">
      <Check />
    </span>
  );
}

/** A face: staff show their official photo with the verified mark, families and athletes their drawn character. */
function Face({ card, size }: { card: PersonaCard; size: number }) {
  const meta = card.photo && card.photo in PHOTOS ? PHOTOS[card.photo as PhotoId] : null;
  if (meta) {
    return (
      <span className="hp-face" style={{ width: size, height: size }}>
        <Image
          alt=""
          height={size * 2}
          sizes={`${size}px`}
          src={meta.src}
          style={{ objectPosition: meta.focus ?? "50% 30%" }}
          width={size * 2}
        />
        <Verified />
      </span>
    );
  }
  if (!card.avatar) return null;
  return (
    <span className="hp-face" style={{ width: size, height: size }}>
      <Image unoptimized alt="" height={size} src={card.avatar} width={size} />
    </span>
  );
}

/** Role, the surface chip and the name. */
function Who({ card, h }: { card: PersonaCard; h: "h3" | "h4" }) {
  const Tag = h;
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <span className="ld-label">{card.role}</span>
        {card.surface ? <span className="hp-chip">{card.surface}</span> : null}
      </span>
      <Tag className={h === "h3" ? "ld-h3" : "ld-h4"}>{card.name}</Tag>
    </span>
  );
}

/**
 * `personaCards` — who it is for (board LandPersonasRich): the owner's large card with the console,
 * three app cards each with the phone that person sees, and a row of small cards. Every card is one
 * link to that person's page; the screens inside the frames are pictures. Generic: the home and
 * the solutions index both use it.
 */
export function PersonaCards({ section, site }: SectionProps<PersonaCardsSection>) {
  const { lead, apps, more } = section;
  const words = site.settings.land.status;
  return (
    <Section section={section}>
      <div className="flex flex-col gap-5">
        <SmartLink
          className="hp-card hp-lead hover:shadow-(--overlay-shadow) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={lead.href}
          icon={false}
        >
          <span className="hp-lead-text">
            {lead.photo ? (
              <span className="hp-portrait">
                <Photo
                  alt=""
                  id={lead.photo}
                  locale={site.locale}
                  ratio="4 / 3"
                  sizes="(max-width: 899px) 92vw, 340px"
                />
                {section.officialPhoto ? (
                  <span className="hp-official">
                    <span aria-hidden="true" className="hp-vf static">
                      <Check />
                    </span>
                    {section.officialPhoto}
                  </span>
                ) : null}
              </span>
            ) : null}
            <Who card={lead} h="h3" />
            {lead.points?.length ? <Checks items={lead.points} /> : null}
            {lead.linkLabel ? (
              <MoreLabel className="mt-auto text-[14px]">{lead.linkLabel}</MoreLabel>
            ) : null}
          </span>
          {lead.shot ? (
            <span className="hp-lead-shot">
              <Shot
                caption={false}
                shot={lead.shot}
                sizes="(max-width: 899px) 92vw, 720px"
                words={words}
              />
            </span>
          ) : null}
        </SmartLink>
        <ul className="hp-apps">
          {apps.map((card) => (
            <li key={card.href} className="contents">
              <SmartLink
                className="hp-card hp-app hover:shadow-(--overlay-shadow) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={card.href}
                icon={false}
              >
                <span className="hp-app-text">
                  <span className="flex items-center gap-3">
                    <Face card={card} size={56} />
                    <Who card={card} h="h3" />
                  </span>
                  {card.points?.length ? <Checks items={card.points} /> : null}
                  {card.linkLabel ? (
                    <MoreLabel className="mt-auto text-[14px]">{card.linkLabel}</MoreLabel>
                  ) : null}
                </span>
                {card.shot ? (
                  <span className="hp-app-shot">
                    <Shot caption={false} shot={card.shot} sizes="270px" words={words} />
                  </span>
                ) : null}
              </SmartLink>
            </li>
          ))}
        </ul>
        {more?.length ? (
          <ul className="hp-more">
            {more.map((card) => (
              <li key={card.href} className="contents">
                <SmartLink
                  className="hp-card hp-small hover:shadow-(--overlay-shadow) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  href={card.href}
                  icon={false}
                >
                  <Face card={card} size={48} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="ld-label">{card.role}</span>
                    <span className="ld-h4">{card.name}</span>
                    {card.line ? <span className="ld-small text-muted">{card.line}</span> : null}
                  </span>
                  <ArrowRight aria-hidden="true" className="hp-arrow rtl:-scale-x-100" />
                </SmartLink>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Section>
  );
}
