/**
 * The body of the sports pages in the 2026-11 design. Everything that describes a sport (its
 * words, capabilities, boards, belts, attribute set, the sports under each kind of board) is read
 * from the sport registry in `@academorix/domain` by key; the sections carry only the marketing
 * words. Server components.
 */
import { REGISTRY_SPORTS, TERMINOLOGY_KEYS, sport, type AttributeDef } from "@academorix/domain";
import { beltSwatch } from "@academorix/brand/card-frames";
import type { PictogramName } from "@academorix/brand/pictograms";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { localePath } from "@/lib/i18n/locale";
import {
  getAll,
  type CardGallerySection,
  type IconKey,
  type PersonaKey,
  type PlayerCardSection,
  type ProductShot,
  type SportAttributesSection,
  type SportCompetitionSection,
  type SportDirectorySection,
  type SportFactsSection,
  type SportFeature,
  type SportFeaturesSection,
  type SportGroupsSection,
  type SportLinksSection,
  type SportPoint,
  type SportRegistrySection,
  type SportRolesSection,
  type SportStudioModesSection,
  type SportStudioSection,
  type SportTerminologySection,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Eyebrow, Head, MoreLabel, Picto, Section, Status, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { Photo } from "../../kit/photo";
import { Shot, type StatusWords } from "../../kit/shot";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps, SiteContext } from "../types";

/* ------------------------------------------------------------------------------- small parts */

const COLS: Record<2 | 3 | 4, string> = { 2: "c2", 3: "", 4: "c4" };

/** Short points behind the slanted tick; a part that is not shipped carries its status chip. */
function Points({
  items,
  words,
  className,
}: {
  items: readonly SportPoint[];
  words: StatusWords;
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <ul className={cn("ld-checks", className)}>
      {items.map((p) => (
        <li key={p.text}>
          <span>
            {p.text}
            {p.status && p.status !== "shipped" ? (
              <Status className="ms-2 align-middle" kind={p.status}>
                {words[p.status]}
              </Status>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Numbered lines (the lime-tinted numerals of `.ld-next`); `title` is a bold lead-in. */
function Numbered({
  items,
  className,
}: {
  items: readonly (string | { title: string; body: string })[];
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <ol className={cn("ld-next", className)}>
      {items.map((it) =>
        typeof it === "string" ? (
          <li key={it}>
            <span className="pt-1">{it}</span>
          </li>
        ) : (
          <li key={it.title}>
            <span className="pt-1">
              <strong className="font-semibold text-foreground">{it.title}</strong>{" "}
              <span className="text-muted">{it.body}</span>
            </span>
          </li>
        ),
      )}
    </ol>
  );
}

/** A feature card: its pictogram or icon, a title, one or two sentences, its status. */
function FeatureCard({
  item,
  words,
  plain,
}: {
  item: SportFeature;
  words: StatusWords;
  plain?: boolean;
}) {
  return (
    <li className={cn("ld-feat", plain && "plain")}>
      <Picto icon={item.icon} pictogram={item.pictogram} />
      <h3 className="ld-h3">{item.title}</h3>
      <p className="ld-small">{item.body}</p>
      {item.status && item.status !== "shipped" ? (
        <Status kind={item.status}>{words[item.status]}</Status>
      ) : null}
    </li>
  );
}

/** The words of a feature row: eyebrow, title, a lead and its points. */
function RowText({
  eyebrow,
  title,
  mark,
  body,
  points,
  words,
  id,
  children,
}: {
  eyebrow?: string;
  title: string;
  mark?: string;
  body: string;
  points?: readonly SportPoint[];
  words: StatusWords;
  id: string;
  children?: ReactNode;
}) {
  return (
    <div className="ld-ftext">
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      <Title id={id} mark={mark}>
        {title}
      </Title>
      <p className="ld-lead text-muted">{body}</p>
      {points?.length ? <Points className="mt-2" items={points} words={words} /> : null}
      {children}
    </div>
  );
}

/** The picture of a feature row: a shot, a library photo, or the photo with the shot over it. */
function RowPicture({
  shot,
  photo,
  site,
}: {
  shot?: ProductShot;
  photo?: SportGroupsSection["photo"];
  site: SiteContext;
}) {
  const words = site.settings.land.status;
  if (shot && photo)
    return (
      <div className="relative min-w-0 pb-10">
        <Photo locale={site.locale} photo={photo} ratio="4 / 3" />
        <Shot
          caption={false}
          className="absolute -bottom-2 end-4 w-[58%]"
          shot={shot}
          sizes="320px"
          words={words}
        />
      </div>
    );
  if (shot)
    return (
      <div className="min-w-0">
        <Shot shot={shot} sizes="(max-width: 899px) 92vw, 680px" words={words} />
      </div>
    );
  if (photo)
    return (
      <div className="min-w-0">
        <Photo locale={site.locale} photo={photo} ratio="4 / 3" />
      </div>
    );
  return null;
}

/** The sport documents of this locale by slug: the pages that exist, their titles and pictograms. */
async function sportDocs(site: SiteContext) {
  return new Map((await getAll("sport", site.locale)).map((d) => [d.slug, d]));
}

/* -------------------------------------------------------------------------------- the index */

/**
 * `sportDirectory` — a tile per registry sport: the sport's pictogram and name, its four main
 * words and its first capabilities from the registry, the line about its card, and a link to its
 * page (only when the page exists). The universal profile closes the grid.
 */
export async function SportDirectory({ section, site }: SectionProps<SportDirectorySection>) {
  const docs = await sportDocs(site);
  const capability = new Map(section.capabilities.map((c) => [c.key, c.label]));
  const generic = sport(null).terminology;
  return (
    <Section section={section}>
      <ul className="ld-fgrid c4">
        {section.items.map((item) => {
          const cfg = sport(item.sport);
          const doc = docs.get(item.sport);
          const w = cfg.terminology;
          const keys: readonly string[] = item.show?.length
            ? item.show.filter((c) => (cfg.capabilities as readonly string[]).includes(c))
            : cfg.capabilities;
          const caps = keys
            .map((c) => capability.get(c))
            .filter((c): c is string => Boolean(c))
            .slice(0, 3);
          const inner = (
            <>
              <Picto pictogram={doc?.pictogram} />
              <h3 className="ld-h3">{doc?.title ?? site.sportNames[item.sport] ?? cfg.name}</h3>
              <p className="ld-small -mt-1 text-muted">
                {[w.event, w.training, w.venue, w.squad].join(" · ")}
              </p>
              <p className="ld-small">{item.card}</p>
              {caps.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {caps.map((c) => (
                    <li
                      key={c}
                      className="rounded-(--radius) bg-surface-secondary px-2 py-0.5 text-xs font-medium text-foreground"
                    >
                      {c}
                    </li>
                  ))}
                </ul>
              ) : null}
              {doc ? <MoreLabel className="mt-auto pt-3">{item.linkLabel}</MoreLabel> : null}
            </>
          );
          return (
            <li key={item.sport} className="contents">
              {doc ? (
                <SmartLink
                  className="ld-feat"
                  href={localePath(`/sports/${doc.slug}`, site.locale)}
                  icon={false}
                >
                  {inner}
                </SmartLink>
              ) : (
                <div className="ld-feat">{inner}</div>
              )}
            </li>
          );
        })}
        {section.other ? (
          <li className="contents">
            <SmartLink
              className="ld-feat bg-surface-secondary min-[1100px]:col-span-2"
              href={section.other.link.href}
              icon={false}
            >
              <Picto pictogram="sport-other" />
              <h3 className="ld-h3">{section.other.title}</h3>
              <p className="ld-small -mt-1 text-muted">
                {[generic.event, generic.training, generic.venue, generic.squad].join(" · ")}
              </p>
              <p className="ld-small">{section.other.body}</p>
              <MoreLabel className="mt-auto pt-3">{section.other.link.label}</MoreLabel>
            </SmartLink>
          </li>
        ) : null}
      </ul>
    </Section>
  );
}

/** `cardGallery` — the cards of several sports side by side (one shot), and short points under it. */
export function CardGallery({ section, site }: SectionProps<CardGallerySection>) {
  return (
    <Section section={section}>
      {section.shot ? (
        <Shot
          shot={section.shot}
          sizes="(max-width: 1240px) 92vw, 1200px"
          words={site.settings.land.status}
        />
      ) : null}
      {section.points?.length ? (
        <ul className="ld-fgrid mt-12">
          {section.points.map((p) => (
            <li key={p.title} className="ld-feat plain">
              <h3 className="ld-h3">{p.title}</h3>
              <p className="ld-small">{p.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

/** `sportStudioModes` — Coach Studio's three kinds of board, each with its sports from the registry. */
export function SportStudioModes({ section, site }: SectionProps<SportStudioModesSection>) {
  return (
    <Section section={section}>
      <ul className="ld-fgrid">
        {section.items.map((m) => {
          const sports = REGISTRY_SPORTS.filter((k) => sport(k).studio.mode === m.mode).map(
            (k) => site.sportNames[k] ?? sport(k).name,
          );
          return (
            <li key={m.mode} className="ld-feat">
              <Picto icon={m.icon} pictogram={m.pictogram} />
              <h3 className="ld-h3">{m.title}</h3>
              <p className="ld-small">{m.body}</p>
              {sports.length ? (
                <p className="mt-auto text-xs leading-relaxed font-medium text-foreground">
                  {sports.join(" · ")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** `sportRegistry` — one registry for every academy, beside the card for a sport not built in. */
export function SportRegistry({ section }: SectionProps<SportRegistrySection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} section={section}>
      <div className="ld-split items-start">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
          ) : null}
          <p className="ld-lead text-muted">{section.body}</p>
          {section.points?.length ? (
            <ul className="ld-checks mt-2">
              {section.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex flex-col items-start gap-4 rounded-(--radius-lg) bg-surface p-6 shadow-(--surface-shadow) min-[900px]:p-8">
          {section.aside.eyebrow ? <Eyebrow>{section.aside.eyebrow}</Eyebrow> : null}
          <h3 className="ld-h3">{section.aside.title}</h3>
          <ul className="ld-checks">
            {section.aside.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          {section.aside.link ? (
            <Cta className="mt-2" href={section.aside.link.href} variant="outline">
              {section.aside.link.label}
            </Cta>
          ) : null}
        </div>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------------ a sport page */

/**
 * `sportFacts` — a sport's facts at a glance: the head, then each fact on its own card (a big
 * figure and its line). The figures are registry counts written into the document.
 */
export function SportFacts({ section }: SectionProps<SportFactsSection>) {
  return (
    <Section section={section} tight>
      <dl className="grid grid-cols-2 gap-4 min-[900px]:grid-cols-4 min-[900px]:gap-6">
        {section.items.map((f) => (
          <div
            key={f.label}
            className="flex flex-col gap-1.5 rounded-(--radius-lg) bg-surface p-5 shadow-(--surface-shadow)"
          >
            <dt className="ld-small order-2 text-muted">{f.label}</dt>
            <dd className="ld-stat-v order-1">{f.value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/** Where each role's page lives and the icon on its card; the words come from `siteSettings`. */
const ROLE: Record<
  PersonaKey,
  { icon: IconKey; href: string; land: "owner" | "coach" | "family" | "athlete" }
> = {
  owner: { icon: "chartLine", href: "/solutions/academy-owners", land: "owner" },
  coach: { icon: "flag", href: "/solutions/coaches", land: "coach" },
  parent: { icon: "heart", href: "/solutions/families", land: "family" },
  athlete: { icon: "medal", href: "/solutions/athletes", land: "athlete" },
};

/**
 * `sportRoles` — the same programme seen by the owner, the coach, the family and the athlete: a
 * card each, topped by the sport's tint, linking to the role's page. `compact`: a short card per
 * role (its points read as one sentence) with no link.
 */
export function SportRoles({ section, site }: SectionProps<SportRolesSection>) {
  const t = site.settings.labels.sports;
  if (section.compact)
    return (
      <Section section={section}>
        <ul className="ld-fgrid c4">
          {section.items.map((item) => {
            const r = ROLE[item.role];
            return (
              <li key={item.role} className="ld-feat">
                <Picto icon={r.icon} />
                <Eyebrow>{item.label ?? site.settings.land.roles[r.land]}</Eyebrow>
                <h3 className="ld-h3">{item.headline}</h3>
                <p className="ld-small">{item.points.join(" ")}</p>
              </li>
            );
          })}
        </ul>
      </Section>
    );
  return (
    <Section section={section}>
      <ul className="ld-fgrid c4">
        {section.items.map((item) => {
          const r = ROLE[item.role];
          return (
            <li key={item.role} className="contents">
              <SmartLink
                className="ld-feat overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-(--sport-tint,var(--mark))"
                href={localePath(r.href, site.locale)}
                icon={false}
              >
                <Picto icon={r.icon} />
                <Eyebrow>{item.label ?? site.settings.land.roles[r.land]}</Eyebrow>
                <h3 className="ld-h3">{item.headline}</h3>
                <ul className="ld-checks text-muted">
                  {item.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <MoreLabel className="mt-auto pt-3">
                  {item.linkLabel ?? fill(t.forRole, { plural: t.roles[item.role].plural })}
                </MoreLabel>
              </SmartLink>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** `sportGroups` — how a sport's groups are run: words beside a shot or a photo. */
export function SportGroups({ section, site }: SectionProps<SportGroupsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} section={section}>
      <div className={cn("ld-frow", section.flip && "flip")}>
        <RowText
          body={section.body}
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          mark={section.titleMark}
          points={section.points}
          title={section.title}
          words={site.settings.land.status}
        />
        <RowPicture photo={section.photo} shot={section.shot} site={site} />
      </div>
    </Section>
  );
}

/** `sportStudio` — the sport's Coach Studio board: words beside the board's shot. */
export function SportStudio({ section, site }: SectionProps<SportStudioSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  if (!section.shot && !section.photo)
    return (
      <Section head={false} section={section}>
        <div className="ld-split items-start">
          <div className="ld-ftext">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
            <p className="ld-lead text-muted">{section.body}</p>
          </div>
          <div className="rounded-(--radius-lg) bg-surface p-6 shadow-(--surface-shadow) min-[900px]:p-8">
            <Points items={section.points ?? []} words={words} />
          </div>
        </div>
      </Section>
    );
  return (
    <Section head={false} section={section}>
      <div className={cn("ld-frow", section.flip && "flip")}>
        <RowText
          body={section.body}
          eyebrow={section.eyebrow}
          id={`${id}-heading`}
          mark={section.titleMark}
          points={section.points}
          title={section.title}
          words={words}
        />
        <RowPicture photo={section.photo} shot={section.shot} site={site} />
      </div>
    </Section>
  );
}

/** The sport's belt order from the registry: each belt as its band, with its stripes. */
function Belts({ sportKey, words }: { sportKey: string; words: { stripes: string; top: string } }) {
  const attrs = sport(sportKey).attributeSet.attributes;
  const order = attrs.find((a) => a.type === "select" && a.options?.length)?.options ?? [];
  const stripes = attrs.find((a) => a.type === "number")?.max ?? 0;
  if (!order.length) return null;
  const tip = beltSwatch(order.at(-1));
  const mark = beltSwatch(order[0]);
  return (
    <ol className="mb-10 grid grid-cols-4 gap-x-2 gap-y-5 min-[900px]:grid-cols-8">
      {order.map((belt, i) => {
        const top = i === order.length - 1;
        return (
          <li key={belt} className="flex flex-col gap-1.5">
            <span
              aria-hidden="true"
              className="flex h-5 justify-end overflow-hidden rounded-sm shadow-[inset_0_0_0_1px_var(--border)]"
              style={{ background: beltSwatch(belt) ?? undefined }}
            >
              {top ? null : (
                <span
                  className="flex w-6 items-center justify-center gap-[3px] me-2"
                  style={{ background: tip ?? undefined }}
                >
                  {Array.from({ length: stripes }, (_, s) => (
                    <i key={s} className="h-3 w-[3px]" style={{ background: mark ?? undefined }} />
                  ))}
                </span>
              )}
            </span>
            <span className="text-sm font-semibold">{belt}</span>
            <span className="text-xs text-muted">
              {top ? words.top : fill(words.stripes, { count: stripes })}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * `sportCompetition` — how a sport competes or grades. With `points` and one shot: the words
 * beside the shot. Otherwise the head, the belt order (karate), numbered steps beside a shot or
 * two shots side by side (the second with its words under it), then the cards.
 */
export function SportCompetition({ section, site }: SectionProps<SportCompetitionSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const shots = section.shots ?? [];
  const items = section.items ?? [];
  if (section.points?.length && shots.length === 1 && !section.steps?.length && !items.length)
    return (
      <Section head={false} section={section}>
        <div className="ld-frow">
          <RowText
            body={section.lede ?? ""}
            eyebrow={section.eyebrow}
            id={`${id}-heading`}
            mark={section.titleMark}
            points={section.points}
            title={section.title ?? ""}
            words={words}
          />
          <RowPicture shot={shots[0]} site={site} />
        </div>
      </Section>
    );
  const [first, second] = shots;
  return (
    <Section section={section}>
      {section.belts ? <Belts sportKey={section.sport} words={section.belts} /> : null}
      {section.steps?.length ? (
        <div className="ld-split items-start">
          <Numbered items={section.steps} />
          {first ? (
            <Shot shot={first} sizes="(max-width: 899px) 92vw, 560px" words={words} />
          ) : null}
        </div>
      ) : first ? (
        <div
          className={cn(
            "grid items-start gap-(--ld-col-gap)",
            second && "min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
          )}
        >
          <Shot shot={first} sizes="(max-width: 899px) 92vw, 680px" words={words} />
          {second ? (
            <div className="flex flex-col gap-6">
              <Shot shot={second} sizes="(max-width: 899px) 92vw, 480px" words={words} />
              {section.aside ? (
                <div className="flex flex-col gap-2">
                  <h3 className="ld-h3">{section.aside.title}</h3>
                  <p className="ld-small text-muted">{section.aside.body}</p>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {items.length ? (
        <ul className={cn("ld-fgrid", shots.length ? "mt-12" : "", items.length === 4 && "c4")}>
          {items.map((it) => (
            <FeatureCard key={it.title} item={it} plain={shots.length > 0} words={words} />
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

/**
 * `playerCard` — the sport's card: the shot (the card as staff or a family see it) beside the
 * words, the numbered rules and who sees numbers by age. Usually on night.
 */
export function PlayerCardBlock({ section, site }: SectionProps<PlayerCardSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} section={section}>
      <div className={cn("ld-frow", !section.cardEnd && "flip")}>
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
          ) : null}
          {section.body ? <p className="ld-lead text-muted">{section.body}</p> : null}
          {section.list === "checks" ? (
            <ul className="ld-checks mt-2">
              {section.points.map((p) => (
                <li key={p}>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Numbered className="mt-2" items={section.points} />
          )}
          {section.ageRule ? <p className="ld-small text-muted">{section.ageRule}</p> : null}
        </div>
        {section.shot ? (
          <div
            className={cn(
              "mx-auto w-full min-w-0",
              section.shot.frame === "detail" ? "max-w-[400px]" : "max-w-[520px]",
            )}
          >
            <Shot
              shot={section.shot}
              sizes="(max-width: 899px) 92vw, 520px"
              words={site.settings.land.status}
            />
          </div>
        ) : null}
      </div>
    </Section>
  );
}

/**
 * `sportTerminology` — the sport's words: the head and an example sentence beside a table of the
 * general word and the sport's own, read from the registry.
 */
export function SportTerminology({ section, doc, site }: SectionProps<SportTerminologySection>) {
  const id = section.anchor ?? section._key;
  const t = site.settings.labels.sports;
  const words = sport(section.sport).terminology;
  const name = doc._type === "sport" ? doc.title : (site.sportNames[section.sport] ?? "");
  const rows = section.rows?.length ? section.rows : TERMINOLOGY_KEYS;
  if (section.layout === "chips")
    return (
      <Section head={false} section={section}>
        <div className="ld-split items-center">
          <div className="ld-ftext">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {section.title ? (
              <Title id={`${id}-heading`} mark={section.titleMark}>
                {section.title}
              </Title>
            ) : null}
            {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
            <ul aria-label={fill(t.termCaption, { sport: name })} className="flex flex-wrap gap-2">
              {rows.map((k) => (
                <li
                  key={k}
                  className="rounded-(--radius) bg-surface-secondary px-2 py-0.5 text-xs font-medium text-foreground"
                >
                  {words[k]}
                </li>
              ))}
            </ul>
          </div>
          <figure className="flex w-full max-w-[520px] flex-col gap-3">
            {section.exampleCaption ? (
              <figcaption className="ld-label text-muted">{section.exampleCaption}</figcaption>
            ) : null}
            <div className="flex flex-col gap-1.5 rounded-(--radius-lg) bg-surface p-5 shadow-(--surface-shadow)">
              {section.messageFrom ? (
                <p className="flex items-baseline gap-2 text-sm">
                  <span className="font-semibold">{section.messageFrom}</span>
                  {section.messageTime ? (
                    <span className="text-xs text-muted tabular-nums">{section.messageTime}</span>
                  ) : null}
                </p>
              ) : null}
              <blockquote className="text-sm leading-relaxed text-pretty">
                {section.example}
              </blockquote>
            </div>
          </figure>
        </div>
      </Section>
    );
  return (
    <Section head={false} section={section}>
      <div className="ld-split items-start">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title}
            </Title>
          ) : null}
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <figure className="mt-2 flex w-full flex-col gap-3 rounded-(--radius-lg) bg-surface p-6 shadow-(--surface-shadow)">
            <span
              aria-hidden="true"
              className="flex gap-1 [&>i]:h-4 [&>i]:w-2 [&>i]:skew-x-(--lean) [&>i]:bg-mark"
            >
              <i />
              <i />
            </span>
            <blockquote className="text-lg leading-snug font-medium text-pretty">
              {section.example}
            </blockquote>
            {section.exampleCaption ? (
              <figcaption className="text-xs text-muted">{section.exampleCaption}</figcaption>
            ) : null}
          </figure>
        </div>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{fill(t.termCaption, { sport: name })}</caption>
          <thead>
            <tr>
              <th
                className="border-b border-separator px-3 py-3 text-start text-xs font-semibold tracking-wider text-muted uppercase"
                scope="col"
              >
                {section.generalLabel ?? t.genericTerm}
              </th>
              <th
                className="border-b-2 border-(--sport-tint,var(--mark)) px-3 py-3 text-start font-display text-base font-black italic uppercase"
                scope="col"
              >
                {section.columnLabel ?? name}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k} className="border-b border-separator">
                <th className="px-3 py-3 text-start font-normal text-muted" scope="row">
                  {section.terms?.[k] ?? t.terms[k]}
                </th>
                <td className="px-3 py-3 font-semibold">{words[k]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** How an attribute of the registry is recorded, in the site's words (when no cards are written). */
function describe(a: AttributeDef, t: SiteContext["settings"]["labels"]["sports"]): string {
  switch (a.type) {
    case "rating":
      return fill(t.rated, { min: a.min ?? 1, max: a.max ?? 99 });
    case "duration":
      return `${fill(t.timeIn, { unit: a.unit === "s" ? t.seconds : (a.unit ?? t.units) })}${a.lowerIsBetter ? t.lowerIsBetter : ""}`;
    case "select":
      return fill(t.oneOf, { options: a.options?.join(", ") ?? t.aList });
    case "number":
      return a.unit ? fill(t.numberUnit, { unit: a.unit }) : t.number;
    case "boolean":
      return t.yesNo;
  }
}

/**
 * `sportAttributes` — what is measured: cards (or, without them, the registry's attributes), then
 * how an assessment is taken, numbered.
 */
export function SportAttributes({ section, site }: SectionProps<SportAttributesSection>) {
  const t = site.settings.labels.sports;
  const attrs = sport(section.sport).attributeSet.attributes;
  return (
    <Section section={section}>
      {section.cards?.length ? (
        <ul className="ld-fgrid">
          {section.cards.map((c) =>
            c.icon || c.pictogram ? (
              <li key={c.title} className="ld-feat">
                <Picto icon={c.icon} pictogram={c.pictogram} />
                <h3 className="ld-h3">{c.title}</h3>
                <p className="ld-small">{c.body}</p>
              </li>
            ) : (
              <li key={c.title} className="ld-feat gap-1 p-5">
                <h3 className="ld-h4">{c.title}</h3>
                <p className="ld-small">{c.body}</p>
              </li>
            ),
          )}
        </ul>
      ) : (
        <ul className="ld-fgrid">
          {attrs.map((a) => (
            <li key={a.key} className="ld-feat gap-1 p-5">
              <h3 className="ld-h4">{a.label}</h3>
              <p className="ld-small">{describe(a, t)}</p>
            </li>
          ))}
        </ul>
      )}
      <Numbered className="mt-10 max-w-[680px]" items={section.howAssessed ?? []} />
      {section.note ? (
        <p className="ld-small mt-6 max-w-[680px]">
          <strong className="font-semibold text-foreground">{section.note.title}</strong>{" "}
          <span className="text-muted">{section.note.body}</span>
        </p>
      ) : null}
    </Section>
  );
}

/** `sportFeatures` — cards with a status each (apps for a sport, tournaments). */
export function SportFeatures({ section, site }: SectionProps<SportFeaturesSection>) {
  const words = site.settings.land.status;
  return (
    <Section section={section}>
      <ul className={cn("ld-fgrid", COLS[section.columns ?? 3])}>
        {section.items.map((it) => (
          <FeatureCard key={it.title} item={it} words={words} />
        ))}
      </ul>
    </Section>
  );
}

/**
 * `sportLinks` — the solution pages for this sport as wide link cards: one card takes the whole
 * width with a display title; two sit side by side.
 */
export function SportLinks({ section }: SectionProps<SportLinksSection>) {
  const one = section.items.length === 1;
  return (
    <Section head={!one} section={section}>
      <ul className={cn("grid gap-6", !one && "min-[900px]:grid-cols-2")}>
        {section.items.map((l) => (
          <li key={l.href} className="contents">
            <SmartLink
              className="ld-feat flex-row flex-wrap items-center gap-x-6 gap-y-4 min-[900px]:flex-nowrap"
              href={l.href}
              icon={false}
            >
              <Picto
                icon={l.icon}
                pictogram={l.pictogram as PictogramName | undefined}
                size={one ? "lg" : undefined}
              />
              <span className="flex min-w-0 flex-1 basis-56 flex-col gap-2">
                {l.eyebrow ? <Eyebrow>{l.eyebrow}</Eyebrow> : null}
                {one ? (
                  <Title as="h2" size="h2">
                    {l.title}
                  </Title>
                ) : (
                  <h3 className="ld-h3">{l.title}</h3>
                )}
                <p className="ld-small">{l.body}</p>
              </span>
              <MoreLabel className="shrink-0">{l.linkLabel}</MoreLabel>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}
