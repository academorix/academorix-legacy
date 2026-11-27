/*
 * The `selectedKey` of a tab bar on a page that is none of its tabs (a portal page outside the three links, an
 * academy-side page outside its list). The library's tabs take no `null`, and an undefined key leaves them to
 * choose the first tab, so Home would look open; a key no tab has shows none selected.
 */
export const NO_TAB = "__no_tab__";
