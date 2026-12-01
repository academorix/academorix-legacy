/**
 * apps/academorix/help/src/internal/standards/ui.md §5 "LTR + RTL": a directional lucide glyph drawn through `<Icon>` must
 * carry `mirror` so it points the reading direction in Arabic. Non-directional glyphs (search,
 * check, play, clock, external-link) never mirror, so they are not listed.
 */
export const DIRECTIONAL = [
  "ArrowLeft",
  "ArrowRight",
  "ChevronLeft",
  "ChevronRight",
  "ChevronsLeft",
  "ChevronsRight",
  "CornerDownLeft",
  "CornerDownRight",
  "Forward",
  "LogIn",
  "LogOut",
  "MoveLeft",
  "MoveRight",
  "Redo",
  "Redo2",
  "Reply",
  "ReplyAll",
  "Send",
  "SendHorizontal",
  "Undo",
  "Undo2",
];

// `=>` is allowed inside the tag so an inline arrow function does not end the match early.
const ICON = /<Icon\b((?:=>|[^>])*?)\/>/g;
const AS = /\bas=\{([^}]*)\}/;
const directional = new RegExp(`\\b(${DIRECTIONAL.join("|")})\\b`);

/** 1-based lines in `source` where `<Icon as={Directional}>` has no `mirror` prop. */
export const unmirroredIconLines = (source) => {
  const lines = [];
  for (const m of source.matchAll(ICON)) {
    const as = AS.exec(m[1])?.[1] ?? "";
    if (directional.test(as) && !/\bmirror\b/.test(m[1])) {
      lines.push(source.slice(0, m.index).split("\n").length);
    }
  }
  return lines;
};

/** `path:line` offenders among `files` ({ [relativePath]: source }), sorted. */
export const findUnmirroredIcons = (files) =>
  Object.entries(files)
    .filter(([rel]) => rel.endsWith(".tsx") && !rel.includes(".test."))
    .flatMap(([rel, src]) => unmirroredIconLines(src).map((l) => `${rel}:${l}`))
    .sort();
