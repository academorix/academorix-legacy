/**
 * Small parts the `/product` overview's sections share: the glyph tile of a capability, its chip,
 * a value pill, the sample amount formatter and the small product moments a hero tile draws
 * (LandProductOverview, canvas v43). Light, sample data from the invented academy; every word
 * comes from the section's content. Server components.
 *
 * A moment answers a press where it is not inside a link (ui.md "Frames", ACA-2302): `live` swaps its
 * rows, flow, toggles and site button for the working parts of ./moment-live-client, inside the
 * caller's `MomentRegion`. A hero tile is one link, so its moment stays drawn (the tile answers).
 */
import {
  ArrowUpFromSquare,
  Book,
  Calendar,
  Check,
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
  Layers,
  LayoutCellsLarge,
  LayoutSideContent,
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
  ShoppingBag,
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
import type { ComponentType, CSSProperties, SVGProps } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import { formatPrice } from "@/src/constants/marketing/prices/money.constant";
import type {
  PlatformAmount,
  PlatformCard,
  PlatformChip,
  PlatformIcon,
  PlatformLine,
  PlatformMoment,
  PlatformPill,
  PlatformShopItem,
} from "@/src/constants/marketing/content";

import { Icon } from "#components/land/brand/icon";
import { Status } from "#components/land/kit/base";
import { Roll, motion } from "#components/land/kit/motion";
import { Photo } from "#components/land/kit/photo";
import { SmartLink } from "#components/land/util/smart-link";
import { LiveFlow, LiveRows, LiveSite, LiveToggles } from "./moment-live-client";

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
  bag: ShoppingBag,
};

/** A capability's glyph on its pale-lime tile (`small` in the hero's tiles). Decorative. */
export function Tile({ icon, small }: { icon: PlatformIcon; small?: boolean }) {
  const G = icon === "ai" ? null : GLYPH[icon];
  return (
    <span aria-hidden="true" className={cn("ld-picto pf-picto", small && "sm")}>
      {G ? <G /> : <Icon name="sparkles" />}
    </span>
  );
}

/** A chip as the board draws it: always an icon and a word. */
export function Chip({ chip }: { chip: PlatformChip }) {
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

/** A short value: a chip (with its tick when `check`) or quiet words. */
export function Pill({ pill, className }: { pill: PlatformPill; className?: string }) {
  if (pill.tone === "muted") {
    return <span className={cn("pf-cap", className)}>{pill.text}</span>;
  }
  return (
    <span
      className={cn("ld-st", pill.tone === "ok" && "ok", pill.tone === "new" && "new", className)}
    >
      {pill.check ? <Check aria-hidden="true" /> : null}
      {pill.text}
    </span>
  );
}

/** A sample amount as screens show it: the currency code and every minor digit ("AED 1,234.00"). */
export function formatAmount(a: PlatformAmount): string {
  return formatPrice({ amountMinor: a.minor, currency: a.currency });
}

/** Articles of the Shop: a pale picture slot, the name, the price (and the stock note). */
export function ShopStrip({
  items,
  className,
}: {
  items: readonly PlatformShopItem[];
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("pf-shop", className)}>
      {items.map((it) => (
        <span key={it._key ?? it.name}>
          <i />
          {it.name}
          <small>
            {formatAmount(it.price)}
            {it.note ? ` · ${it.note}` : ""}
          </small>
        </span>
      ))}
    </span>
  );
}

/** Where the pieces stand on the small session board (decorative). */
const BOARD_DOTS = [
  { left: "14%", top: "24%" },
  { left: "46%", top: "58%" },
  { left: "74%", top: "30%", other: true },
] as const;

/** A figure that rolls like a scoreboard once the tile is in (words and dashes stay as they are). */
function Figure({ text = "" }: { text?: string }) {
  return /\d/.test(text) ? <Roll value={text} /> : text;
}

/**
 * The drawn moment of a hero tile. `still` draws it without anything that looks pressable (ui.md
 * "Frames": a picture that cannot answer is drawn without controls), for a moment inside a link
 * tile: the site's button is a plain accent bar and a toggle is its state mark (a tick when on, an
 * empty ring when off), never a switch. `live` (a moment never inside a link: the day's panels, a
 * bento card) makes it answer a press: rows open their detail, a flow's stages are chosen, toggles
 * flip and the site's button answers with the note.
 */
export function Moment({
  moment,
  locale,
  still,
  live,
}: {
  moment: PlatformMoment;
  locale: Locale;
  still?: boolean;
  live?: boolean;
}) {
  switch (moment.kind) {
    case "rows":
      if (live)
        return (
          <LiveRows
            rows={moment.rows.map((r) => ({
              key: r._key ?? r.label,
              time: r.time,
              label: r.label,
              end: <Pill pill={r.end} />,
            }))}
          />
        );
      return (
        <>
          {moment.rows.map((r) => (
            <span key={r._key ?? r.label} className="pf-r">
              {r.time ? <span className="pf-time text-muted">{r.time}</span> : null}
              <b className="flex-1">{r.label}</b>
              <Pill pill={r.end} />
            </span>
          ))}
        </>
      );
    case "figure":
      return (
        <>
          <span className="pf-big">
            <Figure text={moment.amount ? formatAmount(moment.amount) : moment.value} />
            {moment.unit ? <small> {moment.unit}</small> : null}
          </span>
          {moment.percent !== undefined ? (
            <span aria-hidden="true" className="pf-bar">
              <i data-rise="row" style={{ inlineSize: `${moment.percent}%` }} />
            </span>
          ) : null}
          {moment.chip || moment.note ? (
            <span className="flex flex-wrap items-center gap-2">
              {moment.chip ? <Pill pill={moment.chip} /> : null}
              {moment.note ? <span className="pf-cap">{moment.note}</span> : null}
            </span>
          ) : null}
        </>
      );
    case "flow":
      if (live)
        return (
          <LiveFlow
            first={Math.max(
              0,
              moment.steps.findIndex((s) => s.on),
            )}
            steps={moment.steps.map((s) => ({
              key: s._key ?? s.label,
              value: s.value,
              label: s.label,
            }))}
          />
        );
      return (
        <span className="pf-flow">
          {moment.steps.map((s, i) => (
            <span key={s._key ?? s.label} className="contents">
              {i ? <i aria-hidden="true" /> : null}
              <span className={cn(s.on && "on")}>
                <b>{s.value}</b>
                {s.label}
              </span>
            </span>
          ))}
        </span>
      );
    case "spark":
      return (
        <>
          <span aria-hidden="true" className="pf-spark">
            {moment.heights.map((h, i) => (
              <i key={i} data-rise="" style={{ blockSize: `${h}%`, "--i": i } as CSSProperties} />
            ))}
          </span>
          <span className="pf-cap">{moment.note}</span>
        </>
      );
    case "shop":
      return <ShopStrip items={moment.items} />;
    case "code":
      return (
        <>
          <span className="pf-code">
            {[...moment.digits].map((d, i) => (
              <i key={i}>{d}</i>
            ))}
          </span>
          <span className="pf-cap">{moment.note}</span>
        </>
      );
    case "person":
      return (
        <span className="flex items-center gap-2.5">
          <span aria-label={moment.photoLabel} className="pf-face" role="img">
            <Photo alt="" id={moment.photo} locale={locale} ratio="1 / 1" sizes="32px" />
            <span aria-hidden="true" className="pf-vm">
              <Check />
            </span>
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <b>{moment.name}</b>
            <span className="pf-cap">{moment.note}</span>
          </span>
        </span>
      );
    case "level":
      return (
        <span className="pf-level">
          <b>{moment.title}</b>
          <span aria-hidden="true" className="pf-bar">
            <i data-rise="row" style={{ inlineSize: `${moment.percent}%` }} />
          </span>
          <span className="pf-cap">{moment.note}</span>
        </span>
      );
    case "board":
      return (
        <span aria-hidden="true" className="pf-board">
          {BOARD_DOTS.map((d) => (
            <i
              key={d.left}
              className={cn("other" in d && "o")}
              style={{ insetInlineStart: d.left, insetBlockStart: d.top }}
            />
          ))}
          <u />
        </span>
      );
    case "bubble":
      return (
        <>
          <span className="pf-bub">{moment.text}</span>
          <Pill pill={moment.chip} />
        </>
      );
    case "chips":
      return (
        <>
          <span className="flex flex-wrap gap-1.5">
            {moment.chips.map((c) => (
              <span key={c} className="ld-st">
                {c}
              </span>
            ))}
          </span>
          <span className="pf-cap">{moment.note}</span>
        </>
      );
    case "site":
      if (live && !still) return <LiveSite button={moment.button} />;
      return (
        <span aria-hidden="true" className="pf-site">
          <i />
          <b />
          <b />
          {still ? (
            <em className="pf-site-bar" />
          ) : (
            <span className="pf-site-btn">{moment.button}</span>
          )}
        </span>
      );
    case "kpis":
      return (
        <span className="pf-kpis">
          {moment.kpis.map((k) => (
            <span key={k._key ?? k.label}>
              <small>{k.label}</small>
              <b>
                <Figure text={k.amount ? formatAmount(k.amount) : k.value} />
              </b>
            </span>
          ))}
        </span>
      );
    case "ai":
      return (
        <span className="pf-ai">
          <b>{moment.text}</b>
          <Pill pill={moment.chip} />
        </span>
      );
    case "tree":
      return (
        <span className="pf-tree">
          <b>{moment.root}</b>
          <span>
            {moment.leaves.map((l) => (
              <i key={l}>{l}</i>
            ))}
          </span>
        </span>
      );
    case "toggles":
      if (live && !still)
        return (
          <LiveToggles
            toggles={moment.toggles.map((t) => ({
              key: t._key ?? t.label,
              label: t.label,
              on: t.on,
            }))}
          />
        );
      return (
        <span className={cn("pf-tog", still && "still")}>
          {moment.toggles.map((t) => (
            <span key={t._key ?? t.label}>
              {t.label}
              {still ? (
                <i aria-hidden="true" className={cn("pf-tog-mark", t.on && "on")}>
                  {t.on ? <Check /> : null}
                </i>
              ) : (
                <i aria-hidden="true" className={cn(t.on && "on")} />
              )}
            </span>
          ))}
        </span>
      );
  }
}

/**
 * The end of a drawn line (`PlatformLine`): an amount through the money formatter, or a chip, with a
 * lock before it when the value is closed to the viewer (the words say so too: colour and the lock
 * are never the only signal).
 */
export function LineEnd({ line }: { line: PlatformLine }) {
  if (line.amount) return <b className="pf-amt">{formatAmount(line.amount)}</b>;
  if (!line.end) return null;
  if (line.lock) {
    return (
      <span className="ld-st pf-lock">
        <Lock aria-hidden="true" />
        {line.end.text}
      </span>
    );
  }
  return <Pill pill={line.end} />;
}

/** Drawn lines: the words on the reading-start side, the value on the end side. */
export function Lines({
  lines,
  className,
}: {
  lines: readonly PlatformLine[];
  className?: string;
}) {
  return (
    <span className={cn("pf-lines", className)}>
      {lines.map((l) => (
        <span key={l._key ?? l.label} className="pf-line">
          <span className="min-w-0">{l.label}</span>
          <LineEnd line={l} />
        </span>
      ))}
    </span>
  );
}

/**
 * A band's other capabilities under its picture: a row of compact linked cards (4 / 2 / 1 columns),
 * the title with its chip, then the line. They rise 60 ms apart once in view.
 */
export function CardRow({ cards }: { cards: readonly PlatformCard[] }) {
  return (
    <ul className="pf-row4" {...motion("stagger")}>
      {cards.map((c) => (
        <li key={c._key ?? c.title}>
          <SmartLink className="ld-feat pf-r4" href={c.href} icon={false}>
            <span className="pf-r4-h">
              <h3 className="pf-t">{c.title}</h3>
              {c.chip ? <Chip chip={c.chip} /> : null}
            </span>
            <span className="pf-p">{c.body}</span>
          </SmartLink>
        </li>
      ))}
    </ul>
  );
}
