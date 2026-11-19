import Link from "fumadocs-core/link";
import { Card, type CardProps } from "fumadocs-ui/components/card";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { AnchorHTMLAttributes, TableHTMLAttributes } from "react";

import { localiseHref, type Lang } from "@/lib/i18n";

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
    // A table is always inside a surface (the surface ladder): see `.help-table` in globals.css.
    table: (props: TableHTMLAttributes<HTMLTableElement>) => (
      <div className="help-table" tabIndex={0}>
        <table {...props} />
      </div>
    ),
    Card: ({ href, ...props }: CardProps) => <Card href={localiseHref(href, lang)} {...props} />,
    ...components,
  };
}
