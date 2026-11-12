"use client";

import { ArrowRight, ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { TextShimmer } from "@heroui-pro/react/text-shimmer";
import { cn } from "@heroui/styles";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import type {
  LinkRef,
  NavFeatured,
  NavGroup,
  NavItem,
  NavMenu,
  NavPreview,
} from "@/lib/marketing/content";

import { useSiteCopy } from "../../site/site-copy";
import { Badge } from "../badge";
import { isActiveHref, linkFocus } from "../nav-utils";
import { Pictogram } from "../pictogram";
import { SmartLink, isExternal } from "../smart-link";
import { SportPattern } from "../sport-pattern";
import { MiniEngine, RailPreview, ScreenPreview } from "./previews";
import { PRODUCT_SCREENS } from "./product-screens";

/** Nominal zone widths (px). The panel's width is their sum, so each menu morphs to its own size. */
const ZONE_W: Record<NavGroup["layout"], number> = {
  feature: 248,
  tiles: 292,
  list: 312,
  numbered: 320,
  helpTiles: 244,
  sportTiles: 548,
};
const LIST2_W = 520;
const RAIL_W = 288;
const GAP = 28;
const PAD = 28;

export function panelWidth(menu: NavMenu): number {
  const zones = (menu.groups ?? []).map((g) =>
    g.layout === "list" && g.columns === 2 ? LIST2_W : ZONE_W[g.layout],
  );
  if (menu.featured) zones.push(RAIL_W);
  return zones.reduce((s, w) => s + w, 0) + GAP * (zones.length - 1) + PAD * 2;
}

const arrow =
  "size-4 shrink-0 transition-transform duration-(--motion-quick) group-hover:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5";

interface ItemProps {
  item: NavItem;
  pathname: string;
  onNavigate: () => void;
  onPreview: (item: NavItem) => void;
}

/** What the rail previews: the hovered or focused item's preview (and the item, for its link). */
interface Active {
  preview: NavPreview;
  item: NavItem | null;
}

function current(pathname: string, href: string) {
  return isActiveHref(pathname, href) ? ("page" as const) : undefined;
}

function hoverProps({ item, onPreview }: Pick<ItemProps, "item" | "onPreview">) {
  return item.preview
    ? { onPointerEnter: () => onPreview(item), onFocus: () => onPreview(item) }
    : {};
}

/** The menu's single volt surface. Volt fill on paper carries the graphite keyline. */
function FeatureTile({ item, pathname, onNavigate }: ItemProps) {
  const { chrome } = useSiteCopy().settings;
  return (
    <Link
      aria-current={current(pathname, item.href)}
      className={cn(
        "group relative flex h-full min-h-[260px] flex-col justify-between overflow-hidden rounded-[8px] bg-volt p-5 text-ink shadow-[0_0_0_1.5px_var(--graphite)] transition-transform duration-(--motion-quick) hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        linkFocus,
      )}
      href={item.href}
      onClick={onNavigate}
    >
      <span aria-hidden className="absolute -end-6 -bottom-8 text-ink/10">
        <Pictogram name="symbol" size={160} />
      </span>
      <span className="relative flex size-10 items-center justify-center rounded-(--radius) bg-ink text-volt">
        {item.icon ? <Pictogram name={item.icon} size={22} /> : null}
      </span>
      <span className="relative flex flex-col gap-2">
        <span className="font-display text-[30px] leading-[0.95] font-black uppercase italic">
          {item.title}
        </span>
        {item.description ? <span className="text-sm text-ink/75">{item.description}</span> : null}
        <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold">
          {chrome.explorePlatform} <ArrowRight aria-hidden className={arrow} />
        </span>
      </span>
    </Link>
  );
}

function Tile({
  item,
  pathname,
  onNavigate,
  onPreview,
  activeHref,
}: ItemProps & { activeHref?: string }) {
  return (
    <Link
      {...hoverProps({ item, onPreview })}
      aria-current={current(pathname, item.href)}
      className={cn(
        "group flex items-center gap-3 rounded-[8px] bg-surface p-3.5 shadow-(--surface-shadow) transition-[transform,box-shadow] duration-(--motion-quick) hover:-translate-y-0.5 hover:shadow-[0_0_0_1.5px_var(--mark)] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        item.preview && activeHref === item.href && "shadow-[0_0_0_1.5px_var(--mark)]",
        linkFocus,
      )}
      href={item.href}
      onClick={onNavigate}
    >
      {item.icon ? (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
          <Pictogram name={item.icon} size={20} />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{item.title}</span>
        {item.description ? (
          <span className="text-[13px] leading-snug text-muted">{item.description}</span>
        ) : null}
      </span>
      <ArrowRight aria-hidden className={cn(arrow, "text-muted group-hover:text-foreground")} />
    </Link>
  );
}

function Row({
  item,
  pathname,
  onNavigate,
  onPreview,
  activeHref,
}: ItemProps & { activeHref?: string }) {
  const { chrome } = useSiteCopy().settings;
  const cur = current(pathname, item.href);
  return (
    <Link
      {...hoverProps({ item, onPreview })}
      aria-current={cur}
      className={cn(
        "group flex items-start gap-3 rounded-[6px] p-2 transition-colors duration-(--motion-instant) hover:bg-surface-secondary",
        item.preview && activeHref === item.href && "bg-surface-secondary",
        linkFocus,
      )}
      href={item.href}
      onClick={onNavigate}
    >
      {item.icon ? (
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-(--radius) bg-surface-secondary transition-colors group-hover:bg-accent-soft group-hover:text-accent-soft-foreground">
          <Pictogram name={item.icon} size={20} />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold",
            cur && "text-mark",
          )}
        >
          {item.title}
          {item.badge ? (
            <Badge tone={item.badge === chrome.newBadge ? "new" : "soon"}>{item.badge}</Badge>
          ) : null}
        </span>
        {item.description ? (
          <span className="text-[13px] leading-snug text-muted">{item.description}</span>
        ) : null}
      </span>
    </Link>
  );
}

function Numbered({ item, index, pathname, onNavigate }: ItemProps & { index: number }) {
  return (
    <Link
      aria-current={current(pathname, item.href)}
      className={cn(
        "group grid grid-cols-[40px_1fr_auto] items-baseline gap-2 rounded-[6px] px-2 py-2 hover:bg-surface-secondary",
        linkFocus,
      )}
      href={item.href}
      onClick={onNavigate}
    >
      <span className="font-display text-[22px] leading-none font-black text-muted italic tabular-nums group-hover:text-mark">
        {String(index + 1).padStart(2, "0")}
      </span>
      <span className="flex flex-col">
        <span className="text-sm font-semibold">{item.title}</span>
        {item.description ? (
          <span className="text-[13px] text-muted">{item.description}</span>
        ) : null}
      </span>
      <ArrowRight
        aria-hidden
        className={cn(
          arrow,
          "text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}
      />
    </Link>
  );
}

function SportTile({ item, pathname, onNavigate, onPreview }: ItemProps) {
  return (
    <Link
      {...hoverProps({ item, onPreview })}
      aria-current={current(pathname, item.href)}
      className={cn(
        "group relative flex min-h-[92px] flex-col justify-end gap-0.5 overflow-hidden rounded-[8px] bg-surface-secondary p-3 transition-[transform,box-shadow] duration-(--motion-quick) hover:-translate-y-0.5 hover:shadow-[0_0_0_1.5px_var(--mark)] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        linkFocus,
      )}
      href={item.href}
      onClick={onNavigate}
    >
      {item.motif ? (
        <SportPattern
          className="absolute inset-0 size-full text-foreground/[0.09] transition-colors group-hover:text-mark/25"
          kind={item.motif}
        />
      ) : null}
      <span className="absolute end-3 top-3 flex items-center gap-2">
        {item.badge ? <Badge>{item.badge}</Badge> : null}
        {item.icon ? <Pictogram className="text-foreground" name={item.icon} size={20} /> : null}
      </span>
      <span className="relative text-sm font-semibold">{item.title}</span>
      {item.description ? (
        <span className="relative text-[12px] text-muted">{item.description}</span>
      ) : null}
    </Link>
  );
}

function HelpTile({ item, pathname, onNavigate }: ItemProps) {
  return (
    <SmartLink
      aria-current={current(pathname, item.href)}
      className={cn(
        "group flex items-center gap-3 rounded-[8px] bg-surface-secondary p-3 hover:bg-accent-soft/60",
        linkFocus,
      )}
      href={item.href}
      icon={false}
      onClick={onNavigate}
    >
      {item.icon ? (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-(--radius) bg-background">
          <Pictogram name={item.icon} size={20} />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 text-sm font-semibold">
          {item.title}
          {isExternal(item.href) ? (
            <ArrowUpRightFromSquare aria-hidden className="size-3 opacity-70 rtl:-scale-x-100" />
          ) : null}
          {item.badge ? <Badge>{item.badge}</Badge> : null}
        </span>
        {item.description ? (
          <span className="text-[12px] text-muted">{item.description}</span>
        ) : null}
      </span>
    </SmartLink>
  );
}

function GroupView({
  group,
  activeHref,
  ...rest
}: Omit<ItemProps, "item"> & { group: NavGroup; activeHref?: string }) {
  const heading = group.title ? (
    <p className="type-label mb-3 px-2 text-muted">{group.title}</p>
  ) : null;
  const list = (children: ReactNode, cls: string | undefined) => (
    <ul className={cls}>{children}</ul>
  );
  let body: ReactNode;
  switch (group.layout) {
    case "feature":
      body = group.items[0] ? <FeatureTile item={group.items[0]} {...rest} /> : null;
      break;
    case "tiles":
      body = list(
        group.items.map((i) => (
          <li key={i.href}>
            <Tile activeHref={activeHref} item={i} {...rest} />
          </li>
        )),
        "flex flex-col gap-2",
      );
      break;
    case "list":
      body = list(
        group.items.map((i) => (
          <li key={i.href + i.title}>
            <Row activeHref={activeHref} item={i} {...rest} />
          </li>
        )),
        cn("grid gap-0.5", group.columns === 2 && "grid-cols-2 gap-x-4"),
      );
      break;
    case "numbered":
      body = list(
        group.items.map((i, n) => (
          <li key={i.href}>
            <Numbered index={n} item={i} {...rest} />
          </li>
        )),
        "flex flex-col",
      );
      break;
    case "sportTiles":
      body = list(
        group.items.map((i) => (
          <li key={i.href}>
            <SportTile item={i} {...rest} />
          </li>
        )),
        "grid grid-cols-3 gap-2",
      );
      break;
    case "helpTiles":
      body = list(
        group.items.map((i) => (
          <li key={i.href}>
            <HelpTile item={i} {...rest} />
          </li>
        )),
        "flex flex-col gap-2",
      );
      break;
  }
  return (
    <div className="flex min-w-0 flex-col">
      {heading}
      {body}
      {group.link ? (
        <Link
          className={cn(
            "group mt-3 inline-flex items-center gap-1.5 self-start px-2 text-sm font-semibold text-link hover:underline",
            linkFocus,
          )}
          href={group.link.href}
          onClick={rest.onNavigate}
        >
          {group.link.label} <ArrowRight aria-hidden className={arrow} />
        </Link>
      ) : null}
    </div>
  );
}

function Rail({
  featured,
  active,
  trustArt,
  onNavigate,
}: {
  featured: NavFeatured;
  active: Active | null;
  trustArt?: ReactNode;
  onNavigate: () => void;
}) {
  const reduce = useReducedMotion();
  const newBadge = useSiteCopy().settings.chrome.newBadge;
  const railCls = "flex h-full flex-col gap-4 rounded-[8px] bg-surface-secondary p-4";
  switch (featured.kind) {
    case "preview": {
      const p = active?.preview ?? featured.defaultPreview;
      const key =
        p.kind === "sport"
          ? p.sport
          : p.kind === "screen"
            ? `${p.screen}:${active?.item?.href}`
            : p.persona;
      return (
        <div className={cn(railCls, "overflow-hidden")} data-menu-preview="">
          <p className="type-label text-[10px] text-muted">{featured.eyebrow}</p>
          <div className="relative flex-1">
            {/* Crossfade: the outgoing preview fades while the incoming one fades in over it. */}
            <AnimatePresence initial={false} mode="popLayout">
              <motion.div
                key={key}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                initial={{ opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
              >
                {p.kind === "screen" ? (
                  <ScreenPreview item={active?.item ?? null} preview={p} onNavigate={onNavigate} />
                ) : (
                  <RailPreview preview={p} />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
          <p className="text-[11px] text-muted">{featured.note}</p>
        </div>
      );
    }
    case "ai":
      return (
        <Link
          className={cn("group", railCls, "dark bg-background text-foreground", linkFocus)}
          href={featured.href}
          onClick={onNavigate}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="type-label text-[10px] text-mark">{featured.eyebrow}</span>
            <Badge>{featured.badge}</Badge>
          </span>
          <TextShimmer className="font-display text-[26px] leading-[0.95] font-black uppercase italic motion-reduce:[&_*]:animate-none">
            {featured.title}
          </TextShimmer>
          <MiniEngine />
          <span className="text-sm text-muted">{featured.body}</span>
          <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-link">
            {featured.cta} <ArrowRight aria-hidden className={arrow} />
          </span>
        </Link>
      );
    case "engine":
      return (
        <div className={cn(railCls, "dark bg-background text-foreground")}>
          <p className="type-label text-[10px] text-mark">{featured.eyebrow}</p>
          <ol className="flex flex-col gap-2">
            {featured.steps.map((s, i) => (
              <li key={s} className="flex items-center gap-3 text-sm font-semibold">
                <span className="flex size-6 items-center justify-center rounded-full bg-surface text-[11px] tabular-nums">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
          <MiniEngine />
          <p className="text-[13px] text-muted">{featured.body}</p>
          <Link
            className={cn(
              "mt-auto inline-flex h-10 items-center justify-center gap-1.5 rounded-(--radius) bg-volt px-4 text-sm font-semibold text-ink",
              linkFocus,
            )}
            data-volt=""
            href={featured.cta.href}
            onClick={onNavigate}
          >
            {featured.cta.label}
          </Link>
        </div>
      );
    case "whatsNew":
      return (
        <div className="flex h-full flex-col gap-2">
          <p className="type-label px-1 text-[10px] text-muted">{featured.eyebrow}</p>
          {featured.items.map((it) => (
            <Link
              key={it.title}
              className={cn(
                "group flex flex-1 flex-col gap-1.5 rounded-[8px] bg-surface-secondary p-4 hover:shadow-[0_0_0_1.5px_var(--mark)]",
                linkFocus,
              )}
              href={it.href}
              onClick={onNavigate}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="type-label text-[10px] text-mark">{it.label}</span>
                {it.badge ? (
                  <Badge tone={it.badge === newBadge ? "new" : "soon"}>{it.badge}</Badge>
                ) : null}
              </span>
              <span className="font-semibold">{it.title}</span>
              <span className="text-[13px] text-muted">{it.body}</span>
            </Link>
          ))}
        </div>
      );
    case "trust":
      return (
        <div className={cn(railCls, "dark relative overflow-hidden bg-background text-foreground")}>
          {/* The bold set's shield (brand illustrations), faded behind the copy. The server shell
              draws it (RootShell), so the illustration set never ships in this client bundle. */}
          {trustArt}
          <p className="type-label relative text-[10px] text-mark">{featured.eyebrow}</p>
          <p className="relative font-display text-[24px] leading-[0.95] font-black uppercase italic">
            {featured.title}
          </p>
          <p className="relative text-[13px] text-muted">{featured.body}</p>
          <ul className="relative mt-auto flex flex-col gap-1">
            {featured.links.map((l) => (
              <li key={l.href}>
                <Link
                  className={cn(
                    "group inline-flex items-center gap-1.5 text-sm font-semibold text-link",
                    linkFocus,
                  )}
                  href={l.href}
                  onClick={onNavigate}
                >
                  {l.label} <ArrowRight aria-hidden className={arrow} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      );
  }
}

function FooterBar({ links, onNavigate }: { links: LinkRef[]; onNavigate: () => void }) {
  const { chrome } = useSiteCopy().settings;
  return (
    <div className="flex items-center justify-between gap-4 border-t border-separator bg-surface-secondary/60 px-7 py-3 text-sm">
      <span className="text-muted">{chrome.menuFooterLine}</span>
      <ul className="flex items-center gap-1">
        {links.map((l, i) => (
          <li key={l.href} className="flex items-center gap-1">
            {i > 0 ? (
              <span aria-hidden className="text-muted">
                ·
              </span>
            ) : null}
            <Link
              className={cn(
                "group inline-flex items-center gap-1 px-1.5 font-semibold hover:text-mark",
                linkFocus,
              )}
              href={l.href}
              onClick={onNavigate}
            >
              {l.label}
              {i === links.length - 1 ? <ArrowRight aria-hidden className={arrow} /> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The rail's first preview: the item whose preview is the menu's default (so "Learn more" has
 * somewhere to go), else the default alone.
 */
function initialActive(menu: NavMenu): Active | null {
  if (menu.featured?.kind !== "preview") return null;
  const want = JSON.stringify(menu.featured.defaultPreview);
  const items = (menu.groups ?? []).flatMap((g) => g.items);
  const item = items.find((i) => i.preview && JSON.stringify(i.preview) === want) ?? null;
  return { preview: menu.featured.defaultPreview, item };
}

/** One menu's panel content: groups as zones, the featured rail, and the shared footer bar. */
export function MenuContent({
  menu,
  footerLinks,
  pathname,
  trustArt,
  onNavigate,
}: {
  menu: NavMenu;
  footerLinks: LinkRef[];
  pathname: string;
  /** The trust rail's faded shield, a server-rendered element (keeps the art out of client JS). */
  trustArt?: ReactNode;
  onNavigate: () => void;
}) {
  const groups = menu.groups ?? [];
  const [active, setActive] = useState<Active | null>(() => initialActive(menu));
  // Warm the cache for this menu's screenshots so hovering swaps instantly.
  useEffect(() => {
    for (const g of menu.groups ?? [])
      for (const i of g.items)
        if (i.preview?.kind === "screen")
          new window.Image().src = PRODUCT_SCREENS[i.preview.screen].src;
  }, [menu.groups]);
  const cols = groups.map(
    (g) => `minmax(0,${g.layout === "list" && g.columns === 2 ? LIST2_W : ZONE_W[g.layout]}px)`,
  );
  if (menu.featured) cols.push(`minmax(0,${RAIL_W}px)`);
  return (
    <div style={{ width: panelWidth(menu) }} className="max-w-[calc(100vw-32px)]">
      <div className="grid p-7" style={{ gridTemplateColumns: cols.join(" "), columnGap: GAP }}>
        {groups.map((g) => (
          <GroupView
            key={g.key}
            group={g}
            pathname={pathname}
            activeHref={active?.item?.href}
            onNavigate={onNavigate}
            onPreview={(item) => item.preview && setActive({ preview: item.preview, item })}
          />
        ))}
        {menu.featured ? (
          <Rail
            active={active}
            featured={menu.featured}
            trustArt={trustArt}
            onNavigate={onNavigate}
          />
        ) : null}
      </div>
      <FooterBar links={footerLinks} onNavigate={onNavigate} />
    </div>
  );
}
