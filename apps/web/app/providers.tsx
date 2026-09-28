"use client";

import { ApiProvider } from "@academorix/api/react";
import { Toast } from "@heroui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useRouter } from "next/navigation";
import { RouterProvider } from "react-aria-components";
import { useState, type ReactNode } from "react";

import { LandingAnalytics } from "@/lib/analytics";
import { api } from "@/lib/api";

declare module "react-aria-components" {
  interface RouterConfig {
    routerOptions: NonNullable<Parameters<ReturnType<typeof useRouter>["push"]>[1]>;
  }
}

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
      }),
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem themes={["light", "dark"]}>
      <RouterProvider navigate={router.push}>
        <QueryClientProvider client={queryClient}>
          <ApiProvider client={api}>
            <LandingAnalytics>
              {children}
              <Toast.Provider placement="bottom end" />
            </LandingAnalytics>
          </ApiProvider>
        </QueryClientProvider>
      </RouterProvider>
    </ThemeProvider>
  );
}
