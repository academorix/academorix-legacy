/**
 * A live shot's markup, made safe to sit inside a card that is itself a link.
 *
 * A product screen drawn live is the console's own markup, which has links in it (`<a>`). The screen
 * is decoration (`aria-hidden`, `inert`: nothing in it can be focused or pressed), and many of the
 * cards that show one (a template, a release, a sport) are one link as a whole. An `<a>` inside an
 * `<a>` is invalid HTML: the browser's parser closes the outer one, the tree no longer matches the
 * server's, and React answers with a hydration error (418). So the anchors of a shot are drawn as
 * `<span data-a>`: the same classes, styles and other attributes; `href`, `target`, `rel` and
 * `download` dropped (a span has none; `data-a-link` remembers that the anchor had an address, which
 * the CSS in kit-rules.css uses to keep a link's underline). Done once per shot, in `LiveShot`, for
 * every caller, so no card wrapper has to know.
 */

const ATTRIBUTE = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
/** The attributes a `<span>` has no use for. */
const DROPPED = new Set(["href", "target", "rel", "download", "hreflang", "ping", "type"]);

const TOKEN = new RegExp(
  `<(/?)(svg|a)(?=[\\s/>])((?:\\s+[^\\s"'<>/=]+(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?)*)\\s*(/?)>`,
  "g",
);

export function inertAnchors(html: string): string {
  if (!html.includes("<a")) return html;
  // An `a` inside an `svg` element is the SVG's own anchor: it cannot nest in an HTML one and a span
  // would be invalid there, so it stays. `open` records, per open anchor, whether it was changed.
  let svg = 0;
  const open: boolean[] = [];
  return html.replace(
    TOKEN,
    (whole, close: string, tag: string, attrs: string, selfClosing: string) => {
      if (tag === "svg") {
        if (!selfClosing) svg += close ? -1 : 1;
        return whole;
      }
      if (close) return open.pop() ? "</span>" : whole;
      if (svg > 0) {
        open.push(false);
        return whole;
      }
      open.push(true);
      let kept = "";
      let linked = false;
      for (const m of attrs.matchAll(ATTRIBUTE)) {
        const name = m[1]!;
        if (name.toLowerCase() === "href") linked = true;
        if (DROPPED.has(name.toLowerCase())) continue;
        const value = m[2] ?? m[3] ?? m[4];
        kept += value === undefined ? ` ${name}` : ` ${name}="${value.replaceAll('"', "&quot;")}"`;
      }
      return `<span data-a=""${linked ? ' data-a-link=""' : ""}${kept}>`;
    },
  );
}
