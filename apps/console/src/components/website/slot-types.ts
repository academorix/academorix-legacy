import type {
  SiteBranchesSection,
  SiteCoachesSection,
  SiteFeesSection,
  SiteLocale,
  SiteProgrammesSection,
  SiteScheduleSection,
  SiteTrialsSection,
} from "@academorix/domain";
import type { ComponentType, ReactNode } from "react";

/*
 * The Website editor's slots (plan sites-builder-2026-11-12 §3, §7): the parts other work fills
 * without editing the editor itself. Each is optional; an empty slot shows a calm placeholder
 * (or nothing). Fill them in `slots.tsx` only.
 *
 * Every slot reads its own data through `@academorix/api/react` hooks and decides nothing about
 * permissions: the server's answers do (`canEdit`, `canShowFees`, the theme draft's `canEdit`).
 */

/** A live section the academy fills by choosing records one by one (never "all"). */
export type LiveSection =
  | SiteProgrammesSection
  | SiteScheduleSection
  | SiteTrialsSection
  | SiteFeesSection
  | SiteBranchesSection
  | SiteCoachesSection;

/** The language the editor is writing in, and the site's languages (default first). */
export interface EditorLanguage {
  /** The language being edited (the top bar's Language switch). */
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  /** The site's languages, `defaultLocale` included. */
  locales: readonly SiteLocale[];
}

/**
 * The item picker of a live section, drawn inside that section's settings under its own fields.
 * It lists records through the owning service's console endpoint (only what the editor may read),
 * and each chosen item gets its public label typed per language (prefilled with nothing).
 */
export interface LiveItemsProps extends EditorLanguage {
  section: LiveSection;
  /** Replace the section (items added, removed, reordered, labelled); one undo step per call. */
  onChange: (next: LiveSection) => void;
  /** The server says this person may choose fee plans and show fees (`canShowFees`). */
  canShowFees: boolean;
}

/** The Brand tab's body (logo light / dark, icon, colours with the contrast check). */
export interface BrandTabProps {
  /** The editor's language, for any per-language sample text. */
  lang: SiteLocale;
}

/** A preview surface other than the website (a sample, labelled "Sample"). */
export interface SurfaceProps {
  lang: SiteLocale;
}

/** Wraps the whole editor (a presence room, a staged-brand query). */
export interface EditorProviderProps {
  /** The section this person has selected (presence markers carry the id only). */
  selectedSectionId: string | null;
  children: ReactNode;
}

export interface WebsiteEditorSlots {
  Provider?: ComponentType<EditorProviderProps>;
  /** Top bar: who else has the editor open (`PresenceAvatars`). */
  Presence?: ComponentType;
  /** Top bar: the academy's crest, from the brand as staged in the editor (decorative). */
  Crest?: ComponentType<{ size: number }>;
  /** A section row's marker: someone else is editing this section. */
  SectionMarker?: ComponentType<{ sectionId: string }>;
  /** The Pages tab's sibling: the Brand tab body. */
  BrandTab?: ComponentType<BrandTabProps>;
  /** Mobile app, Email, Invoice samples in the preview switcher. */
  surfaces?: Partial<Record<"app" | "email" | "invoice", ComponentType<SurfaceProps>>>;
  /** The chosen-records picker of each live section. */
  LiveItems?: ComponentType<LiveItemsProps>;
  /**
   * The Publish dialog's brand block ("Applies to the app, emails and invoices"): renders the
   * staged brand changes, or nothing when none is staged or this person can't change the brand.
   */
  PublishBrandSummary?: ComponentType;
}
