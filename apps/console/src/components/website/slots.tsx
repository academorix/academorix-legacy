import { BrandDraftProvider } from "./brand-draft";
import { BrandTab, PublishBrandSummary } from "./brand-tab";
import { LiveItems } from "./live-items";
import { AppSurface, EmailSurface, InvoiceSurface } from "./samples";
import { SitePresenceAvatars, SitePresenceProvider } from "./site-presence";
import type { EditorProviderProps, WebsiteEditorSlots } from "./slot-types";

/*
 * What fills the Website editor's slots (`slot-types.ts`). The editor reads this one object;
 * other work adds its components here (Brand tab, the app / email / invoice samples, presence,
 * the live sections' pickers) and leaves the editor's own files alone. An empty slot shows a
 * placeholder or nothing.
 *
 * `SectionMarker` stays empty: a Presence Event carries who and their state, never which section
 * (`isContentFree` in `@academorix/collaboration`), so "editing" shows in the top bar instead.
 */

/** The site's presence Room and the staged brand, around the whole editor. */
function WebsiteProvider({ selectedSectionId, children }: EditorProviderProps) {
  return (
    <SitePresenceProvider editing={selectedSectionId !== null}>
      <BrandDraftProvider>{children}</BrandDraftProvider>
    </SitePresenceProvider>
  );
}

export const WEBSITE_SLOTS: WebsiteEditorSlots = {
  Provider: WebsiteProvider,
  Presence: SitePresenceAvatars,
  BrandTab,
  surfaces: { app: AppSurface, email: EmailSurface, invoice: InvoiceSurface },
  LiveItems,
  PublishBrandSummary,
};
