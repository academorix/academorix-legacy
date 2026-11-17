import type { AcademyPageId, YouPageId } from "./model";

/**
 * The slot at the top of every settings page for the page's banner (UI-STANDARD-NOTICE, B1 to B9;
 * R1-115 draws it). It renders nothing yet: an empty, hidden element the banner will fill, above the
 * first section and below the page's tabs. One per page.
 */
export function SettingsBannerSlot({ page }: { page: AcademyPageId | YouPageId | null }) {
  return <div className="empty:hidden" data-settings-banner={page ?? "none"} />;
}
