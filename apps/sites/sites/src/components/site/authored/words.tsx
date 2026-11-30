import type { PublicSiteSection, SiteLocale, SiteText } from "@academorix/domain";
import { Fragment, type ReactNode } from "react";

import { dirFor } from "@/src/functions/site-url.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";

/*
 * The academy's words in the sections it writes (sites revamp, 14 Nov 2026). A text missing in the
 * visited language shows in the default one, marked with its own `lang` (and direction), so the
 * right face and reading order apply; one quiet line on the page says so (canvas SiteStates,
 * "Untranslated text"). Every word stays React text, never HTML.
 */

/** The language a text is shown in at `ctx.locale`, or null when it has nothing to show. */
export function shownIn(
  ctx: Pick<SiteCtx, "locale" | "fallback">,
  v: SiteText | null | undefined,
): SiteLocale | null {
  if (!v) return null;
  if (v[ctx.locale]?.trim()) return ctx.locale;
  if (v[ctx.fallback]?.trim()) return ctx.fallback;
  const any = (Object.keys(v) as SiteLocale[]).find((l) => v[l]?.trim());
  return any ?? null;
}

/**
 * Words that read the same in any language ("1:10", "2014", "300+") are never "missing": only a
 * text with letters in it counts.
 */
const LETTERS = /\p{L}/u;
const missing = (ctx: Pick<SiteCtx, "locale" | "fallback">, v: SiteText | null | undefined) => {
  const l = shownIn(ctx, v);
  return !!l && l !== ctx.locale && LETTERS.test(v?.[l] ?? "");
};

/** Every text of a section the academy writes (the kinds drawn in this folder's sections). */
export function authoredTexts(s: PublicSiteSection): (SiteText | undefined)[] {
  switch (s.kind) {
    case "text":
      return [s.title, s.body];
    case "features":
      return [s.title, s.intro, ...s.items.flatMap((i) => [i.title, i.body])];
    case "numbers":
      return s.items.flatMap((i) => [i.value, i.label]);
    case "faq":
      return [s.title, ...s.items.flatMap((i) => [i.question, i.answer])];
    case "cta":
      return [s.title, s.body, s.link?.label, s.secondary?.label];
    case "contact":
      return [s.title, s.address, s.city, s.region];
    case "events":
      return [
        s.title,
        ...s.items.flatMap((e) => [e.title, e.description, e.venue, e.address, e.city]),
      ];
    default:
      return [];
  }
}

/**
 * The quiet line, once per page: in the first section the academy wrote whose words are not all in
 * the visited language (`page`: in this section when any of the page's are, for a section that
 * draws the head of the whole page). Nothing on a page in the default language.
 */
export function FallbackLine({
  ctx,
  s,
  page,
}: {
  ctx: SiteCtx;
  s: PublicSiteSection;
  page?: boolean;
}) {
  if (ctx.locale === ctx.fallback) return null;
  const lead = ctx.page.sections.find((x) => authoredTexts(x).some((v) => missing(ctx, v)));
  if (!lead || (!page && lead.id !== s.id)) return null;
  const from =
    authoredTexts(lead)
      .map((v) => (missing(ctx, v) ? shownIn(ctx, v) : null))
      .find(Boolean) ?? ctx.fallback;
  // The line is written in the visitor's language and names the language the words show in; a
  // language the catalogue has no line for (or the visitor's own) says nothing rather than a blank.
  const line = from === ctx.locale ? undefined : ctx.words.sections.fallback[from];
  if (!line) return null;
  return (
    <p className="st-fallback">
      <Ic name="globe" size={14} />
      <span>{line}</span>
    </p>
  );
}

/**
 * One text of the academy's, as React text. When it falls back to another language it is wrapped
 * in a span with that language and its direction.
 */
export function W({ ctx, v }: { ctx: SiteCtx; v: SiteText | null | undefined }): ReactNode {
  const l = shownIn(ctx, v);
  if (!l || !v) return null;
  const text = v[l]?.trim() ?? "";
  if (l === ctx.locale) return text;
  return (
    <span dir={dirFor(l)} lang={l}>
      {text}
    </span>
  );
}

/** The language attributes for a block whose words fell back (a paragraph, an answer). */
export function langOf(ctx: SiteCtx, v: SiteText | null | undefined) {
  const l = shownIn(ctx, v);
  return l && l !== ctx.locale ? { lang: l, dir: dirFor(l) } : {};
}

type Block = { list: false; lines: string[] } | { list: true; items: string[] };

const BULLET = /^\s*[-•]\s+/;

/**
 * A body the academy typed, as blocks: a blank line starts a paragraph, a single line break stays
 * a line break, and a paragraph whose every line starts with "- " or "• " is a bulleted list.
 */
export function blocks(body: string): Block[] {
  return body
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    )
    .filter((lines) => lines.length > 0)
    .map((lines): Block =>
      lines.every((l) => BULLET.test(l))
        ? { list: true, items: lines.map((l) => l.replace(BULLET, "")) }
        : { list: false, lines },
    );
}

/** A body as paragraphs and lists, in the language it is shown in. */
export function Body({
  ctx,
  v,
  className,
}: {
  ctx: SiteCtx;
  v: SiteText | null | undefined;
  className?: string;
}) {
  const l = shownIn(ctx, v);
  if (!l || !v) return null;
  const attrs = langOf(ctx, v);
  return (
    <>
      {blocks(v[l] ?? "").map((b, i) =>
        b.list ? (
          <ul className={className} key={i} {...attrs}>
            {b.items.map((it, j) => (
              <li key={j}>{it}</li>
            ))}
          </ul>
        ) : (
          <p className={className} key={i} {...attrs}>
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j ? <br /> : null}
                {line}
              </Fragment>
            ))}
          </p>
        ),
      )}
    </>
  );
}
