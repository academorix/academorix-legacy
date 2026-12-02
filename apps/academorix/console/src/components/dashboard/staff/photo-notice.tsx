import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { STAFF_PHOTO_NOTICE_VERSION } from "@academorix/domain";
import { pendingReviewLine } from "@academorix/i18n";
import { Button } from "@heroui/react";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT, useTn } from "@/components/i18n/i18n";
import { photoNoticeView } from "@/functions/staff-photo.function";

/** The academy's switch (on by default) and the member's own acknowledged notice version. */
export const REQUIRE_ACK_SETTING = "staff.photo.requireAcknowledgement";
export const NOTICE_ACK_SETTING = "staff.photo.noticeAcknowledged";

/*
 * The staff notice line on My profile › Official photo (ACA-683, SP-4; CTO decision 2026-11-26):
 * "Your photo is shown to families and children in the app." While the academy asks for it
 * (`staff.photo.requireAcknowledgement`, on by default) the member's approved photo is held back
 * from everyone else, who see their initials / character, until they press "I understand". That
 * saves the notice version in their own per-academy setting, whose history is the record (who +
 * when). The server re-checks the value; this only offers the button. Where nobody has signed off
 * the notice's translation it reads in the approved English, with the "translation pending review"
 * line (ACA-2987).
 */
export function StaffPhotoNotice() {
  const t = useT();
  const tn = useTn();
  const academy = useEffectiveSettings("tenant");
  const mine = useEffectiveSettings("user");
  const save = useSaveSetting();

  const require = academy.data?.entries.find((e) => e.key === REQUIRE_ACK_SETTING);
  const ack = mine.data?.entries.find((e) => e.key === NOTICE_ACK_SETTING) ?? null;
  const view = photoNoticeView({
    requireValue: require?.value,
    acknowledgedValue: ack?.value,
    loaded: mine.isSuccess && !!ack,
  });

  const pending = pendingReviewLine(t, [
    "console.staffPhoto.notice.line",
    "console.staffPhoto.notice.acknowledge",
  ]);

  const acknowledge = () =>
    save.mutate(
      {
        scope: "user",
        key: NOTICE_ACK_SETTING,
        value: STAFF_PHOTO_NOTICE_VERSION,
        expectedVersion: ack?.rowVersion,
      },
      {
        onSuccess: () => notify.success(t("console.staffPhoto.notice.saved")),
        onError: (e) => notify.apiError(e),
      },
    );

  return (
    <Notice
      actions={
        view.offerAcknowledge ? (
          <Button
            aria-label={t("console.staffPhoto.notice.acknowledgeA11y")}
            isDisabled={save.isPending}
            size="sm"
            variant="primary"
            onPress={acknowledge}
          >
            {tn("console.staffPhoto.notice.acknowledge")}
          </Button>
        ) : null
      }
      data-testid="staff-photo-notice"
      kind={view.acknowledged ? "success" : "info"}
      title={tn("console.staffPhoto.notice.line")}
    >
      {view.acknowledged
        ? tn("console.staffPhoto.notice.acknowledged")
        : view.photoHeld
          ? tn("console.staffPhoto.notice.held")
          : tn("console.staffPhoto.notice.optional")}
      {pending ? <span className="mt-1 block type-caption text-muted">{pending}</span> : null}
    </Notice>
  );
}
