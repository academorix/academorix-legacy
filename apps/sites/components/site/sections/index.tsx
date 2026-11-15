import type { PublicSiteSection } from "@academorix/domain";
import type { ReactNode } from "react";

import type { SiteCtx } from "../ctx";
import { BranchesSection } from "./branches";
import { CoachesSection } from "./coaches";
import { ContactSection } from "./contact";
import { CtaSection } from "./cta";
import { EventsSection } from "./events";
import { FaqSection } from "./faq";
import { FeaturesSection } from "./features";
import { FeesSection } from "./fees";
import { GallerySection } from "./gallery";
import { NewsSection } from "./news";
import { NumbersSection } from "./numbers";
import { ProgrammesSection } from "./programmes";
import { QuotesSection } from "./quotes";
import { ResultsSection } from "./results";
import { ScheduleSection } from "./schedule";
import { TextSection } from "./text";
import { TrialsSection } from "./trials";
import { Hero } from "./hero";
import { AppSection } from "./app";
import { DownloadSection } from "./download";
import { FormSection } from "./form";
import { MapSection } from "./map";
import { OpenDaySection } from "./openday";
import { PartnersSection } from "./partners";
import { SocialSection } from "./social";
import { VideoSection } from "./video";

/*
 * One section of a revamped page, by kind (canvas SiteSectionsText / SiteSectionsLive and the page
 * boards). Each kind is drawn by its own file in this folder; this switch only routes.
 */
export function SiteSection({
  s,
  ctx,
  first,
}: {
  s: PublicSiteSection;
  ctx: SiteCtx;
  /** The page's first section: its heading is the page's h1. */
  first: boolean;
}): ReactNode {
  switch (s.kind) {
    case "hero":
      return <Hero ctx={ctx} first={first} s={s} />;
    case "text":
      return <TextSection ctx={ctx} first={first} s={s} />;
    case "features":
      return <FeaturesSection ctx={ctx} first={first} s={s} />;
    case "numbers":
      return <NumbersSection ctx={ctx} first={first} s={s} />;
    case "faq":
      return <FaqSection ctx={ctx} first={first} s={s} />;
    case "cta":
      return <CtaSection ctx={ctx} first={first} s={s} />;
    case "contact":
      return <ContactSection ctx={ctx} first={first} s={s} />;
    case "events":
      return <EventsSection ctx={ctx} first={first} s={s} />;
    case "programmes":
      return <ProgrammesSection ctx={ctx} first={first} s={s} />;
    case "schedule":
      return <ScheduleSection ctx={ctx} first={first} s={s} />;
    case "trials":
      return <TrialsSection ctx={ctx} first={first} s={s} />;
    case "fees":
      return <FeesSection ctx={ctx} first={first} s={s} />;
    case "branches":
      return <BranchesSection ctx={ctx} first={first} s={s} />;
    case "gallery":
      return <GallerySection ctx={ctx} first={first} s={s} />;
    case "quotes":
      return <QuotesSection ctx={ctx} first={first} s={s} />;
    case "coaches":
      return <CoachesSection ctx={ctx} first={first} s={s} />;
    case "news":
      return <NewsSection ctx={ctx} first={first} s={s} />;
    case "results":
      return <ResultsSection ctx={ctx} first={first} s={s} />;
    case "video":
      return <VideoSection ctx={ctx} first={first} s={s} />;
    case "social":
      return <SocialSection ctx={ctx} first={first} s={s} />;
    case "download":
      return <DownloadSection ctx={ctx} first={first} s={s} />;
    case "map":
      return <MapSection ctx={ctx} first={first} s={s} />;
    case "openday":
      return <OpenDaySection ctx={ctx} first={first} s={s} />;
    case "partners":
      return <PartnersSection ctx={ctx} first={first} s={s} />;
    case "form":
      return <FormSection ctx={ctx} first={first} s={s} />;
    case "app":
      return <AppSection ctx={ctx} first={first} s={s} />;
  }
}
