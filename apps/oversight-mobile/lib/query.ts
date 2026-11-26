import { QueryClient } from "@tanstack/react-query";

/** One client for the app. The Oversight hooks set their own retries and stale times. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false },
  },
});
