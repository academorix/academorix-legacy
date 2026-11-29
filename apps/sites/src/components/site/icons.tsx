import type { ReactNode } from "react";

/*
 * The small UI glyphs of the academy sites and widgets: the brand's 24-grid line icons exactly as
 * the design canvas draws them (stroke 2.4, square caps; `.ic` in public/v3/site.css). Decorative:
 * the words beside an icon carry the meaning (`aria-hidden`). An icon that points the way of
 * reading (arrow, chevron) carries `dir` so it mirrors in Arabic.
 *
 * Use a name; a glyph a board needs that is not here is passed as children (`<Ic>…paths…</Ic>`),
 * copied from the board, never a new hand drawing (an illustration comes from the brand set).
 */
const ICONS = {
  arrow: <path d="M5 12h13M13 7l5 5-5 5" />,
  chevronEnd: <path d="M9 6l6 6-6 6" />,
  chevronStart: <path d="M15 6l-6 6 6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  check: <polyline points="5,12 10,17 19,7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 4v16M4 12h16" />,
  minus: <path d="M4 12h16" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  more: <path d="M5 12h0M12 12h0M19 12h0" strokeWidth="3" />,
  ext: <path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-8 8" />,
  lock: (
    <>
      <rect height="10" width="14" x="5" y="11" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="6" r="2.5" />
      <path d="M6 21v-4a6 6 0 0 1 12 0v4" />
    </>
  ),
  people: (
    <>
      <circle cx="6" cy="8" r="2" />
      <circle cx="12" cy="6" r="2" />
      <circle cx="18" cy="8" r="2" />
      <path d="M3 20v-6h4M21 20v-6h-4M9 20v-8h6v8" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z" />
      <circle cx="12" cy="9" r="2.5" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3.5 3.5 3.5 14.5 0 18M12 3c-3.5 3.5-3.5 14.5 0 18" />
    </>
  ),
  phone: (
    <path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z" />
  ),
  mail: (
    <>
      <path d="M3 5h18v14H3z" />
      <path d="M3 6l9 7 9-7" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  calendar: <path d="M3 5h18v16H3zM3 10h18M8 3v4M16 3v4" />,
  announce: <path d="M3 10v4h4l8 5V5L7 10zM18 9v6" />,
  shield: (
    <>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      <polyline points="8.5,12 11,14.5 15.5,9.5" />
    </>
  ),
  warning: (
    <>
      <polygon points="12,3 22,20 2,20" />
      <path d="M12 9v5M12 17h0" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5h0" />
    </>
  ),
  /** "Full": a circle with a slash. */
  full: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M6.5 17.5l11-11" />
    </>
  ),
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />,
  eye: (
    <path d="M2 12c3-6 7-8 10-8s7 2 10 8c-3 6-7 8-10 8s-7-2-10-8zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0" />
  ),
  bolt: <path d="M13 2L5 14h6l-1 8 8-12h-6z" />,
  mobile: <path d="M7 2h10v20H7zM11 18h2" />,
  trophy: (
    <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8" />
  ),
  home: (
    <>
      <path d="M4 11l8-7 8 7v9H4z" />
      <path d="M10 20v-6h4v6" />
    </>
  ),
  image: (
    <>
      <path d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6" />
      <circle cx="15.5" cy="9" r="1.5" />
    </>
  ),
  message: <path d="M3 5h18v12H10l-4 4v-4H3z" />,
  whistle: (
    <>
      <circle cx="9" cy="14" r="5" />
      <path d="M9 9h11v5h-6" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20l1-5L16 4l4 4L9 19z" />
      <path d="M14 6l4 4" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
    </>
  ),
  chart: <path d="M4 18v-2M9 18v-5M14 18V9M19 18V5" />,
  grip: <path d="M9 6h0M15 6h0M9 12h0M15 12h0M9 18h0M15 18h0" strokeWidth="3" />,
  /** Sport glyphs the canvas uses on tiles and tags (a sport's own pictogram is `Pictogram`). */
  ball: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8.8l3 2.2-1.1 3.6h-3.8L9 11zM12 8.8V3.8M15 11l4.8-1.5M13.9 14.6l2.9 4M10.1 14.6l-2.9 4M9 11L4.2 9.5" />
    </>
  ),
  swim: (
    <>
      <circle cx="16.5" cy="6" r="2" />
      <path d="M3 14c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0M3 19c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0M6 11.5l4.5-4 3.5 3.5" />
    </>
  ),
  racket: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.6 5.6c3.5 3.5 3.5 9.3 0 12.8M18.4 5.6c-3.5 3.5-3.5 9.3 0 12.8" />
    </>
  ),
  // Wave 3f, copied from the boards (EditorEmbedBlocks, SiteAbout, SiteGetApp).
  play: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5l5 3.5-5 3.5z" />
    </>
  ),
  file: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />,
  fold: <path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15" />,
  send: <path d="M4 12l16-8-6 16-2-6zM12 14l8-10" />,
  award: (
    <>
      <circle cx="12" cy="9" r="5" />
      <path d="M8.5 13l-1.5 8 5-3 5 3-1.5-8" />
    </>
  ),
  week: <path d="M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M7 14h2M11 14h2M15 14h2M7 17h2M11 17h2" />,
  reply: <path d="M4 12l5-5v3h5a6 6 0 0 1 6 6v2a6 6 0 0 0-6-5H9v3z" />,
  pay: <path d="M3 6h18v12H3zM3 10h18M7 15h4" />,
  codes: (
    <path d="M5 4h4v4H5zM10 4h4v4h-4zM15 4h4v4h-4zM5 10h4v4H5zM10 10h4v4h-4zM15 10h4v4h-4zM10 16h4v4h-4z" />
  ),
  sign: <path d="M4 20h16M6 16c2-6 4-9 5-9s0 6 2 6 2-3 3-3 1 2 2 2" />,
  card: (
    <>
      <path d="M3 5h18v14H3z" />
      <circle cx="9" cy="11" r="2.2" />
      <path d="M5.5 16.5a3.5 3.5 0 0 1 7 0M14 10h4M14 13.5h4" />
    </>
  ),
  invite: <path d="M3 5h18v14H3zM3 6l9 7 9-7" />,
  // The stores' marks, filled (a badge draws them in the badge's colour).
  apple: (
    <path
      d="M16.4 12.6c0-2.5 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.1 2.5-1.8 3.1-.5 7.6 1.3 10.1.8 1.2 1.8 2.6 3.1 2.5 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.4-1-2.4-4.2zM14 5.2c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.1-.6 2.8-1.4z"
      fill="currentColor"
      stroke="none"
    />
  ),
  googlePlay: (
    <>
      <path
        d="M4 2.8v18.4c0 .4.4.6.7.4L15 12 4.7 2.4c-.3-.2-.7 0-.7.4z"
        fill="currentColor"
        opacity="0.95"
        stroke="none"
      />
      <path
        d="M15 12l3.3 3.1 3.1-1.8c.8-.5.8-1.6 0-2.1l-3.1-1.8z"
        fill="currentColor"
        opacity="0.75"
        stroke="none"
      />
    </>
  ),
} as const;

export type IconName = keyof typeof ICONS;

/** Icons that point along the line of reading (the external mark's arrow too): mirrored in right-to-left pages. */
const DIRECTIONAL = new Set<IconName>(["arrow", "chevronEnd", "chevronStart", "ext"]);

export function Ic({
  name,
  size,
  className,
  children,
}: {
  name?: IconName;
  /** 12 · 14 · 16 · 18 · 24 · 32 (the kit's steps); 20 by default. */
  size?: 12 | 14 | 16 | 18 | 24 | 32;
  className?: string;
  /** A glyph copied from a board when it has no name here. */
  children?: ReactNode;
}) {
  const cls = [
    "ic",
    size ? `s${size}` : null,
    name && DIRECTIONAL.has(name) ? "dir" : null,
    name === "ext" ? "ext" : null,
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <svg aria-hidden="true" className={cls} focusable="false" viewBox="0 0 24 24">
      {name ? ICONS[name] : children}
    </svg>
  );
}
