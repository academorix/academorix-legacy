"use client";

import { Toast } from "@heroui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useRouter } from "next/navigation";
import { I18nProvider, RouterProvider } from "react-aria-components";
import { useState, type ReactNode } from "react";

import { LandingAnalytics } from "@/lib/analytics";

declare module "react-aria-components" {
  interface RouterConfig {
    routerOptions: NonNullable<Parameters<ReturnType<typeof useRouter>["push"]>[1]>;
  }
}

/**
 * next-themes inlines its no-flash script. It must run from the server HTML; when React renders
 * the provider on the client (a remount after an error or not-found boundary), a JS `<script>`
 * never executes and React 19 warns "script tag inside React component". A non-JS `type` makes
 * it a data block on the client, which React skips; the script carries `suppressHydrationWarning`.
 */
const themeScriptProps =
  typeof window === "undefined" ? undefined : ({ type: "application/json" } as const);

/**
 * `locale` is the page's BCP 47 tag: React Aria (HeroUI) takes its direction and number/date
 * formats from it, not from the browser language, so `/ar` sliders and lists run right-to-left.
 */
export function Providers({ children, locale }: { children: ReactNode; locale: string }) {
  const router = useRouter();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
      }),
  );

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      scriptProps={themeScriptProps}
      themes={["light", "dark"]}
    >
      <I18nProvider locale={locale}>
        <RouterProvider navigate={router.push}>
          <QueryClientProvider client={queryClient}>
            <LandingAnalytics>
              {children}
              <Toast.Provider placement="bottom end" />
            </LandingAnalytics>
          </QueryClientProvider>
        </RouterProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
