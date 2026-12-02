/**
 * An article as Markdown ("View as Markdown"): its title as the one heading, its description, then
 * the processed Markdown Fumadocs MDX made of the body (MDX parts kept as written, but a developer
 * page's parts are drawn as Markdown first: lib/developers-markdown.ts). Nothing else is
 * added: no frontmatter, no internal field (sources, review, permission keys stay out).
 */
export function markdownOf(page: { title: string; description?: string; text: string }): string {
  const parts = [`# ${page.title}`];
  if (page.description) parts.push(page.description);
  parts.push(page.text.trim());
  return `${parts.join("\n\n")}\n`;
}
