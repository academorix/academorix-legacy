"use client";

import Link from "fumadocs-core/link";
import { buttonVariants } from "fumadocs-ui/components/ui/button";
import { DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import { usePathname } from "next/navigation";

import { BrandIllustration } from "@/src/components/brand-illustration/brand-illustration";
import { COPY } from "@/src/constants/copy.constant";
import { isLang, langPath, type Lang } from "@/src/functions/i18n.function";

/** A missing help page: say so, and lead back to the start (the layout keeps search and nav). */
export default function NotFound() {
  const first = usePathname()?.split("/")[1];
  const lang: Lang = isLang(first) ? first : "en";
  const copy = COPY[lang];
  return (
    <DocsPage tableOfContent={{ enabled: false }}>
      <BrandIllustration className="w-40" name="error" />
      <DocsTitle>{copy.notFoundTitle}</DocsTitle>
      <p className="text-fd-muted-foreground">{copy.notFoundBody}</p>
      <p>
        <Link
          className={`${buttonVariants({ variant: "outline" })} gap-2`}
          href={langPath("/", lang)}
        >
          <span aria-hidden className="rtl:rotate-180">
            ←
          </span>
          {copy.backHome}
        </Link>
      </p>
    </DocsPage>
  );
}
