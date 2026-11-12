import { useSearchEntities } from "../generated/hooks/search";

/*
 * Entity search for the command center. The read is generated (row 14.4,
 * `generated/hooks/search.ts`: kept on screen while typing, fresh for 15 s, no retry); this file
 * only holds the screen rule — trim, and stay idle below 2 characters.
 */

export const MIN_SEARCH_LENGTH = 2;

/** Entity hits for the command center; idle below 2 characters. Caller debounces `q`. */
export const useEntitySearch = (q: string, enabled = true) => {
  const term = q.trim();
  return useSearchEntities(enabled && term.length >= MIN_SEARCH_LENGTH ? term : null);
};
