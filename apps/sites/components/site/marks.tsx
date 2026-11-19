import type { SiteCtx } from "./ctx";
import { Ic } from "./icons";

/*
 * The Verified marks an academy site draws (board VerifiedMarksPublic), shared by the coach card,
 * the programme card's coach, the trial booking's coach and a news post's author. The SERVER decides
 * every mark (`SiteLiveData.marks`, a news author's `verified`): these parts only draw what they are
 * given, and each is drawn only for a mark the server sent. The sheet (styles/v3/marks,
 * public/v3/generated/marks.css) is linked by whatever draws a mark, so a page with none never
 * loads it; React puts it in the head once, however many ask.
 */

/**
 * The server's Verified coach mark for the coach with this public key (the key every coach item,
 * trial coach and programme card coach carries): true only when the live data says so. A coach the
 * server sent no mark for has none, and nothing here works one out.
 */
export const isVerifiedCoach = (ctx: Pick<SiteCtx, "live">, key: string): boolean =>
  ctx.live?.marks?.coaches[key]?.verified === true;

/** The marks sheet: the Coaches page's chip row and panel, and the shield on a photo. */
export function MarksSheet() {
  return <link href="/v3/generated/marks.css?v=2" precedence="default" rel="stylesheet" />;
}

/**
 * The brand's slanted shield on the corner of a coach's official photo (a clip-path, so it never
 * mirrors in a right-to-left page). Decorative: the card carries the words ("Verified coach", for
 * screen readers on the small ones). `small` for the 28 to 48 px photos of a programme card, a
 * trial and a news author.
 */
export function PhotoMark({ small }: { small?: boolean }) {
  return (
    <>
      <MarksSheet />
      <span aria-hidden="true" className={small ? "w10-vm s" : "w10-vm"}>
        <Ic name="check" />
      </span>
    </>
  );
}
