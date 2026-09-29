import { PortableText, type PortableTextComponents } from "next-sanity";

import type { RichText as RichTextValue } from "@/lib/marketing/content";

import { textLinkCls } from "../sections/shell";
import { SmartLink } from "../smart-link";

const components: PortableTextComponents = {
  block: {
    normal: ({ children }) => <p className="type-body-lg text-foreground/90">{children}</p>,
    h2: ({ children }) => <h2 className="type-h2 mt-6 text-balance">{children}</h2>,
    h3: ({ children }) => <h3 className="type-h3 mt-4">{children}</h3>,
    blockquote: ({ children }) => (
      <blockquote className="border-s-4 border-mark ps-4 text-lg text-muted italic">
        {children}
      </blockquote>
    ),
  },
  list: {
    bullet: ({ children }) => (
      <ul className="type-body-lg flex list-disc flex-col gap-2 ps-6 marker:text-mark">
        {children}
      </ul>
    ),
    number: ({ children }) => (
      <ol className="type-body-lg flex list-decimal flex-col gap-2 ps-6 marker:font-mono marker:text-muted">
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
        <SmartLink className={textLinkCls} href={href}>
          {children}
        </SmartLink>
      );
    },
  },
};

/** An article body (Portable Text) in the brand's reading type. */
export function RichText({ value }: { value: RichTextValue }) {
  return (
    <div className="flex max-w-[68ch] flex-col gap-5">
      <PortableText components={components} value={value} />
    </div>
  );
}
