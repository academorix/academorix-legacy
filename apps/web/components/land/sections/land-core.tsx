/**
 * The redesign's generic new sections (`content/schema/land.ts`): words beside a picture
 * (`featureRow`), the platform's parts as cards (`moduleGrid`), one band per part (`moduleTour`)
 * and a band for a product shown before launch (`productBand`). Server components.
 */
import { cn } from "@heroui/styles";
import Image from "next/image";

import type {
  FeatureRowSection,
  Media,
  ModuleGridSection,
  ModuleTourSection,
  ProductBandSection,
  ProductShot,
  RoleKey,
  ShipStatus,
  SiteSettingsDoc,
} from "@/lib/marketing/content";
import type { Locale } from "@/lib/i18n/locale";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Checks, Eyebrow, More, MoreLabel, Picto, Section, Status, Title } from "../kit/base";
import { Cta } from "../kit/cta";
import { Photo } from "../kit/photo";
import { Shot } from "../kit/shot";
import { SmartLink } from "../util/smart-link";
import type { SectionProps } from "./types";

/** The chip of a part that is not on general sale; nothing for a shipped part. */
export function ShipChip({
  status,
  settings,
  className,
}: {
  status?: ShipStatus;
  settings: SiteSettingsDoc;
  className?: string;
}) {
  if (!status || status === "shipped") return null;
  return (
    <Status className={className} kind={status}>
      {settings.land.status[status]}
    </Status>
  );
}

/** "Who it is for" chips, in the page's language. */
export function WhoChips({
  who,
  settings,
  className,
}: {
  who?: readonly RoleKey[];
  settings: SiteSettingsDoc;
  className?: string;
}) {
  if (!who?.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)}>
      {who.map((r) => (
        <li key={r} className="ld-chip">
          {settings.land.roles[r]}
        </li>
      ))}
    </ul>
  );
}

/** The picture of a row: a shot, a photo, or a photo with the shot overlapping its corner. */
export function MediaBlock({
  media,
  locale,
  settings,
  priority,
  ratio = "4 / 3",
  className,
}: {
  media: Media;
  locale: Locale;
  settings: SiteSettingsDoc;
  priority?: boolean;
  ratio?: string;
  className?: string;
}) {
  const { shot, photo } = media;
  if (shot && photo) {
    return (
      <div className={cn("relative pb-8", className)}>
        <Photo locale={locale} photo={photo} priority={priority} ratio={ratio} />
        <Shot
          caption={false}
          className={cn(
            "absolute bottom-0",
            shot.frame === "phone"
              ? "-end-2 w-[34%] max-md:w-[40%]"
              : "-end-4 w-[62%] max-md:end-2",
          )}
          shot={shot}
          sizes="360px"
          words={settings.land.status}
        />
      </div>
    );
  }
  if (shot)
    return (
      <Shot className={className} priority={priority} shot={shot} words={settings.land.status} />
    );
  if (photo)
    return (
      <Photo
        className={className}
        locale={locale}
        photo={photo}
        priority={priority}
        ratio={ratio}
      />
    );
  return null;
}

/** `featureRow` — words beside one picture; rows alternate down a page. */
export function FeatureRow({ section, site }: SectionProps<FeatureRowSection>) {
  const id = section.anchor ?? section._key;
  const hasMedia = Boolean(section.shot || section.photo);
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className={cn(hasMedia ? "ld-frow" : "ld-narrow", hasMedia && section.flip && "flip")}>
        <div className="ld-ftext">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <ShipChip settings={site.settings} status={section.status} />
            {section.statusNote ? <span className="ld-fine">{section.statusNote}</span> : null}
          </div>
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.body ? <p className="ld-body text-muted">{section.body}</p> : null}
          {section.checks?.length ? <Checks items={section.checks} /> : null}
          <WhoChips settings={site.settings} who={section.who} />
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        {hasMedia ? (
          <MediaBlock locale={site.locale} media={section} settings={site.settings} />
        ) : null}
      </div>
    </Section>
  );
}

/**
 * The picture at the top of a platform card. Every card gets the same box (fixed ratio), the same
 * window (browser chrome, 12px top corners, one shadow) and the same crop (from the top), whatever
 * the capture is: a full page fills the window; a fragment sits inside it on the window's surface.
 * So a row of cards lines up, and nothing moves when a picture loads.
 */
function CardShot({ shot, theme }: { shot: ProductShot; theme?: "light" | "dark" }) {
  const fragment = shot.frame === "detail" || shot.frame === "stage";
  const t = shot.theme ?? theme;
  return (
    <span className="relative block aspect-[16/10] w-full overflow-hidden bg-surface-secondary">
      <span
        className={cn(
          "ld-browser absolute inset-x-6 top-5 bottom-0 rounded-b-none!",
          t === "dark" ? "dark" : t === "light" ? "light" : "",
        )}
      >
        <span aria-hidden="true" className="ld-bbar" dir="ltr">
          <span className="ld-windots">
            <i />
            <i />
            <i />
          </span>
        </span>
        <span className="relative block min-h-0 flex-1 bg-background">
          <Image
            fill
            alt={shot.image?.alt || shot.alt}
            className={fragment ? "object-contain object-top p-3" : "object-cover object-top"}
            sizes="(max-width: 767px) 86vw, 340px"
            src={shot.src}
          />
        </span>
      </span>
    </span>
  );
}

/** `moduleGrid` — home: the parts of the platform as cards, each with a shot, who it is for and its tour. */
export function ModuleGrid({ section, site }: SectionProps<ModuleGridSection>) {
  return (
    <Section
      headAside={
        section.link ? (
          <Cta href={section.link.href} variant="outline">
            {section.link.label}
          </Cta>
        ) : null
      }
      section={section}
      tone={section.tone ?? "muted"}
    >
      <ul className="ld-fgrid">
        {section.items.map((m) => (
          <li key={m.module} className="contents">
            <SmartLink className="ld-feat overflow-hidden p-0!" href={m.href} icon={false}>
              {m.shot ? <CardShot shot={m.shot} theme={SHOT_THEMES[m.shot.src]} /> : null}
              <span className="flex w-full flex-1 flex-col items-start gap-3 p-6 max-md:p-5">
                <span className="flex w-full items-center gap-3">
                  <Picto icon={m.icon} pictogram={m.pictogram} size="sm" />
                  <span className="ld-h4 min-w-0 flex-1">{m.title}</span>
                  <ShipChip settings={site.settings} status={m.status} />
                </span>
                <span className="ld-small text-muted">{m.body}</span>
                {m.comingNote ? (
                  <span className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                    {m.comingNote}
                    <Status kind="coming">{site.settings.land.status.coming}</Status>
                  </span>
                ) : null}
                <WhoChips settings={site.settings} who={m.who} />
                <MoreLabel className="mt-auto pt-1 text-[14px]">{m.linkLabel}</MoreLabel>
              </span>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** `moduleTour` — the platform page: one band per part, numbered, with its features and its shots. */
export function ModuleTour({ section, site }: SectionProps<ModuleTourSection>) {
  const id = section.anchor ?? section._key;
  const [first, ...rest] = section.shots;
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className={cn("ld-frow items-start!", section.flip && "flip")}>
        <div className="ld-ftext">
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden="true" className="ld-stat-v text-[40px]! text-mark">
              {section.number}
            </span>
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <ShipChip settings={site.settings} status={section.status} />
          </div>
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <ul className="flex w-full flex-col">
            {section.features.map((f) => (
              <li key={f.title} className="flex flex-col gap-1 border-t border-separator py-4">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="ld-h4">{f.title}</span>
                  <ShipChip settings={site.settings} status={f.status} />
                </span>
                <span className="ld-small text-muted">{f.body}</span>
              </li>
            ))}
          </ul>
          <WhoChips settings={site.settings} who={section.who} />
          {section.tourLink ? (
            <More href={section.tourLink.href}>{section.tourLink.label}</More>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {first ? (
            <MediaBlock
              locale={site.locale}
              media={{ shot: first, photo: section.photo }}
              settings={site.settings}
            />
          ) : section.photo ? (
            <Photo locale={site.locale} photo={section.photo} ratio="4 / 3" />
          ) : null}
          {rest.length ? (
            <div className={cn("grid gap-6", rest.length > 1 && "sm:grid-cols-2")}>
              {rest.map((s) => (
                <Shot key={s.src} shot={s} sizes="320px" words={site.settings.land.status} />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

/**
 * `productBand` — a band for a product shown before it is on general sale. Its action is an
 * outline button: never the page's lime action.
 */
export function ProductBand({ section, site }: SectionProps<ProductBandSection>) {
  const id = section.anchor ?? section._key;
  const hasMedia = Boolean(section.shot || section.photo);
  return (
    <Section head={false} id={id} tone={section.tone ?? "night"}>
      <div className={cn(hasMedia && "ld-frow")}>
        <div className="ld-ftext">
          <div className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.badges?.map((b) => (
              <Status key={b.label} kind={b.kind}>
                {b.label}
              </Status>
            ))}
          </div>
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          <p className="ld-lead text-muted">{section.body}</p>
          {section.points?.length ? (
            <ul className="grid w-full gap-5 sm:grid-cols-2">
              {section.points.map((p) => (
                <li key={p.title} className="flex gap-3">
                  <Picto icon={p.icon} pictogram={p.pictogram} size="sm" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="ld-h4">{p.title}</span>
                    <span className="ld-small text-muted">{p.body}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="ld-actions">
            {section.cta ? (
              <Cta href={section.cta.href} size="lg" variant="outline">
                {section.cta.label}
              </Cta>
            ) : null}
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          </div>
        </div>
        {hasMedia ? (
          <MediaBlock locale={site.locale} media={section} settings={site.settings} />
        ) : null}
      </div>
    </Section>
  );
}

export const LAND_PLATFORM = {
  featureRow: FeatureRow,
  moduleGrid: ModuleGrid,
  moduleTour: ModuleTour,
  productBand: ProductBand,
};
