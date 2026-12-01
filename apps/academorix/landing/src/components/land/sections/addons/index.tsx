/**
 * Section components of the "addons" area: section `_type` → component. The registry
 * (`../registry.tsx` via `../areas.ts`) spreads this map. The sixteen add-on pages
 * (`/pricing/add-ons/<slug>`) are one page type: shared parts in `./shared`, a folder per page for
 * what is its own (`./payroll-wps` is the reference). See `./README.md`.
 */
import type { ComponentType } from "react";

import type { AddOnHeroSection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { PayrollHero, PayrollLedger, PayrollRun } from "./payroll-wps";
import { AdsChannels, AdsConsent, AdsHero, AdsLeaves, AdsMoney, AdsSteps } from "./ads-connector";
import { BgCredentials, BgHero, BgPrivacy } from "./background-check";
import { DevApiHero, DevApiKeys, DevApiRequests, DevApiWebhooks } from "./developer-api";
import { LiveHero, LiveReplays, LiveWatch } from "./live-streaming";
import { SignHero, SignRecord } from "./e-signatures";
import { SmsHero, SmsRequest } from "./sms-sender";
import { StoreHero, StoreListing, StoreStands } from "./store-app";
import { VideoCheck, VideoHero, VideoShare } from "./video-analysis";
import { BRAND_SECTIONS } from "./brand/sections";
import { STUDIO_SECTIONS } from "./studio-group";
import { AddOnHeroShell } from "./shared/hero";
import {
  AddOnFeatures,
  AddOnNeeds,
  AddOnPricing,
  AddOnQuestions,
  AddOnRelated,
} from "./shared/sections";

/** The generic hero: the shared shell with no picture of its own (a page's own hero replaces it). */
function AddOnHero({ section, site }: SectionProps<AddOnHeroSection>) {
  return <AddOnHeroShell section={section} site={site} />;
}

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  addOnHero: AddOnHero,
  ...BRAND_SECTIONS,
  ...STUDIO_SECTIONS,
  aoPayrollHero: PayrollHero,
  aoPayrollRun: PayrollRun,
  aoPayrollLedger: PayrollLedger,
  aoDevApiHero: DevApiHero,
  aoDevApiKeys: DevApiKeys,
  aoDevApiWebhooks: DevApiWebhooks,
  aoDevApiRequests: DevApiRequests,
  aoLiveHero: LiveHero,
  aoLiveWatch: LiveWatch,
  aoLiveReplays: LiveReplays,
  aoAdsHero: AdsHero,
  aoAdsSteps: AdsSteps,
  aoAdsChannels: AdsChannels,
  aoAdsMoney: AdsMoney,
  aoAdsLeaves: AdsLeaves,
  aoAdsConsent: AdsConsent,
  aoBgHero: BgHero,
  aoBgCredentials: BgCredentials,
  aoBgPrivacy: BgPrivacy,
  aoSignHero: SignHero,
  aoSignRecord: SignRecord,
  aoSmsHero: SmsHero,
  aoStoreHero: StoreHero,
  aoStoreStands: StoreStands,
  aoStoreListing: StoreListing,
  aoSmsRequest: SmsRequest,
  aoVideoHero: VideoHero,
  aoVideoCheck: VideoCheck,
  aoVideoShare: VideoShare,
  addOnFeatures: AddOnFeatures,
  addOnNeeds: AddOnNeeds,
  addOnPricing: AddOnPricing,
  addOnQuestions: AddOnQuestions,
  addOnRelated: AddOnRelated,
} as unknown as Record<string, ComponentType<SectionProps<never>>>;
