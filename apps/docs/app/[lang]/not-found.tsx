"use client";

import Link from "fumadocs-core/link";
import { DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import { usePathname } from "next/navigation";

import { BrandIllustration } from "@/components/brand-illustration";
import { COPY } from "@/lib/copy";
import { isLang, langPath, type Lang } from "@/lib/i18n";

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
        <Link className="font-semibold text-fd-primary underline" href={langPath("/", lang)}>
          {copy.backHome}
        </Link>
      </p>
    </DocsPage>
  );
}
