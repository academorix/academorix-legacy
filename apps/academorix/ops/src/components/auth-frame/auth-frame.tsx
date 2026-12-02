import type { ReactNode } from "react";

import { LanguageMenu, ThemeSegment } from "@/components/preferences/preferences";
import { Wordmark } from "@academorix/web-ui";
import { useT } from "@/components/i18n/i18n";

/*
 * The frame of every signed-out and access screen (sign-in, password reset, "not on the roster"):
 * the product lockup, one centred card, and the two browser preferences in the corner. Staff only
 * — there is no sign-up and no marketing here.
 */
export function AuthFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const t = useT();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Wordmark className="h-5 type-h2" />
        <div className="flex items-center gap-1">
          <ThemeSegment />
          <LanguageMenu />
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-12 sm:items-center sm:pt-0">
        <div className={`w-full space-y-4 ${wide ? "max-w-xl" : "max-w-sm"}`}>{children}</div>
      </main>
      <footer className="px-4 pb-6 text-center type-caption text-muted">
        {t("ops.auth.staffOnly")}
      </footer>
    </div>
  );
}
