import { REGISTRY_SPORTS } from "@academorix/domain";

/**
 * A sport key the registry knows. Any other key stays off the page (`sportNames`), out of the
 * JSON-LD (`academyFacts`) and out of llms.txt (`llmsTxt`): never shown raw.
 */
export const isRegistrySport = (key: string): boolean =>
  (REGISTRY_SPORTS as readonly string[]).includes(key);
