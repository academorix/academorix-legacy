import { ApiProvider } from "@academorix/api/react";
import { Toast } from "@heroui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { api } from "@/lib/api";
import { ThemeProvider } from "@/lib/theme";

/**
 * App-wide providers for the console SPA. Night (dark) is the console's default theme
 * (brand rule); light is supported. The router-aware bits (react-aria's RouterProvider,
 * the session, Refine) live in the root route, inside the router.
 */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
      }),
  );

  return (
    <ThemeProvider defaultTheme="dark">
      <QueryClientProvider client={queryClient}>
        <ApiProvider client={api}>
          {children}
          <Toast.Provider placement="bottom end" />
        </ApiProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
