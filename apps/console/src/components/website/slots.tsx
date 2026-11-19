import { BrandDraftProvider } from "./brand-draft";
import { BrandTab, PublishBrandSummary } from "./brand-tab";
import { EditorCrest } from "./editor-crest";
import { InvoicePaperSurface } from "./editor-extras-invoice";
import { LiveItems } from "./live-items";
import { SitePicturesService } from "./pictures-service";
import { AppSurface, EmailSurface } from "./samples";
import { SitePresenceAvatars, SitePresenceProvider, SiteSectionMarker } from "./site-presence";
import type { EditorProviderProps, WebsiteEditorSlots } from "./slot-types";

/*
 * What fills the Website editor's slots (`slot-types.ts`). The editor reads this one object;
 * other work adds its components here (Brand tab, the app / email / invoice samples, presence,
 * the live sections' pickers) and leaves the editor's own files alone. An empty slot shows a
 * placeholder or nothing.
 *
 * A Presence Event carries who and their state, never which section (`isContentFree` in
 * `@academorix/collaboration`), so in 3a "editing" shows in the top bar. `SectionMarker` reads the
 * shared live draft's awareness instead (`sites.coedit`, plan §18.7: the selected section id only)
 * and renders nothing outside it.
 */

/** The site's presence Room, the staged brand and the picture service, around the whole editor. */
function WebsiteProvider({ selectedSectionId, children }: EditorProviderProps) {
  return (
    <SitePresenceProvider editing={selectedSectionId !== null}>
      <BrandDraftProvider>
        <SitePicturesService>{children}</SitePicturesService>
      </BrandDraftProvider>
    </SitePresenceProvider>
  );
}

export const WEBSITE_SLOTS: WebsiteEditorSlots = {
  Provider: WebsiteProvider,
  Presence: SitePresenceAvatars,
  Crest: EditorCrest,
  SectionMarker: SiteSectionMarker,
  BrandTab,
  // The invoice as families get it: the A4 paper (canvas EditorTypeInvoice).
  surfaces: { app: AppSurface, email: EmailSurface, invoice: InvoicePaperSurface },
  LiveItems,
  PublishBrandSummary,
};
