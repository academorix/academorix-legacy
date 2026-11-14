import { cn } from "@heroui/styles";
import Link from "next/link";

import type { Locale } from "@/lib/i18n/locale";
import type { NavGroup, NavItem, NavMenu, SiteSettingsDoc } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Pictogram } from "../brand/pictogram";
import { More, MoreLabel, Picto, Status } from "../kit/base";
import { Photo } from "../kit/photo";
import { SmartLink } from "../util/smart-link";
import { BannerArt } from "./banner-art";

/** One row of a menu: pictogram tile, title, one line under it. */
export function MenuLink({ item, compact }: { item: NavItem; compact?: boolean }) {
  const hasIcon = Boolean(item.icon || item.glyph);
  return (
    <SmartLink className={cn("ld-mlink", !hasIcon && "plain")} href={item.href} icon={false}>
      {hasIcon ? <Picto icon={item.glyph} pictogram={item.icon} size="sm" /> : null}
      <span className="min-w-0">
        <b className="flex items-center gap-2">
          {item.title}
          {item.badge ? <Status kind="beta">{item.badge}</Status> : null}
        </b>
        {item.description && !compact ? <small>{item.description}</small> : null}
      </span>
    </SmartLink>
  );
}

/** A module card inside a product column (Coach Studio): picture, words, one link. */
function ModuleCard({
  group,
  locale,
  clipLength,
}: {
  group: NavGroup;
  locale: Locale;
  clipLength: string;
}) {
  const m = group.module;
  if (!m) return null;
  return (
    <Link
      className="mt-2 grid grid-cols-[140px_minmax(0,1fr)] items-center gap-4 rounded-(--radius-lg) bg-surface-secondary p-3 hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-[1279px]:grid-cols-[104px_minmax(0,1fr)]"
      href={m.link.href}
    >
      <span className="relative block aspect-[16/10] overflow-hidden rounded-(--radius)">
        <Photo fill alt="" id={m.photo} locale={locale} sizes="160px" />
        {m.seconds ? (
          <span className="absolute end-1.5 bottom-1.5 rounded-[3px] bg-night/80 px-1.5 py-0.5 text-[11px] font-semibold text-chalk">
            {fill(clipLength, { seconds: m.seconds })}
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
          {m.title}
          {m.badge ? <Status kind="module">{m.badge}</Status> : null}
        </span>
        <span className="text-[13px] leading-snug text-muted">{m.body}</span>
        <MoreLabel className="mt-0.5 text-[14px]">{m.link.label}</MoreLabel>
      </span>
    </Link>
  );
}

function GroupColumn({
  group,
  locale,
  clipLength,
}: {
  group: NavGroup;
  locale: Locale;
  clipLength: string;
}) {
  const product = Boolean(group.tagline);
  const cols = group.columns ?? 1;
  return (
    <div className="ld-mcol" style={{ gridColumn: `span ${cols}` }}>
      {product ? (
        <div className="mb-2 flex flex-col gap-1 border-b border-separator px-3 pb-3">
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            {group.icon ? <Pictogram className="text-mark" name={group.icon} size={18} /> : null}
            {group.title}
          </p>
          <p className="text-[13px] leading-snug text-muted">{group.tagline}</p>
          {group.badge ? (
            <Status className="mt-1 self-start" kind="invitation">
              {group.badge}
            </Status>
          ) : null}
        </div>
      ) : group.title ? (
        <p className="ld-label">{group.title}</p>
      ) : null}
      <ul
        className={cn(
          "grid gap-x-2 gap-y-1",
          cols === 2 && "grid-cols-2",
          cols === 3 && "grid-cols-3",
        )}
      >
        {group.items.map((item) => (
          <li key={item.href + item.title}>
            <MenuLink item={item} />
          </li>
        ))}
      </ul>
      <ModuleCard clipLength={clipLength} group={group} locale={locale} />
      {group.link ? (
        <More className="mt-2 px-3" href={group.link.href}>
          {group.link.label}
        </More>
      ) : null}
    </div>
  );
}

/**
 * The panel of one header menu: its groups as columns, then its picture banners on the far side.
 * Rendered on the server and handed to the header (a client component) as a node.
 */
export function MegaPanel({
  menu,
  locale,
  settings,
}: {
  menu: NavMenu;
  locale: Locale;
  settings: SiteSettingsDoc;
}) {
  const groups = menu.groups ?? [];
  const span = groups.reduce((n, g) => n + (g.columns ?? 1), 0);
  const banners = menu.banners ?? [];
  return (
    <div
      className="grid gap-8"
      style={{
        gridTemplateColumns: banners.length
          ? `repeat(${span}, minmax(0, 1fr)) minmax(0, ${span > 2 ? "1.05fr" : "0.9fr"})`
          : `repeat(${span}, minmax(0, 1fr))`,
      }}
    >
      {groups.map((g) => (
        <GroupColumn
          key={g.key}
          clipLength={settings.land.menu.clipLength}
          group={g}
          locale={locale}
        />
      ))}
      {banners.length ? (
        <div className="flex min-w-0 flex-col gap-4">
          {banners.map((b) => (
            <Link
              key={b.key}
              className="group flex flex-col gap-2 rounded-(--radius-lg) hover:opacity-90 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
              href={b.link.href}
            >
              <BannerArt banner={b} locale={locale} />
              <span className="text-[14px] leading-snug font-semibold">{b.title}</span>
              <MoreLabel className="text-[14px]">{b.link.label}</MoreLabel>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
