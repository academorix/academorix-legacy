/**
 * The `/product` overview (LandProductOverview boards), under the generic hero:
 *
 * - `platformSays`: three statements in display type, each over a hairline.
 * - `platformGroup`: one group of capabilities: numbered label, the pain as the title, a lede on
 *   the far side, then a grid of cards, each a link to the capability's home page.
 * - `platformChecklist`: rows of short points (what follows launch, what is built in everywhere).
 *
 * Every band is a `pf-sec`: a hairline above it and the page's two guide lines down the sides of
 * the content column (styles/land/platform.css). Server components.
 */
import {
  ArrowUpFromSquare,
  Book,
  Calendar,
  Check,
  Clock,
  Code,
  Comment,
  CreditCard,
  Cup,
  Database,
  Display,
  Eye,
  Factory,
  Globe,
  Heart,
  LayoutCellsLarge,
  LayoutSideContent,
  Layers,
  Lock,
  MapPin,
  Megaphone,
  NodesDown,
  Palette,
  PersonPlus,
  Persons,
  PlugConnection,
  Power,
  Puzzle,
  Receipt,
  SealCheck,
  Shield,
  ShieldCheck,
  Smartphone,
  SquareDashed,
  Stopwatch,
  Tag,
  Target,
  TriangleExclamation,
  Video,
  Wallet,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, ReactNode, SVGProps } from "react";

import type {
  PlatformCard,
  PlatformChecklistSection,
  PlatformChip,
  PlatformGroupSection,
  PlatformIcon,
  PlatformSaysSection,
} from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { MoreLabel, Status } from "../../kit/base";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/** The tile glyph of each icon key (`ai` is drawn by the brand AI mark, below). */
const GLYPH: Record<Exclude<PlatformIcon, "ai">, Glyph> = {
  calendar: Calendar,
  display: Display,
  personPlus: PersonPlus,
  dashboard: LayoutCellsLarge,
  upload: ArrowUpFromSquare,
  power: Power,
  card: CreditCard,
  book: Book,
  payroll: Wallet,
  plug: PlugConnection,
  tag: Tag,
  receipt: Receipt,
  shieldCheck: ShieldCheck,
  heart: Heart,
  lock: Lock,
  eye: Eye,
  warning: TriangleExclamation,
  personCheck: Persons,
  sealCheck: SealCheck,
  comment: Comment,
  shield: Shield,
  target: Target,
  board: LayoutSideContent,
  cup: Cup,
  video: Video,
  watch: Stopwatch,
  phone: Smartphone,
  globe: Globe,
  megaphone: Megaphone,
  palette: Palette,
  persons: Persons,
  pin: MapPin,
  tree: NodesDown,
  apps: SquareDashed,
  code: Code,
  database: Database,
  landmark: Factory,
};

function Tile({ icon }: { icon: PlatformIcon }) {
  if (icon === "ai") {
    return (
      <span aria-hidden="true" className="ld-picto pf-picto">
        <Icon name="sparkles" />
      </span>
    );
  }
  const G = GLYPH[icon];
  return (
    <span aria-hidden="true" className="ld-picto pf-picto">
      <G />
    </span>
  );
}

/** A chip as the board draws it: always an icon and a word. */
function Chip({ chip }: { chip: PlatformChip }) {
  if (chip.kind === "coming" || chip.kind === "beta") {
    return <Status kind={chip.kind}>{chip.label}</Status>;
  }
  const G = chip.kind === "plan" ? Layers : Puzzle;
  return (
    <span className="ld-st">
      <G aria-hidden="true" />
      {chip.label}
    </span>
  );
}

/** The band every overview section sits in. */
function Band({
  id,
  label,
  tight,
  className,
  children,
}: {
  id: string;
  label?: string;
  tight?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      aria-labelledby={label ? undefined : `${id}-heading`}
      className={cn("ld-sec pf-sec", tight && "tight", className)}
      id={id}
    >
      <div className="ld-wrap">{children}</div>
    </section>
  );
}

/** The numbered label over a group's title ("01 · Run the academy"), behind the lime slash. */
function Label({ children }: { children: ReactNode }) {
  return <p className="pf-label">{children}</p>;
}

/** The head of a band: label and title on the reading-start side, the lede on the far side. */
function SplitHead({
  id,
  eyebrow,
  title,
  lede,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  lede?: string;
}) {
  return (
    <header className="pf-split">
      <div className="flex min-w-0 flex-col items-start gap-4">
        {eyebrow ? <Label>{eyebrow}</Label> : null}
        <h2 className="ld-h2" id={`${id}-heading`}>
          {title}
        </h2>
      </div>
      {lede ? <p className="pf-lead">{lede}</p> : null}
    </header>
  );
}

/* ------------------------------------------------------------------------------- statements */

export function PlatformSays({ section }: SectionProps<PlatformSaysSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Band id={id} label={section.title ?? section.items.map((i) => i.title).join(", ")} tight>
      <ul className="pf-says">
        {section.items.map((s) => (
          <li key={s._key ?? s.title}>
            <b>{s.title}</b>
            <span>{s.body}</span>
          </li>
        ))}
      </ul>
    </Band>
  );
}

/* ----------------------------------------------------------------------------------- groups */

function Card({ card, more }: { card: PlatformCard; more: string }) {
  return (
    <li className="contents">
      <SmartLink className="ld-feat pf-card" href={card.href} icon={false}>
        <span className="pf-top">
          <Tile icon={card.icon} />
          {card.chip ? <Chip chip={card.chip} /> : null}
        </span>
        <h3 className="pf-t">{card.title}</h3>
        <p className="pf-p">{card.body}</p>
        <MoreLabel className="pf-more">{more}</MoreLabel>
      </SmartLink>
    </li>
  );
}

export function PlatformGroup({ section }: SectionProps<PlatformGroupSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Band id={id}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <ul className="pf-grid">
        {section.cards.map((c) => (
          <Card key={c._key ?? c.title} card={c} more={section.moreLabel} />
        ))}
      </ul>
    </Band>
  );
}

/* -------------------------------------------------------------------------------- checklist */

export function PlatformChecklist({ section }: SectionProps<PlatformChecklistSection>) {
  const id = section.anchor ?? section._key;
  const Mark = section.mark === "coming" ? Clock : Check;
  return (
    <Band id={id}>
      {section.lede ? (
        <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      ) : (
        <header className="ld-head">
          {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
          <h2 className="ld-h2" id={`${id}-heading`}>
            {section.title}
          </h2>
        </header>
      )}
      <div>
        {section.groups.map((g) => (
          <div key={g._key ?? g.title} className="pf-checks">
            <h3>{g.title}</h3>
            <ul>
              {g.items.map((item) => (
                <li key={item}>
                  <Mark
                    aria-hidden="true"
                    className={cn(section.mark === "coming" && "pf-clock")}
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Band>
  );
}
