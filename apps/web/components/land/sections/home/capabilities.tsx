import {
  ArrowUpFromLine,
  Calendar,
  ChartColumn,
  Clock,
  Comment,
  CreditCard,
  Display,
  Eye,
  FileText,
  Globe,
  LayoutCellsLarge,
  Lock,
  MapPin,
  Megaphone,
  NodesDown,
  OfficeBadge,
  PersonPlus,
  PlugConnection,
  Shield,
  Smartphone,
  Star,
  Tag,
  Tray,
} from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import { localePath } from "@/lib/i18n/locale";
import type {
  CapabilityCard,
  CapabilityIcon,
  CapabilityItem,
  CapabilityStatus,
  HomeCapabilitiesSection,
} from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { Cta } from "../../kit/cta";
import { Head, More, Picto, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { CapabilityStrip } from "./capability-strip";

const ICONS: Record<Exclude<CapabilityIcon, "ai">, ComponentType<SVGProps<SVGSVGElement>>> = {
  calendar: Calendar,
  desk: Tray,
  personPlus: PersonPlus,
  shield: Shield,
  badge: OfficeBadge,
  card: CreditCard,
  file: FileText,
  comment: Comment,
  globe: Globe,
  megaphone: Megaphone,
  chart: ChartColumn,
  star: Star,
  display: Display,
  phone: Smartphone,
  pin: MapPin,
  organization: NodesDown,
  plug: PlugConnection,
  tag: Tag,
  upload: ArrowUpFromLine,
  lock: Lock,
  grid: LayoutCellsLarge,
  eye: Eye,
};

/** The glyph of a card or group: a gravity icon, or the AI mark for Academorix AI. */
function Glyph({ icon }: { icon: CapabilityIcon }) {
  if (icon === "ai") return <AiMark className="home-cap-ai" />;
  const I = ICONS[icon];
  return <I aria-hidden="true" />;
}

const CHIP_ICON: Record<CapabilityStatus, ComponentType<SVGProps<SVGSVGElement>>> = {
  coming: Clock,
  addOn: Tag,
  beta: Clock,
};

/** A capability's chip as the board draws it: the outlined chip with its icon and word. */
function Chip({
  status,
  labels,
}: {
  status: CapabilityStatus;
  labels: Record<CapabilityStatus, string>;
}) {
  const I = CHIP_ICON[status];
  return (
    <span className="ld-st coming home-cap-chip">
      <I aria-hidden="true" />
      {labels[status]}
    </span>
  );
}

function Items({
  items,
  labels,
}: {
  items: readonly CapabilityItem[];
  labels: Record<CapabilityStatus, string>;
}) {
  return (
    <ul className="home-cap-list">
      {items.map((item) => (
        <li key={item.text}>
          <span className="home-cap-tx">{item.text}</span>
          {item.status ? <Chip labels={labels} status={item.status} /> : null}
          {item.plan ? <span className="home-cap-plan">{item.plan}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Card({
  card,
  labels,
  locale,
}: {
  card: CapabilityCard;
  labels: Record<CapabilityStatus, string>;
  locale: SectionProps<HomeCapabilitiesSection>["site"]["locale"];
}) {
  return (
    <article className="home-cap-card">
      <Picto>
        <Glyph icon={card.icon} />
      </Picto>
      <h4 className="home-cap-name">{card.title}</h4>
      <p className="home-cap-pain">{card.pain}</p>
      <Items items={card.items} labels={labels} />
      <More className="home-cap-more" href={localePath(card.href, locale)}>
        {card.linkLabel}
      </More>
    </article>
  );
}

/**
 * `homeCapabilities` — every capability, grouped (board LandHomeCapabilities): the head, the strip
 * of groups, each group's head and its cards (the pain, the capabilities with their chips, the link
 * to the capability's home page), then the dark band of the second product.
 */
export function HomeCapabilities({ section, site }: SectionProps<HomeCapabilitiesSection>) {
  const id = section.anchor ?? section._key;
  const labels = section.labels;
  const second = section.second;
  const entries = [
    ...section.groups.map((g) => ({
      anchor: g.anchor,
      title: g.title,
      line: g.line,
      glyph: <Glyph icon={g.icon} />,
    })),
    ...(second
      ? [
          {
            anchor: second.anchor,
            title: second.stripTitle,
            line: second.stripLine,
            glyph: <Glyph icon={second.icon} />,
          },
        ]
      : []),
  ];

  return (
    <>
      <section aria-labelledby={`${id}-heading`} className="ld-sec" id={id}>
        <div className="ld-wrap">
          <Head
            as="h2"
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            lede={section.lede}
            mark={section.titleMark}
            size="h1"
            title={section.title}
          />
          <CapabilityStrip entries={entries} label={section.stripLabel} />
          <div className="home-cap-groups">
            {section.groups.map((group) => (
              <div key={group.anchor} className="home-cap-group" id={group.anchor}>
                <div className="home-cap-gh">
                  <Picto size="lg">
                    <Glyph icon={group.icon} />
                  </Picto>
                  <div className="flex flex-col gap-1">
                    <h3 className="home-cap-gt">{group.title}</h3>
                    <p className="ld-body text-muted">{group.line}</p>
                  </div>
                </div>
                <div className="home-cap-grid">
                  {group.cards.map((card) => (
                    <Card key={card.title} card={card} labels={labels} locale={site.locale} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      {second ? (
        <section
          aria-labelledby={`${second.anchor}-heading`}
          className="ld-sec tight dark ld-band"
          id={second.anchor}
        >
          <div className="ld-wrap home-cap-os">
            <div className="flex flex-col gap-4">
              <p className="ld-eyebrow">
                {second.eyebrow}
                {second.status ? <Chip labels={labels} status={second.status} /> : null}
              </p>
              <Title as="h2" id={`${second.anchor}-heading`} mark={second.titleMark} size="h2">
                {second.title}
              </Title>
              <p className="ld-lead text-muted">{second.lede}</p>
              <span className="ld-actions">
                <Cta href={localePath(second.cta.href, site.locale)} size="lg">
                  {second.cta.label}
                </Cta>
                {second.link ? (
                  <More href={localePath(second.link.href, site.locale)}>{second.link.label}</More>
                ) : null}
              </span>
            </div>
            <Items items={second.items} labels={labels} />
          </div>
        </section>
      ) : null}
    </>
  );
}
