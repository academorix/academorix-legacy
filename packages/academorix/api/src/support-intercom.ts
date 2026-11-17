/*
 * The Intercom half of the support contract. Intercom is being removed, and the action catalogue
 * leaves its endpoint out, so `intercomIdentity` is not generated: this file and
 * `http/routes-support-custom.ts` are deleted together with it. `SupportApi` (generated) extends
 * `SupportIntercomApi` so the contract keeps the method.
 */

/** The only attributes Intercom ever receives (criterion 6.9). */
export const INTERCOM_ATTRIBUTE_KEYS = [
  "user_id",
  "role",
  "academy_id",
  "academy_name",
  "plan",
  "locale",
] as const;
export type IntercomAttributeKey = (typeof INTERCOM_ATTRIBUTE_KEYS)[number];

export interface IntercomIdentity {
  enabled: boolean;
  reason: string | null;
  appId: string | null;
  intercomUserJwt: string | null;
  attributes: Record<IntercomAttributeKey, string | null> | null;
  region: "us" | "eu" | "au";
}

export interface SupportIntercomApi {
  intercomIdentity(q?: { locale?: string }): Promise<IntercomIdentity>;
}
