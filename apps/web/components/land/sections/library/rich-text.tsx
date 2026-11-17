import { PortableText, type PortableTextComponents } from "next-sanity";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { RichText as RichTextValue } from "@/lib/marketing/content";

import { SmartLink } from "../../util/smart-link";

/** An inline link inside running text: underlined (it sits in a sentence), with every state. */
const inlineLinkCls =
  "rounded-[2px] font-medium text-link underline decoration-1 underline-offset-3 hover:text-foreground hover:decoration-2 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function components(locale: Locale, newTabLabel: string): PortableTextComponents {
  return {
    block: {
      normal: ({ children }) => <p className="ld-body text-foreground/90">{children}</p>,
      h2: ({ children }) => <h2 className="ld-h3 mt-6 text-balance">{children}</h2>,
      h3: ({ children }) => <h3 className="ld-h4 mt-2">{children}</h3>,
      blockquote: ({ children }) => (
        <blockquote className="ld-body border-s-4 border-mark ps-4 text-muted italic">
          {children}
        </blockquote>
      ),
    },
    list: {
      bullet: ({ children }) => (
        <ul className="ld-body flex list-disc flex-col gap-2 ps-6 marker:text-mark">{children}</ul>
      ),
      number: ({ children }) => (
        <ol className="ld-body flex list-decimal flex-col gap-2 ps-6 marker:font-semibold marker:text-muted">
          {children}
        </ol>
      ),
    },
    marks: {
      strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
      em: ({ children }) => <em>{children}</em>,
      link: ({ children, value }) => {
        const href = (value as { href?: string } | undefined)?.href ?? "#";
        return (
          <SmartLink
            className={inlineLinkCls}
            href={localePath(href, locale)}
            newTabLabel={newTabLabel}
          >
            {children}
          </SmartLink>
        );
      },
    },
  };
}

/** A library document's body (Portable Text) in the marketing layer's reading type. */
export function RichText({
  value,
  locale,
  newTabLabel,
}: {
  value: RichTextValue;
  locale: Locale;
  newTabLabel: string;
}) {
  return (
    <div className="ld-prose flex min-w-0 flex-col gap-5">
      <PortableText components={components(locale, newTabLabel)} value={value} />
    </div>
  );
}

/** One block's words inline (a playbook task inside its label): links and emphasis, no paragraph. */
export function RichInline({
  value,
  locale,
  newTabLabel,
}: {
  value: RichTextValue;
  locale: Locale;
  newTabLabel: string;
}) {
  const base = components(locale, newTabLabel);
  return (
    <PortableText
      components={{
        ...base,
        block: { normal: ({ children }) => <>{children}</> },
        list: {
          bullet: ({ children }) => <>{children}</>,
          number: ({ children }) => <>{children}</>,
        },
        listItem: ({ children }) => <>{children}</>,
      }}
      value={value.map((b) => ({
        ...b,
        listItem: undefined,
        level: undefined,
        style: "normal" as const,
      }))}
    />
  );
}
