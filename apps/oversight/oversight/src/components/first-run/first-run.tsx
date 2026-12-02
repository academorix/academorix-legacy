import type { OversightSession } from "@academorix/oversight-api";
import { useSession } from "@academorix/oversight-api/react";

import { AsOfLine } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * An authority's first days (design canvas, board CcFirstRun). While the session carries
 * `setup`, no figure about children exists yet: the shell says how far the set-up is, and a page
 * says "No figures yet" where its "Worked out at" line would be.
 */

type Setup = NonNullable<OversightSession["setup"]>;

/** The strip under the beta strip: how many of the guide's steps are done. */
export function SetupStrip({ setup }: { setup: Setup }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const session = useSession();
  return (
    <Notice
      strip
      role="note"
      title={
        <span className="inline-flex flex-wrap items-center justify-center gap-x-3">
          {t("oversight.firstRun.strip", { done: n(setup.done), of: n(setup.of) })}
          {session.data?.can.setUpOversight ? (
            <ActionLink href="/pilot/setup">{t("oversight.firstRun.setUp")}</ActionLink>
          ) : null}
        </span>
      }
    />
  );
}

/** In the place of a page's "Worked out at" line. */
export function NoFiguresYet() {
  const { t } = useI18n();
  return <AsOfLine at="">{t("oversight.firstRun.noFigures")}</AsOfLine>;
}

/** "First figures tonight at 02:00", or the day when it is further off. */
export function useFirstFigures(session: OversightSession): string | null {
  const { t } = useI18n();
  const { time, day } = useFmt();
  const { setup } = session;
  if (!setup) return null;
  // "Tonight" is the night that follows the server's today.
  const hours = (Date.parse(setup.firstFiguresAt) - Date.parse(session.now)) / 3_600_000;
  return hours <= 24
    ? t("oversight.firstRun.firstFigures.tonight", { time: time(setup.firstFiguresAt) })
    : t("oversight.firstRun.firstFigures.on", {
        date: day(setup.firstFiguresAt),
        time: time(setup.firstFiguresAt),
      });
}
