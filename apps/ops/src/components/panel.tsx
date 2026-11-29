import { Card } from "@heroui/react";
import type { ComponentProps, ReactNode } from "react";

/**
 * A bordered block on an Ops page (a titled section, a summary card, a form block): the library's
 * `Card` rendered as the element the page already had (a `section` by default), so there is one card
 * look and its radius, shadow and padding come from the theme, not from a class string on each page.
 * Pass the layout (`gap-4`, `min-h-48`, a different padding) as `className`; the card stacks its
 * children in a column with a gap of 3 and pads 4.
 */
export function Panel({
  as = "section",
  children,
  className,
  ...rest
}: {
  as?: "section" | "div" | "aside";
  children: ReactNode;
  className?: string;
} & Omit<ComponentProps<"section">, "children" | "className" | "ref">) {
  return (
    <Card
      className={className}
      render={(props) => {
        const Tag = as;
        return <Tag {...props} />;
      }}
      {...rest}
    >
      {children}
    </Card>
  );
}
