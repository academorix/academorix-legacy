import type { WidgetDraft } from "./widgets-model";

/*
 * The Code step's WordPress tab, pure (packages/shared/integrations/wordpress/src/core/academorix-widgets). The plugin's
 * shortcode is `[academorix widget="timetable" …]`; its options are the element's attributes, and
 * only what differs from the default is written, so a plain widget is one short line.
 */

/** A branch's public key as the plugin's shortcode accepts it (= BRANCH_KEY in widgets-model.ts). */
const BRANCH_KEY = /^[A-Za-z0-9_-]{1,40}$/;

/** The plugin's shortcode for the widget the person set up. */
export function wordpressShortcode(draft: WidgetDraft, branchKey?: string | null): string {
  const attrs: [string, string][] = [["widget", draft.widget]];
  if (draft.look !== "card") attrs.push(["look", draft.look]);
  if (draft.theme !== "auto") attrs.push(["theme", draft.theme]);
  if (draft.lang !== "auto") attrs.push(["lang", draft.lang]);
  if (draft.mode !== "inline") attrs.push(["mode", draft.mode]);
  if (branchKey && BRANCH_KEY.test(branchKey)) attrs.push(["branch", branchKey]);
  return `[academorix ${attrs.map(([k, v]) => `${k}="${v}"`).join(" ")}]`;
}

/** The steps, in the order a person does them (the words are `code.wordpress.step<n>`). */
export const WORDPRESS_STEPS = [1, 2, 3, 4, 5] as const;
