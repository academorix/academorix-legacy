import type { StaffPhotoElsewhere } from "@academorix/api";
import { useReuseMyStaffPhoto, useStaffPhotosElsewhere } from "@academorix/api/react";
import { STAFF_PHOTO_REUSE_CONSENT_VERSION } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";

/*
 * My profile › Official photo › "Use a photo from another academy" (ACA-1473, CTO ruling). Lists
 * the caller's OWN approved photos in their other academies (the server reads their own
 * memberships only). "Use this photo" opens the consent sentence naming both academies; on "I
 * agree" a fresh copy arrives here as a WAITING photo for this academy's review. Nothing shows
 * when there is nothing to reuse. Only the person ever sees or starts this: no reviewer or admin
 * screen has it. "I agree" sends the version of the wording this screen showed
 * (`console.staffPhoto.reuse.consentBody`); the server refuses another one, and its message asks
 * the person to read the current wording again.
 */
export function ReusePhotoStep({ disabled }: { disabled?: boolean }) {
  const t = useT();
  const tn = useTn();
  const elsewhere = useStaffPhotosElsewhere();
  const reuse = useReuseMyStaffPhoto();
  const [picked, setPicked] = useState<StaffPhotoElsewhere | null>(null);
  const data = elsewhere.data;
  if (!data || data.photos.length === 0) return null;

  const agree = async () => {
    if (!picked) return;
    try {
      await reuse.mutateAsync({
        fromAcademyId: picked.academyId,
        consent: true,
        consentVersion: STAFF_PHOTO_REUSE_CONSENT_VERSION,
      });
      notify.success(t("console.staffPhoto.reuse.done"));
      setPicked(null);
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  return (
    <section
      aria-labelledby="reuse-photo-title"
      className="space-y-3 rounded-xl border border-border p-4"
      data-testid="reuse-photo-step"
    >
      <div className="space-y-1">
        <h3 className="type-h5" id="reuse-photo-title">
          {t("console.staffPhoto.reuse.title")}
        </h3>
        <p className="type-small text-muted">{t("console.staffPhoto.reuse.help")}</p>
      </div>
      <ul className="flex flex-wrap gap-4">
        {data.photos.map((p) => (
          <li key={p.academyId} className="flex items-center gap-3">
            {p.url ? (
              <img
                alt={t("console.staffPhoto.reuse.photoA11y", { academy: p.academyName })}
                className="size-14 shrink-0 rounded-full bg-surface object-cover"
                src={p.url}
              />
            ) : null}
            <div className="min-w-0 space-y-1">
              <p className="type-small font-body-medium">{p.academyName}</p>
              <Button
                aria-label={t("console.staffPhoto.reuse.useA11y", { academy: p.academyName })}
                isDisabled={disabled || reuse.isPending}
                size="sm"
                variant="secondary"
                onPress={() => setPicked(p)}
              >
                {t("console.staffPhoto.reuse.use")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        isOpen={picked !== null}
        spec={
          picked
            ? {
                title: tn("console.staffPhoto.reuse.consentTitle", { to: data.academyName }),
                body: tn("console.staffPhoto.reuse.consentBody", {
                  from: picked.academyName,
                  to: data.academyName,
                }),
                confirmLabel: tn("console.staffPhoto.reuse.confirm"),
              }
            : null
        }
        onConfirm={agree}
        onOpenChange={(open) => {
          if (!open) setPicked(null);
        }}
      />
    </section>
  );
}
