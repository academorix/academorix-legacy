import { useMyStaffPhoto } from "@academorix/api/react";

import { MeClaimsCard } from "@/src/components/staff/me-claims";
import { MePhotoWhere } from "@/src/components/staff/me-photo-where";
import { MeWorkCard } from "@/src/components/staff/me-work";
import { MeScreen } from "@/src/components/shared/me-screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";

/**
 * The staff Me tab (board MobileStaffMe): the shared account screen (the approved official photo,
 * round with the verified mark, else the character; the "Official photo" row with its status) under
 * the academy's tone pool, then where the photo shows, Work (clock, work phone, an inspector's
 * visit: ACA-2486) and the member's own expense claims.
 *
 * Only what has a server read is mounted: the photo (`useMyStaffPhoto`) and the claims
 * (`useExpenses`, behind the server's `expenses.view` grant). Tasks, checklists, the week's shifts,
 * credentials, payslips and the member's own website consent have no read or write yet; their
 * pieces (`me-tasks`, `me-week`, `me-credentials`, `me-payslips`, `MePhotoWhere`'s `website`) are
 * built and wait for data, and show nothing here until it exists.
 */
export function StaffMe() {
  // The same read the account screen makes (one query key): eligible = holds a staff role here.
  const mine = useMyStaffPhoto(true);
  const official = mine.data?.eligible ? mine.data : null;
  return (
    <MeScreen
      lead={<ToneGlow testID="staffMe.glow" />}
      afterProfile={
        <>
          {official ? <MePhotoWhere hasApproved={!!official.approved} index={1} /> : null}
          <MeWorkCard />
          <MeClaimsCard index={2} />
        </>
      }
    />
  );
}
