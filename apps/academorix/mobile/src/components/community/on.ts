import { useModuleOn } from "@/src/functions/modules.function";

/**
 * Whether the academy's `community` module is on (the Member Config's answer). Every hook that
 * follows the community stream takes it: while off, no socket is opened (the server refuses it).
 */
export const useCommunityOn = (): boolean => useModuleOn("community");
