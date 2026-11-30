/** Section components of the "integrations" area: section `_type` → component. */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { IntegrationAlike, IntegrationBody, IntegrationHero } from "./detail";
import {
  IntegrationsControls,
  IntegrationsDirectory,
  IntegrationsHero,
  IntegrationsReach,
} from "./directory";
import { IntegrationsAppsBlock, IntegrationsHubBlock, IntegrationsRequestBlock } from "./hub";
import { IntegrationsClose, IntegrationsNext, IntegrationsWords } from "./parts";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  integrationsWords: IntegrationsWords,
  integrationsHero: IntegrationsHero,
  integrationsDirectory: IntegrationsDirectory,
  integrationsControls: IntegrationsControls,
  integrationsReach: IntegrationsReach,
  integrationsNext: IntegrationsNext,
  integrationsClose: IntegrationsClose,
  integrationsHub: IntegrationsHubBlock,
  integrationsApps: IntegrationsAppsBlock,
  integrationsRequest: IntegrationsRequestBlock,
  integrationHero: IntegrationHero,
  integrationBody: IntegrationBody,
  integrationAlike: IntegrationAlike,
} as Record<string, ComponentType<SectionProps<never>>>;
