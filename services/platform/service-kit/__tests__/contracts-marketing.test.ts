import type {
  AudienceView,
  AutomationView,
  BoostDetail,
  BoostList,
  BoostPicture,
  CampaignDetail,
  CampaignResultsView,
  CampaignSummary,
  ContactImport,
  InAppCampaigns,
  InAppResults,
  MyInAppMessage,
  MarketingAudienceOptions,
  MarketingAudiencePreview,
  MarketingOverview,
  MarketingReport,
  MarketingSettingsView,
  MarketingTemplateView,
  MetaAdsView,
  MyMarketingConsent,
  MyReferral,
  PersonConsentView,
  ReferralPage,
  ReferralView,
  SmsProviderView,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  AudienceOptionsWire,
  AudiencePreviewWire,
  AudienceViewWire,
  AutomationViewWire,
  CampaignDetailWire,
  CampaignResultsViewWire,
  CampaignSummaryWire,
  InAppCampaignsWire,
  InAppResultsWire,
  MyConsentWire,
  MyInAppMessageWire,
  MyReferralWire,
  OverviewWire,
  PersonConsentViewWire,
  ReferralListWire,
  ReferralWire,
  ReportWire,
  SettingsViewWire,
  TemplateViewWire,
} from "../../../academorix/marketing/src/modules/marketing/functions/wire.function";
import type { ContactImportWire } from "../../../academorix/marketing/src/modules/consent/actions/imports.action";
import type {
  BoostDetailWire,
  BoostListWire,
  BoostPicturesWire,
  MetaAdsWire,
} from "../../../academorix/marketing/src/modules/site/actions/wire-boost";
import type { SmsProviderViewWire } from "../../notifications/src/modules/notifications/actions/sms-api.action";

/*
 * Contract drift check for marketing (spec 048, type level, like contracts.test.ts): every
 * `MarketingApi` result must fit the wire type the endpoint returns, field for field.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
const fits = <T extends true>(v: T) => v;

describe("marketing wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<CampaignSummary, CampaignSummaryWire>>(true),
      fits<Fits<CampaignDetail, CampaignDetailWire>>(true),
      fits<Fits<CampaignResultsView, CampaignResultsViewWire>>(true),
      fits<Fits<AudienceView, AudienceViewWire>>(true),
      fits<Fits<MarketingAudiencePreview, AudiencePreviewWire>>(true),
      fits<Fits<MarketingAudienceOptions, AudienceOptionsWire>>(true),
      fits<Fits<MarketingTemplateView, TemplateViewWire>>(true),
      fits<Fits<AutomationView, AutomationViewWire>>(true),
      fits<Fits<MarketingReport, ReportWire>>(true),
      fits<Fits<MarketingOverview, OverviewWire>>(true),
      fits<Fits<MarketingSettingsView, SettingsViewWire>>(true),
      fits<Fits<PersonConsentView, PersonConsentViewWire>>(true),
      fits<Fits<MyMarketingConsent, MyConsentWire>>(true),
      fits<Fits<SmsProviderView, SmsProviderViewWire>>(true),
      fits<Fits<ReferralView, ReferralWire>>(true),
      fits<Fits<ReferralPage, ReferralListWire>>(true),
      fits<Fits<MyReferral, MyReferralWire>>(true),
      fits<Fits<ContactImport, ContactImportWire>>(true),
      fits<Fits<InAppCampaigns, InAppCampaignsWire>>(true),
      fits<Fits<InAppResults, InAppResultsWire>>(true),
      fits<Fits<MyInAppMessage, MyInAppMessageWire>>(true),
      fits<Fits<MetaAdsView, MetaAdsWire>>(true),
      fits<Fits<BoostList, BoostListWire>>(true),
      fits<Fits<BoostDetail, BoostDetailWire>>(true),
      fits<Fits<{ items: readonly BoostPicture[] }, BoostPicturesWire>>(true),
    ]).toHaveLength(25);
  });
});
