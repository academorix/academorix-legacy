import type { FileRef } from "@academorix/oversight-api";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";

import { FileUpload } from "@/components/file-upload/file-upload";
import { Notice } from "@/components/notice/notice";
import { useWriteFail } from "@/components/settings/write-fail";
import { useI18n } from "@/components/i18n/i18n";
import type { PlaceReading } from "@/functions/device-place.function";

/*
 * The pieces every "I can't start here" form shares: the frame (body, then the buttons), the refusal words of a
 * presence call (`oversight.presence.refused.<reason>`: one place, the words of the contract's reasons), the photo
 * of a place (a `FileUpload` of purpose `visit_photo`, which refuses a picture in which a person may appear) and the
 * answer a form shows when it is done.
 */

export const useWayFail = () => useWriteFail("oversight.presence.refused.");

/** A form's body and, under it, its buttons. */
export function WayFrame({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div className="space-y-5">
      {children}
      <div className="flex flex-wrap justify-end gap-2">{actions}</div>
    </div>
  );
}

/** A form that is done: what happened, in words, and the one button that closes the sheet. */
export function WayDone({
  title,
  children,
  onDone,
}: {
  title: string;
  children?: ReactNode;
  onDone: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-4" data-testid="way-done">
      <Notice kind="success" role="status" title={title}>
        {children}
      </Notice>
      <div className="flex justify-end">
        <Button size="sm" variant="primary" onPress={onDone}>
          {t("oversight.presence.way.done")}
        </Button>
      </div>
    </div>
  );
}

/** The photo of a place or a gate: taken or chosen, sent and checked before the form can go on. */
export function PhotoField({
  label,
  hint,
  error,
  onChange,
  onBusyChange,
}: {
  label: string;
  hint?: ReactNode;
  /** The words under the field when the form was sent without a clean picture. */
  error?: string;
  onChange: (file: FileRef | null) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  return (
    <div className="space-y-1.5">
      <FileUpload
        showLabel
        camera
        hint={hint}
        label={label}
        purpose="visit_photo"
        onBusyChange={onBusyChange}
        onChange={onChange}
      />
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** What a reading of the place gives, for a line under a button ("Position read, accurate to 12 m"). */
export function ReadingLine({ reading }: { reading: PlaceReading | null }) {
  const { t } = useI18n();
  if (!reading) return null;
  return (
    <p className="text-sm text-muted" role="status">
      {reading.kind === "place"
        ? t("oversight.presence.place.read", { accuracy: reading.place.accuracyM })
        : t("oversight.presence.place.declined", {
            why: t(`oversight.presence.declined.${reading.reason}`),
          })}
    </p>
  );
}
