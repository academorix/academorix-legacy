"use client";

import { ChunkReloadGuard } from "@academorix/chunk-reload/react";
import { Toast } from "@heroui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useRouter } from "next/navigation";
import { RouterProvider } from "react-aria-components";
import { useState, type ReactNode } from "react";

import { usePreviewTheme } from "@/src/app/preview-theme";
import { PAGE_NAV_TYPES } from "@/src/components/land/shell/page-nav-types";
import { LandingAnalytics } from "@/src/components/analytics/analytics";
import { initErrorReporting } from "@/src/functions/error-reporting.function";

initErrorReporting();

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

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const forcedTheme = usePreviewTheme();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
      }),
  );

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      forcedTheme={forcedTheme ?? undefined}
      scriptProps={themeScriptProps}
      themes={["light", "dark"]}
    >
      {/* a link drawn by a HeroUI control is a page change like any other (page-nav.tsx) */}
      <RouterProvider
        navigate={(href, options) =>
          router.push(href, { transitionTypes: PAGE_NAV_TYPES, ...options })
        }
      >
        <QueryClientProvider client={queryClient}>
          <LandingAnalytics>
            <ChunkReloadGuard />
            {children}
            <Toast.Provider placement="bottom end" />
          </LandingAnalytics>
        </QueryClientProvider>
      </RouterProvider>
    </ThemeProvider>
  );
}
