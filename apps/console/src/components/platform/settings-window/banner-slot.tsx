import { SettingsBanner } from "../settings-banner";
import { bannerFor } from "../settings-banner/registry";
import { picturesShown } from "../settings-banner/model";
import { usePreferences } from "../preferences";
import { useSettingsPictures } from "../settings-banner/use-settings-pictures";
import type { AcademyPageId, YouPageId } from "./model";

/**
 * The slot at the top of every settings page for the page's banner (UI-STANDARD-NOTICE, B1 to B9),
 * above the first section and below the page's tabs. One per page. A page with no composition renders
 * nothing; Appearance's own live preview is its banner. The strip sits in the flow (never sticky), so a
 * found row's scroll (R2) always lands past it.
 */
export function SettingsBannerSlot({ page }: { page: AcademyPageId | YouPageId | null }) {
  const { prefs } = usePreferences();
  const entry = bannerFor(page);
  const setting = useSettingsPictures().value;
  return (
    <div className="empty:hidden" data-settings-banner={page ?? "none"}>
      {entry ? (
        <SettingsBanner
          {...entry}
          pageId={page ?? undefined}
          pictures={picturesShown(setting, prefs.density)}
        />
      ) : null}
    </div>
  );
}
