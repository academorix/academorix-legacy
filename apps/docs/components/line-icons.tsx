/**
 * The Help canvas v3 line icons (24 px canvas, square caps, miter joins, `currentColor`), copied
 * path for path from the boards (badges, callouts, the rail, the tab row and the top bar). Always
 * decorative: the word beside the icon carries the meaning, so colour or shape is never the only
 * signal. `dir` icons (arrows, chevrons pointing along the line) mirror in right-to-left pages.
 * Size and stroke live in the help stylesheet (`.help-ic` and the part it sits in), never here.
 */
export const LINE_ICONS = {
  check: "M5 12l5 5 9-10",
  /** "Off until your academy asks": a switch, off. */
  toggle: "M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7zM17 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z",
  flask: "M9 3h6M10 3v6l-5 10h14l-5-10V3",
  lock: "M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3",
  clock: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2",
  info: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5v.5",
  warn: "M12 3l10 18H2zM12 10v5M12 18v.5",
  danger: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v6M12 16v.5",
  done: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM8 12l3 3 5-6",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z",
  globe:
    "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  list: "M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",
  next: "M5 12h14M13 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  chevronDown: "M6 9l6 6 6-6",
  chevronEnd: "M9 6l6 6-6 6",
  search: "M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16 16l5 5",
  /** "Search all products" (HelpSearch §3): every tab. */
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  chat: "M4 5h16v11H9l-5 4z",
  send: "M4 12L20 4l-5 16-3.5-6.5zM11.5 13.5L20 4",
  shield: "M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z",
} as const;

export type LineIconName = keyof typeof LINE_ICONS;

/** Icons that point along the reading line and so mirror in Arabic. */
const DIRECTIONAL: ReadonlySet<LineIconName> = new Set(["next", "back", "chevronEnd", "send"]);

export function LineIcon({ name, className }: { name: LineIconName; className?: string }) {
  return (
    <svg
      aria-hidden
      className={["help-ic", className].filter(Boolean).join(" ")}
      data-dir={DIRECTIONAL.has(name) || undefined}
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      viewBox="0 0 24 24"
    >
      <path d={LINE_ICONS[name]} />
    </svg>
  );
}
