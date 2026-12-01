import { CloudSlash } from "@gravity-ui/icons";

import { Notice } from "@/components/notice/notice";
import { useT } from "@/components/i18n/i18n";
import { useLiveIndicator } from "@/functions/live-context.function";
import { networkBannerOf } from "@/functions/network.function";
import { useOnline } from "@/hooks/use-online";

/*
 * The app strip for no connection (apps/academorix/help/src/internal/standards/ui.md "Where a notice may appear": above the top
 * bar, full width, stays while true). It says it once for the whole app, whichever screen is open:
 *
 *   offline       the browser has no network: reads wait and run again by themselves when it returns,
 *                 a change cannot be saved and nothing is queued behind the person's back
 *   unreachable   the browser is online but the live status says the server is not answering
 *
 * The strip is the more severe of the app's strips: where the beta or set-up strip would also show,
 * this one takes the place and the beta notice becomes the chip in the top bar (never two strips).
 * A polite status line announces it once; the words never carry a count or a time that would churn.
 */

/** Whether the strip shows, for a bar that must give its place to it. */
export function useOfflineBanner() {
  const online = useOnline();
  const live = useLiveIndicator();
  return networkBannerOf({ online, live });
}

export function OfflineStrip({ large = false }: { large?: boolean }) {
  const t = useT();
  const banner = useOfflineBanner();
  if (!banner) return null;
  return (
    <div data-network={banner} data-testid="offline-strip">
      <Notice
        strip
        kind="warning"
        large={large}
        role="status"
        title={
          <span className="inline-flex items-center gap-2">
            <CloudSlash aria-hidden className="size-4 shrink-0" />
            {t(`oversight.network.${banner}`)}
          </span>
        }
      />
    </div>
  );
}
