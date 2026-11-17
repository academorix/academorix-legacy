// Academorix file contract:
// Purpose: The MDX components an article may use.
// Boundary: what mdx declares and nothing the rest of the articles module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import Link from "fumadocs-core/link";
import { Card, type CardProps } from "fumadocs-ui/components/card";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { AnchorHTMLAttributes } from "react";

import { localiseHref, type Lang } from "@/src/modules/site/functions/i18n.function";

/**
 * The components an article may use: Fumadocs' defaults (Callout, Cards, Card, tables …), with
 * links between articles kept in the reader's language (articles write `/getting-started/roles`;
 * an Arabic reader goes to `/ar/getting-started/roles`).
 */
export function getMDXComponents(lang: Lang, components?: MDXComponents): MDXComponents {
  const DefaultLink = defaultMdxComponents.a;
  return {
    ...defaultMdxComponents,
    a: ({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
      href?.startsWith("/") && !href.startsWith("//") ? (
        <Link href={localiseHref(href, lang) ?? href} {...props} />
      ) : (
        <DefaultLink href={href} {...props} />
      ),
    Card: ({ href, ...props }: CardProps) => <Card href={localiseHref(href, lang)} {...props} />,
    ...components,
  };
}
