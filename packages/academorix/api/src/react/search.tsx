import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";

export const MIN_SEARCH_LENGTH = 2;

/** Entity hits for the command center; idle below 2 characters. Caller debounces `q`. */
export const useEntitySearch = (q: string, enabled = true) => {
  const api = useApi();
  const term = q.trim();
  return useQuery({
    queryKey: ["search", term] as const,
    queryFn: () => api.search(term),
    enabled: enabled && term.length >= MIN_SEARCH_LENGTH,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
    retry: false,
  });
};
