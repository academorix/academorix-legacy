import { defineConfig, defineDocs } from "fumadocs-mdx/config";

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

export default defineConfig();
