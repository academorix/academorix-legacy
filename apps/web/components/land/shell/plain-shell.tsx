/**
 * Marks a page as drawn in the plain public shell (a payer's or a stranger's utility page: pay by link,
 * the certificate check): the logo, the language menu and the footer only. The announcement bar, the
 * header's menus and actions, the phone menu and the help chat step out of the way. The shell renders
 * once for every page and cannot know the path, so this is the page saying so: a hidden element the
 * stylesheet finds with `:has()` (`styles/land/flows.css`, "plain public shell"), the way the product bar
 * is found with `[data-pbar]`. Nothing is hidden for assistive tech that was there: the menus are not drawn.
 */
export function PlainShell() {
  return <span data-plain-shell="" hidden />;
}
