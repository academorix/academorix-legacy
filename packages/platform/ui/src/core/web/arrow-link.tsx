import { ArrowRight } from "@gravity-ui/icons";
import type { ComponentPropsWithoutRef } from "react";

/*
 * THE text link with an arrow ("Book a demo →"), one part for the landing and the console
 * (apps/academorix/docs/src/internal/standards/ui.md "Shared parts", C3). Hover and focus: the arrow moves 4 px in the reading
 * direction (150 ms ease-out, mirrored in Arabic) and the text gains an underline with a 4 px offset;
 * the colour does not change; reduced motion keeps the underline only. All of it is `parts.css`.
 */
export type ArrowLinkProps = ComponentPropsWithoutRef<"a"> & {
  /** Opens in a new tab: adds `rel="noopener noreferrer"` and the new-tab target. */
  external?: boolean;
};

export function ArrowLink({ external, className, children, ...rest }: ArrowLinkProps) {
  return (
    <a
      className={["arrow-link", className].filter(Boolean).join(" ")}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      {...rest}
    >
      <span className="arrow-link__text">{children}</span>
      <span aria-hidden className="arrow-link__arrow">
        {/* rtl-physical: mirrored by `.arrow-link__arrow > svg` in parts.css (no Tailwind utility needed) */}
        <ArrowRight className="size-4" />
      </span>
    </a>
  );
}
