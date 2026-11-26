import Link from "fumadocs-core/link";
import { Card, type CardProps } from "fumadocs-ui/components/card";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import {
  Children,
  cloneElement,
  isValidElement,
  type AnchorHTMLAttributes,
  type ComponentProps,
  type OlHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";

import { COPY } from "@/lib/copy";
import type { GuideVisual } from "@/lib/guides";
import { localiseHref, type Lang } from "@/lib/i18n";

import { GuideFrame } from "./guide-frame";

/**
 * A numbered list drawn as steps (ACA-2351): a numbered disc, the step's words, and a 16:9 screen
 * frame at the inline end (under the words on a phone), in the guide's frame kind. The frames are
 * placeholders until real captures exist, so they are hidden from screen readers (the lead's
 * caption says captures are coming).
 */
function steps(visual: GuideVisual) {
  return function Steps({ children, className, ...props }: OlHTMLAttributes<HTMLOListElement>) {
    return (
      <ol className={["help-steps", className].filter(Boolean).join(" ")} {...props}>
        {Children.toArray(children)
          .filter((c): c is ReactElement<{ children?: ReactNode }> => isValidElement(c))
          .map((li) =>
            cloneElement(li, {
              children: (
                <>
                  <div className="help-step-text">{li.props.children}</div>
                  <GuideFrame kind={visual.frame} name={visual.picture} size="step" />
                </>
              ),
            }),
          )}
      </ol>
    );
  };
}

/**
 * The components an article may use: Fumadocs' defaults (Callout, Cards, Card, tables …), with
 * links between articles kept in the reader's language (articles write `/getting-started/roles`;
 * an Arabic reader goes to `/ar/getting-started/roles`). On a guide (`visual` given), numbered
 * lists are drawn as steps with a screen frame each.
 */
export function getMDXComponents(
  lang: Lang,
  components?: MDXComponents,
  visual?: GuideVisual,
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
    Card: ({ href, ...props }: CardProps) => <Card href={localiseHref(href, lang)} {...props} />,
    // In MDX a frame sits under a card's words; a video one says "video coming soon" in the
    // reader's language unless the article names its own label.
    GuideFrame: (props: ComponentProps<typeof GuideFrame>) => (
      <GuideFrame className="mt-3" videoLabel={COPY[lang].guides.videoSoon} {...props} />
    ),
    ...(visual ? { ol: steps(visual) } : {}),
    ...components,
  };
}
