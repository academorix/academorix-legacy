import Link from "fumadocs-core/link";
import { Card, type CardProps } from "fumadocs-ui/components/card";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { AnchorHTMLAttributes, ReactNode, TableHTMLAttributes } from "react";

import {
  BeforeYouStart,
  Callout,
  Screenshot,
  Step,
  Steps,
  Video,
  WhoFor,
} from "@/components/parts";
import type { HelpRole } from "@/lib/copy";
import { localiseHref, type Lang } from "@/lib/i18n";
import type { ShotId } from "@/lib/shots";

import { GuideFrame } from "./guide-frame";

/**
 * The components an article may use: Fumadocs' defaults (Callout, Cards, Card, tables …), with
 * links between articles kept in the reader's language (articles write `/academorix/settings-and-roles/roles`;
 * an Arabic reader goes to `/ar/academorix/settings-and-roles/roles`).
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
    // The article parts (components/parts.tsx); each one takes its words from the catalogue.
    Callout: (props: {
      kind?: "tip" | "note" | "warning";
      type?: string;
      title?: ReactNode;
      children?: ReactNode;
    }) => <Callout lang={lang} {...props} />,
    BeforeYouStart: (props: { children: ReactNode }) => <BeforeYouStart lang={lang} {...props} />,
    WhoFor: (props: { roles: HelpRole[] }) => <WhoFor lang={lang} {...props} />,
    Steps,
    Step,
    Screenshot: (props: { id: ShotId }) => <Screenshot lang={lang} {...props} />,
    Video: (props: { still: ShotId; duration: string; src?: string; caption: string }) => (
      <Video lang={lang} {...props} />
    ),
    Card: ({ href, ...props }: CardProps) => <Card href={localiseHref(href, lang)} {...props} />,
    GuideFrame,
    ...components,
  };
}
