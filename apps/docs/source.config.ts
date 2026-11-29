import { defineConfig, defineDocs } from "fumadocs-mdx/config";

import { HELP_CODE_THEME } from "./lib/code-theme.ts";
import { helpFrontmatterSchema } from "./lib/frontmatter.ts";

// Frontmatter v2 (ACA-2683): every article's fields are checked as it is loaded, so `next build`
// fails on a page that misses one (lib/frontmatter.ts, docs/standards/docs-frontmatter.md).
// `includeProcessedMarkdown` keeps each page's Markdown for "View as Markdown" (`<page>.md`,
// app/md/[lang]/[...slug]/route.ts).
export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: (ctx) => helpFrontmatterSchema(ctx),
    postprocess: { includeProcessedMarkdown: true },
  },
});

// Code blocks take one Shiki theme written from tokens (lib/code-theme.ts) in both colour modes: the
// help stylesheet sets its colours per place (the light well in articles, the Night panel on
// developer pages), so a restyle never touches a page.
export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: { themes: { light: HELP_CODE_THEME, dark: HELP_CODE_THEME } },
  },
});
