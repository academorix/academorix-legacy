import { useRegisterContext } from "@academorix/oversight-api/react";
import { useEffect, type ReactNode } from "react";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { Ltr } from "@/components/public-layout/public-layout";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { useMode } from "@/components/brand/brand";
import { useI18n, usePublishProfile } from "@/components/i18n/i18n";
import { usePublicWords } from "@/functions/public.function";

/*
 * The frame of the public confirmation page (`/confirm-visit`): no session, no menu, no register. It shows the
 * authority's name and mark when its public context has arrived (the page works without them), the language and
 * light / dark switches, how to reach the authority to check a visit is real, and the Academorix line. The page's
 * title is generic and never carries the token; search engines are told not to list it (the host's `X-Robots-Tag`,
 * `src/worker/headers.ts`: every page but the register's is `noindex, nofollow`).
 */

export function PublicFrame({ children }: { children: ReactNode }) {
  const { t, text } = useI18n();
  const { preferMode } = useMode();
  const context = useRegisterContext();
  const data = context.data;
  // Public pages open light unless the person chose a mode on this browser.
  useEffect(() => preferMode("light"), [preferMode]);
  usePublishProfile(data?.profile);
  const shortName = data?.authority.shortName;
  useEffect(() => {
    document.title = shortName
      ? t("oversight.handshake.public.pageTitle", { authority: shortName })
      : t("oversight.handshake.public.pageTitlePlain");
  }, [shortName, t]);
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-separator bg-surface">
        <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6">
          <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5">
            {data ? <AuthorityMark authority={data.authority} tone="brand" /> : null}
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-semibold wrap-break-word sm:text-base">
                {data ? text(data.authority.name) : t("oversight.handshake.public.heading")}
              </span>
              <span className="block text-xs text-muted sm:text-sm">
                {t("oversight.handshake.public.heading")}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <LanguageMenu />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
      <footer className="border-t border-separator bg-surface">
        <div className="mx-auto w-full max-w-2xl space-y-2 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
          {data ? <Verify context={data} /> : null}
          <PoweredBy />
        </div>
      </footer>
    </div>
  );
}

/** How to check the visit is real: the authority's own number, in its hours. */
function Verify({
  context,
}: {
  context: NonNullable<ReturnType<typeof useRegisterContext>["data"]>;
}) {
  const { t } = useI18n();
  const words = usePublicWords(context);
  return (
    <p className="text-sm text-muted">
      {t("oversight.handshake.public.verify", { authority: words.authority })}{" "}
      <Ltr>{context.contact.phone}</Ltr> · {words.hours}
    </p>
  );
}
