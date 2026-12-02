import Link from "fumadocs-core/link";
import { Accordion, Accordions } from "fumadocs-ui/components/accordion";
import { Card, type CardProps } from "fumadocs-ui/components/card";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import { TypeTable } from "fumadocs-ui/components/type-table";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { AnchorHTMLAttributes, ComponentProps, ReactNode, TableHTMLAttributes } from "react";

import {
  ApiColumns,
  ApiResponse,
  ApiSample,
  Endpoint,
  MethodTag,
  type Method,
} from "@/src/components/brand-illustration/api-parts";
import { AppliesTo, type AppliesToFacts } from "@/src/components/brand-illustration/applies-to";
import {
  ApiIntro,
  ApiMain,
  ApiObject,
  ApiParams,
  ApiResponses,
  ApiSampleLabel,
  DevChangelog,
  DevConnectors,
  EventDetails,
  McpServer,
  type SampleKind,
} from "@/src/components/brand-illustration/developer-parts";
import {
  BeforeYouStart,
  Callout,
  Figure,
  Step,
  Steps,
  Video,
  type CalloutKind,
} from "@/src/components/parts/parts";
import { RolePath } from "@/src/components/brand-illustration/role-path";
import { SectionFeedback } from "@/src/components/brand-illustration/section-feedback";
import { StatusBadge } from "@/src/components/brand-illustration/status-badge";
import { CHROME, joinSurfaces } from "@/src/functions/chrome-copy";
import type { HelpRole } from "@/src/constants/copy.constant";
import { localiseHref, type Lang } from "@/src/functions/i18n.function";
import type { ShotId } from "@/src/functions/shots.function";
import { source } from "@/src/functions/source.function";

import { GuideFrame } from "../guide-frame/guide-frame";

/**
 * What the page itself says, for the parts that read it (the strip, the status), and its own path
 * (`/<lang>/…`, for the section widget's answer).
 */
export type MdxPage = AppliesToFacts & { url?: string };

/** A role path's page, as the article writes it: its link and how long it takes. */
interface RolePathEntry {
  href: string;
  minutes: number;
}

/** A role path's pages, read from the source in the reader's language (titles never typed twice). */
function resolveRolePath(lang: Lang, entries: readonly RolePathEntry[]) {
  const words = CHROME[lang].appliesTo.surfaces;
  return entries.flatMap(({ href, minutes }) => {
    const page = source.getPage(href.split("/").filter(Boolean), lang);
    if (!page) return [];
    return [
      {
        url: page.url,
        title: page.data.title,
        where: joinSurfaces(
          page.data.appliesTo.map((s) => words[s]),
          lang,
        ),
        minutes,
      },
    ];
  });
}

/**
 * The components an article may use, through the Fumadocs MDX components map: Fumadocs' defaults
 * (Cards, Card, code blocks, headings, tables …) and its Steps, Tabs, Accordion and TypeTable, with
 * links between articles kept in the reader's language (articles write
 * `/academorix/settings-and-roles/roles`; an Arabic reader goes to
 * `/ar/academorix/settings-and-roles/roles`), and the Help Centre's own parts, each taking its words
 * from the catalogue: Callout (the feedback family, replacing Fumadocs' default), BeforeYouStart,
 * AppliesTo (and its older name WhoFor), Status, Figure (the help figure; Screenshot is its older
 * name), Video, GuideFrame (cards only), RolePath (no part asks the Assistant: CTO ruling 29 Nov,
 * ACA-2680), SectionFeedback ("Was this section helpful? / Report an issue" under a
 * reference section, the page widget's no-cookie store), and the developer parts (Endpoint,
 * MethodTag, ApiColumns, ApiSample, ApiResponse, and the generated pages' ApiMain, ApiParams,
 * ApiResponses, ApiObject, EventDetails, ApiIntro, McpServer, DevChangelog, DevConnectors). Steps are numbered here, so each step's "STEP n" eyebrow is in the
 * reader's language.
 */
export function getMDXComponents(
  lang: Lang,
  components?: MDXComponents,
  page?: MdxPage,
): MDXComponents {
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
    Callout: (props: {
      kind?: CalloutKind;
      type?: string;
      title?: ReactNode;
      children?: ReactNode;
    }) => <Callout lang={lang} {...props} />,
    BeforeYouStart: (props: { children: ReactNode }) => <BeforeYouStart lang={lang} {...props} />,
    AppliesTo: (props: { roles?: HelpRole[] }) => <AppliesTo lang={lang} page={page} {...props} />,
    WhoFor: (props: { roles: HelpRole[] }) => <AppliesTo lang={lang} page={page} {...props} />,
    Status: () => <StatusBadge kind={page?.facts?.status?.kind} lang={lang} />,
    Steps: (props: { children: ReactNode }) => <Steps lang={lang} {...props} />,
    Step,
    Tabs: (props: ComponentProps<typeof Tabs>) => <Tabs {...props} className="help-tabset" />,
    Tab,
    Accordions: (props: ComponentProps<typeof Accordions>) => (
      <Accordions {...props} className="help-acc" />
    ),
    Accordion,
    TypeTable: (props: ComponentProps<typeof TypeTable>) => (
      <TypeTable {...props} className="help-tt" />
    ),
    Figure: (props: { shot: ShotId; region?: string; children?: ReactNode }) => (
      <Figure lang={lang} {...props} />
    ),
    Screenshot: ({ id, ...props }: { id: ShotId; region?: string; children?: ReactNode }) => (
      <Figure lang={lang} shot={id} {...props} />
    ),
    Video: (props: { still: ShotId; duration: string; src?: string; caption: string }) => (
      <Video lang={lang} {...props} />
    ),
    RolePath: (props: { role: HelpRole; steps: RolePathEntry[] }) => (
      <RolePath lang={lang} role={props.role} steps={resolveRolePath(lang, props.steps)} />
    ),
    // Developer pages (Help Centre style v2 "API page"): the endpoint bar, method tags, the columns
    // and the Night code panel with its response label.
    Endpoint: (props: { method: Method; path: string; needs?: string }) => (
      <Endpoint lang={lang} {...props} />
    ),
    MethodTag,
    ApiColumns,
    ApiSample,
    ApiResponse: (props: { status: string; children: ReactNode }) => (
      <ApiResponse lang={lang} {...props} />
    ),
    // The generated developer pages (scripts/developers-gen.mjs): each names an operation, an object
    // or an event of the API catalogue, and the part draws it from lib/developers.generated.json.
    ApiMain,
    ApiSampleLabel: (props: { kind: SampleKind; name?: string }) => (
      <ApiSampleLabel lang={lang} {...props} />
    ),
    ApiParams: (props: { operation: string }) => <ApiParams lang={lang} {...props} />,
    ApiResponses: (props: { operation: string }) => <ApiResponses lang={lang} {...props} />,
    ApiObject: (props: { name: string }) => <ApiObject lang={lang} {...props} />,
    EventDetails: (props: { event: string }) => <EventDetails lang={lang} {...props} />,
    ApiIntro: () => <ApiIntro lang={lang} />,
    McpServer: () => <McpServer lang={lang} />,
    DevChangelog: () => <DevChangelog lang={lang} />,
    DevConnectors: () => <DevConnectors lang={lang} />,
    // Under a reference section: its id is the author's slug; without the page's path it shows nothing.
    SectionFeedback: (props: { section: string }) =>
      page?.url ? <SectionFeedback lang={lang} page={page.url} section={props.section} /> : null,
    Card: ({ href, ...props }: CardProps) => <Card href={localiseHref(href, lang)} {...props} />,
    GuideFrame,
    ...components,
  };
}
