import { SaxesParser, type SaxesAttributeNS, type SaxesTagNS } from "saxes";

/*
 * SVG logo sanitiser (backlog V10). SECURITY-SENSITIVE: needs an independent security review
 * before the `branding.svgLogo` flag is turned on anywhere (see README.md "SVG logos").
 *
 * An SVG is a program: it can carry scripts, event handlers, HTML (`foreignObject`), links to
 * other hosts and to local files, and entity tricks. A virus scan does not look for any of that.
 * So an uploaded SVG is never stored as sent. It is parsed with a strict XML parser and REBUILT
 * from an allow-list: only known drawing elements and attributes are written back, by our own
 * serialiser, with every value escaped again. Anything not on the list is dropped; nothing is
 * "cleaned in place", so a trick the parser and a browser read differently has nothing to hide in.
 *
 *   refused (nothing stored)  not UTF-8, compressed, larger than MAX_SVG_BYTES, a DOCTYPE with an
 *                             internal subset (entity definitions), not well-formed XML, a root
 *                             that is not <svg> in the SVG namespace, no usable size, too many
 *                             or too deeply nested elements, nothing left to draw.
 *   dropped (rest kept)       script, foreignObject, image, a, animation (animate / set …),
 *                             iframe / object / embed / audio / video, metadata, any element of
 *                             another namespace, processing instructions (xml-stylesheet),
 *                             comments, every `on…` handler, every attribute not on the list,
 *                             every link that is not a same-document `#id`, every value or style
 *                             sheet that names a URL, a `data:` / `javascript:` address, an
 *                             at-rule or a backslash escape.
 *
 * The output is canonical: sanitising it again gives the same bytes (`completeUpload` relies on
 * that to prove the stored object went through here).
 */

export const SVG_MIME = "image/svg+xml";
/** A logo is small; half a megabyte is far beyond any hand-made or exported mark. */
export const MAX_SVG_BYTES = 512 * 1024;
const MAX_ELEMENTS = 5_000;
const MAX_DEPTH = 64;
const MAX_USE = 500;

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

export type SvgRefusal =
  | "too_large"
  | "compressed"
  | "not_utf8"
  | "doctype"
  | "malformed"
  | "not_svg"
  | "no_size"
  | "too_complex"
  | "empty";

export type SvgSanitizeResult =
  | {
      ok: true;
      svg: Buffer;
      /** Names of what was dropped (elements, `@attributes`, `?instructions`), unique, sorted. */
      removed: string[];
    }
  | { ok: false; reason: SvgRefusal };

/** Plain words for the uploader (the console shows the message of a refused upload). */
export const SVG_REFUSAL_MESSAGE: Readonly<Record<SvgRefusal, string>> = {
  too_large: "SVG logos can be up to 512 KB",
  compressed: "Upload the SVG uncompressed (.svg, not .svgz)",
  not_utf8: "Save the SVG as UTF-8 text and try again",
  doctype:
    "This SVG defines its own entities, which we can't accept. Export it again as a plain SVG",
  malformed: "This file isn't a valid SVG. Export it again from your design tool",
  not_svg: "This file isn't an SVG image",
  no_size: "This SVG has no size. Export it with a viewBox, or a width and height",
  too_complex: "This SVG is too complex for a logo. Simplify it, or upload a PNG",
  empty: "Nothing was left to draw after removing unsafe parts. Upload a PNG instead",
};

// --- allow-lists ------------------------------------------------------------------------------------

const SHAPES = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "use"];
const DRAWABLE: ReadonlySet<string> = new Set(SHAPES);

const ELEMENTS: ReadonlySet<string> = new Set([
  "svg",
  "g",
  "defs",
  "symbol",
  "switch",
  "title",
  "desc",
  "style",
  ...SHAPES,
  "tspan",
  "textPath",
  "linearGradient",
  "radialGradient",
  "stop",
  "pattern",
  "clipPath",
  "mask",
  "marker",
  "filter",
  "feBlend",
  "feColorMatrix",
  "feComponentTransfer",
  "feComposite",
  "feConvolveMatrix",
  "feDiffuseLighting",
  "feDisplacementMap",
  "feDistantLight",
  "feDropShadow",
  "feFlood",
  "feFuncA",
  "feFuncB",
  "feFuncG",
  "feFuncR",
  "feGaussianBlur",
  "feMerge",
  "feMergeNode",
  "feMorphology",
  "feOffset",
  "fePointLight",
  "feSpecularLighting",
  "feSpotLight",
  "feTile",
  "feTurbulence",
]);

/** `<a>` is unwrapped into a plain group, so a linked logo keeps its drawing and loses the link. */
const RENAMED: Readonly<Record<string, string>> = { a: "g" };

/** Elements whose character data is kept (everywhere else text is layout whitespace, dropped). */
const TEXT_HOLDERS: ReadonlySet<string> = new Set(["text", "tspan", "textPath", "title", "desc"]);

/** The only elements that may point at another node, and only inside the same document. */
const HREF_HOLDERS: ReadonlySet<string> = new Set([
  "use",
  "textPath",
  "linearGradient",
  "radialGradient",
  "pattern",
  "filter",
]);

const ATTRIBUTES: ReadonlySet<string> = new Set(
  // identity and styling
  (
    "id class style " +
    // presentation
    "fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin " +
    "stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity opacity color display " +
    "visibility transform clip-path clip-rule mask filter font-family font-size font-style " +
    "font-weight font-variant font-stretch letter-spacing word-spacing text-anchor " +
    "text-decoration dominant-baseline alignment-baseline baseline-shift writing-mode direction " +
    "unicode-bidi stop-color stop-opacity flood-color flood-opacity lighting-color " +
    "color-interpolation color-interpolation-filters shape-rendering text-rendering " +
    "paint-order vector-effect mix-blend-mode isolation overflow marker-start marker-mid " +
    "marker-end " +
    // geometry and structure
    "x y x1 y1 x2 y2 cx cy r rx ry width height d points dx dy rotate textLength lengthAdjust " +
    "viewBox preserveAspectRatio pathLength gradientUnits gradientTransform spreadMethod fx fy " +
    "fr offset patternUnits patternContentUnits patternTransform clipPathUnits maskUnits " +
    "maskContentUnits markerUnits markerWidth markerHeight refX refY orient startOffset method " +
    "spacing " +
    // filter primitives
    "filterUnits primitiveUnits in in2 result stdDeviation mode type values tableValues slope " +
    "intercept amplitude exponent k1 k2 k3 k4 operator radius scale xChannelSelector " +
    "yChannelSelector baseFrequency numOctaves seed stitchTiles surfaceScale diffuseConstant " +
    "specularConstant specularExponent kernelMatrix order divisor bias targetX targetY edgeMode " +
    "kernelUnitLength preserveAlpha azimuth elevation z pointsAtX pointsAtY pointsAtZ " +
    "limitingConeAngle"
  ).split(" "),
);

// --- value rules ------------------------------------------------------------------------------------

/** A same-document reference: `#id`, nothing else. */
const LOCAL_REF = /^#[^\s"'<>()\\#]+$/;
/** Every `url(` must be `url(#id)` (quotes allowed). */
const LOCAL_URL = /url\(\s*(['"]?)#[^\s"'<>()\\#]+\1\s*\)/gi;
/** Functions that take an address without `url(`. */
const ADDRESS_FUNCTION = /(?:image-set|image|src|cross-fade|element|paint|expression)\s*\(/i;
/**
 * Addresses that run or embed content. Belt and braces: no kept attribute is read as an address
 * (links must be `#id`, `url()` must be `url(#id)`), so this only catches a value that some other
 * reader might treat as one. Matched after whitespace and control characters are removed, because
 * browsers ignore those inside a scheme (`java&#9;script:`).
 */
const ACTIVE_SCHEME = /(?:javascript|vbscript|livescript|data):/i;
const LENGTH = /^\d+(?:\.\d+)?(?:px|pt|pc|mm|cm|in|em|ex)?$/;
/** Whitespace, control and zero-width characters: a browser ignores them inside a scheme. */
const ignorable = (c: number) =>
  c <= 0x20 ||
  (c >= 0x7f && c <= 0x9f) ||
  (c >= 0x200b && c <= 0x200f) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0xfeff;
const squeeze = (raw: string) => {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) if (!ignorable(raw.charCodeAt(i))) out += raw[i];
  return out;
};

/**
 * Whether a presentation value or a style declaration is inert: no escape that could spell a
 * forbidden word, no address but `url(#id)`, no scheme, no binding. Used for attributes and CSS.
 */
export function inertValue(raw: string): boolean {
  if (raw.includes("\\")) return false;
  const squeezed = squeeze(raw);
  // What is left once every allowed `url(#id)` is taken out must not mention `url(` at all.
  const rest = squeezed.replace(LOCAL_URL, "");
  if (/url\(/i.test(rest)) return false;
  if (ADDRESS_FUNCTION.test(rest)) return false;
  if (ACTIVE_SCHEME.test(rest)) return false;
  if (/-moz-binding|behavior:/i.test(rest)) return false;
  return true;
}

/** A style sheet is kept only when it is inert and has no at-rule (`@import`, `@font-face` …). */
export function inertStyleSheet(css: string): boolean {
  if (css.includes("@")) return false;
  // An HTML parser would end the style element here; never let that text through.
  if (/<\/?[a-z!]/i.test(css)) return false;
  return inertValue(css);
}

// --- tree -------------------------------------------------------------------------------------------

interface Node {
  name: string;
  attrs: [string, string][];
  children: (Node | string)[];
}

// A literal carriage return is rewritten to a line feed by every XML reader, so it is always
// written as a character reference: the output then reads back as exactly the same text.
const escapeText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");
const escapeAttr = (s: string) =>
  escapeText(s).replace(/"/g, "&quot;").replace(/\t/g, "&#9;").replace(/\n/g, "&#10;");

function serialise(n: Node, root: boolean, out: string[]): void {
  out.push("<", n.name);
  if (root) out.push(` xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}"`);
  for (const [k, v] of n.attrs) out.push(" ", k, '="', escapeAttr(v), '"');
  if (!n.children.length) {
    out.push("/>");
    return;
  }
  out.push(">");
  for (const c of n.children) {
    if (typeof c === "string") out.push(escapeText(c));
    else serialise(c, false, out);
  }
  out.push("</", n.name, ">");
}

/** Root size: a viewBox of four finite numbers with a positive area, or a plain width and height. */
function hasSize(attrs: readonly [string, string][]): boolean {
  const get = (k: string) => attrs.find(([n]) => n === k)?.[1].trim();
  const box = get("viewBox")
    ?.split(/[\s,]+/)
    .map(Number);
  if (box?.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0) return true;
  const w = get("width");
  const h = get("height");
  return !!w && !!h && LENGTH.test(w) && LENGTH.test(h) && parseFloat(w) > 0 && parseFloat(h) > 0;
}

class Refused extends Error {
  constructor(readonly reason: SvgRefusal) {
    super(reason);
  }
}

/** UTF-8 text of the upload, or the refusal. */
function decode(input: Buffer): string {
  if (input.length > MAX_SVG_BYTES) throw new Refused("too_large");
  if (input.length >= 2 && input[0] === 0x1f && input[1] === 0x8b) throw new Refused("compressed");
  if (
    input.length >= 2 &&
    ((input[0] === 0xff && input[1] === 0xfe) || (input[0] === 0xfe && input[1] === 0xff))
  )
    throw new Refused("not_utf8");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input);
  } catch {
    throw new Refused("not_utf8");
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  // A declared encoding other than UTF-8 would make another reader see different characters.
  const decl = /^<\?xml[^>]*\bencoding\s*=\s*["']([^"']*)["']/i.exec(text);
  if (decl && !/^utf-?8$/i.test(decl[1]!)) throw new Refused("not_utf8");
  return text;
}

/** Sanitise an uploaded SVG. Pure: no I/O, no globals. */
export function sanitizeSvg(input: Buffer): SvgSanitizeResult {
  try {
    const text = decode(input);
    const removed = new Set<string>();
    const parser = new SaxesParser({ xmlns: true });

    let root: Node | null = null;
    let rootClosed = false;
    /** Open kept elements. */
    const stack: Node[] = [];
    /** Depth inside a dropped subtree (0 = not inside one). */
    let skipping = 0;
    /** Character data of an open <style> (validated as one sheet when it closes). */
    let depth = 0;
    let elements = 0;
    let uses = 0;
    let drawable = false;

    parser.on("error", () => {
      throw new Refused("malformed");
    });
    parser.on("doctype", (dt) => {
      // A bare `<!DOCTYPE svg PUBLIC …>` (old Illustrator exports) is dropped. An internal subset
      // can define entities (the "billion laughs" file, `SYSTEM` file reads): refused.
      if (/[[\]<%]|ENTITY/i.test(dt)) throw new Refused("doctype");
    });
    parser.on("processinginstruction", (pi) => {
      removed.add(`?${pi.target}`);
    });

    parser.on("opentag", (tag: SaxesTagNS) => {
      depth += 1;
      if (depth > MAX_DEPTH) throw new Refused("too_complex");
      if (skipping) {
        skipping += 1;
        return;
      }
      if (rootClosed) throw new Refused("malformed");
      const isRoot = root === null;
      if (isRoot && !(tag.uri === SVG_NS && tag.local === "svg")) throw new Refused("not_svg");

      const name = tag.uri === SVG_NS ? (RENAMED[tag.local] ?? tag.local) : null;
      // A nested <svg> is a new viewport with its own rules; a logo does not need one.
      if (!name || !ELEMENTS.has(name) || (!isRoot && name === "svg")) {
        removed.add(tag.uri === SVG_NS ? tag.local : tag.name);
        skipping = 1;
        return;
      }
      elements += 1;
      if (elements > MAX_ELEMENTS) throw new Refused("too_complex");
      if (name === "use" && ++uses > MAX_USE) throw new Refused("too_complex");

      const attrs: [string, string][] = [];
      let dropElement = false;
      for (const a of Object.values(tag.attributes) as SaxesAttributeNS[]) {
        if (a.prefix === "xmlns" || (a.prefix === "" && a.local === "xmlns")) continue;
        const isHref =
          (a.prefix === "" && a.local === "href") || (a.uri === XLINK_NS && a.local === "href");
        if (isHref) {
          if (HREF_HOLDERS.has(name) && LOCAL_REF.test(a.value.trim())) {
            if (!attrs.some(([k]) => k === "xlink:href"))
              attrs.push(["xlink:href", a.value.trim()]);
          } else {
            removed.add("@href");
            // A <use> or <textPath> whose target was refused draws nothing we can vouch for.
            if (name === "use" || name === "textPath") dropElement = true;
          }
          continue;
        }
        if (a.prefix !== "" || !ATTRIBUTES.has(a.local) || /^on/i.test(a.local)) {
          removed.add(`@${a.name}`);
          continue;
        }
        // <style type="…">: only CSS.
        if (name === "style" && a.local === "type") {
          if (a.value.trim().toLowerCase() !== "text/css") dropElement = true;
          continue;
        }
        if (!inertValue(a.value)) {
          removed.add(`@${a.local}`);
          continue;
        }
        attrs.push([a.local, a.value]);
      }
      if (dropElement) {
        removed.add(name);
        skipping = 1;
        return;
      }
      if (isRoot && !hasSize(attrs)) throw new Refused("no_size");

      const node: Node = { name, attrs, children: [] };
      if (isRoot) root = node;
      else stack[stack.length - 1]!.children.push(node);
      stack.push(node);
      if (DRAWABLE.has(name)) drawable = true;
    });

    const onText = (t: string) => {
      if (skipping || !stack.length) return;
      const top = stack[stack.length - 1]!;
      if (top.name !== "style" && !TEXT_HOLDERS.has(top.name)) return;
      const last = top.children[top.children.length - 1];
      // Adjacent chunks join, so a sheet split across CDATA sections is judged as one text.
      if (typeof last === "string") top.children[top.children.length - 1] = last + t;
      else top.children.push(t);
    };
    parser.on("text", onText);
    parser.on("cdata", onText);

    parser.on("closetag", () => {
      depth -= 1;
      if (skipping) {
        skipping -= 1;
        return;
      }
      const node = stack.pop()!;
      if (node.name === "style") {
        const css = node.children.filter((c): c is string => typeof c === "string").join("");
        const parent = stack[stack.length - 1];
        if (!css.trim() || !inertStyleSheet(css)) {
          if (css.trim()) removed.add("style");
          if (parent) parent.children.splice(parent.children.lastIndexOf(node), 1);
        } else node.children = [css];
      }
      if (!stack.length) rootClosed = true;
    });

    parser.write(text).close();
    if (!root || !rootClosed) throw new Refused("malformed");
    if (!drawable) throw new Refused("empty");

    const out: string[] = [];
    serialise(root, true, out);
    const svg = Buffer.from(out.join(""), "utf8");
    // Escaping can make the copy a little longer than the upload: the limit holds for both, so a
    // stored copy always passes `isSanitizedSvg`.
    if (svg.length > MAX_SVG_BYTES) throw new Refused("too_large");
    return { ok: true, svg, removed: [...removed].sort() };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.reason };
    // Any parser fault is a refusal, never a pass.
    return { ok: false, reason: "malformed" };
  }
}

/** True when `bytes` are exactly what `sanitizeSvg` writes (so they went through it unchanged). */
export function isSanitizedSvg(bytes: Buffer): boolean {
  const again = sanitizeSvg(bytes);
  return again.ok && again.svg.equals(bytes);
}
