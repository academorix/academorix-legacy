import { useApi } from "@academorix/api/react";
import type { SiteFormSettings } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/*
 * The website's form settings (canvas EditorForms, SiteTrialInstant "The setting"), over
 * marketing `GET` / `PUT /marketing/site/forms` (services/comms/marketing/site-forms.ts; tenant
 * from the session, `site.content.edit`). The calls go through the console's API client by name;
 * until the route table in `@academorix/api` maps them (lead: see the w3-booking-forms report,
 * "API wiring"), the client answers "not available" and the drawer shows that state. Keys sit
 * under "marketing" so a publish refreshes them.
 */

export interface SiteFormProgramme {
  ref: string;
  label: string;
  place: string | null;
  trialDates: number;
  full: boolean;
}

export interface SiteFormPerson {
  userId: string;
  name: string;
}

export interface SiteFormSettingsView {
  settings: SiteFormSettings;
  smsReady: boolean;
  /** The verified text message provider's key (`unifonic`, `twilio`), or null. */
  smsProvider: string | null;
  programmes: SiteFormProgramme[];
  /** "Enrolment team · 3": the members who work leads. */
  team: SiteFormPerson[];
  /** "Add someone": staff who may get the notice. */
  people: SiteFormPerson[];
  updatedAt: string | null;
}

interface FormsApi {
  siteFormSettings(): Promise<SiteFormSettingsView>;
  saveSiteFormSettings(i: { settings: SiteFormSettings }): Promise<SiteFormSettingsView>;
}

const useFormsApi = (): FormsApi => useApi() as unknown as FormsApi;

export const formsKeys = { settings: ["marketing", "site-forms"] as const };

export function useSiteFormSettings() {
  const api = useFormsApi();
  return useQuery({
    queryKey: formsKeys.settings,
    queryFn: () => api.siteFormSettings(),
    retry: false,
  });
}

export function useSaveSiteFormSettings() {
  const api = useFormsApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: SiteFormSettings) => api.saveSiteFormSettings({ settings }),
    onSuccess: (view) => qc.setQueryData(formsKeys.settings, view),
  });
}
