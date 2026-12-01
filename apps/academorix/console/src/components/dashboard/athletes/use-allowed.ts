import { useCan } from "@refinedev/core";

/**
 * Presentation-only gate over Refine's access control (the console role matrix). Hides
 * what a role can't do; the server still authorises every write.
 */
export function useAllowed(resource: string, action: string): boolean {
  const can = useCan({ resource, action });
  return can.data?.can ?? false;
}
