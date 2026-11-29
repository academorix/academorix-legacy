import type { HandshakeInspector, LocalizedText, VisitKind } from "@academorix/oversight-api";

import { PersonAvatar } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Who is at the door, as the academy sees it after reading a code: the inspector's name and APPROVED official photo,
 * the authority and the kind of visit. Nothing else of the person (no position, no flag), and never a mystery
 * visit. A person with no approved photo on file is said plainly, so the academy does not confirm someone it does
 * not recognise on the strength of a drawn face.
 */

/** Whether the picture is the approved official photo (the one the verified mark is drawn on). */
export const hasApprovedPhoto = (inspector: HandshakeInspector): boolean =>
  inspector.picture?.kind === "photo" && inspector.picture.verified;

export function VisitorCard({
  inspector,
  authority,
  kind,
}: {
  inspector: HandshakeInspector;
  authority: { name: LocalizedText; shortName: string };
  kind: VisitKind;
}) {
  const { t, text, td } = useI18n();
  const approved = hasApprovedPhoto(inspector);
  return (
    <section
      aria-label={t("oversight.handshake.visitor.label")}
      className="space-y-3 rounded-surface bg-surface p-4 shadow-surface"
    >
      <div className="flex items-center gap-4">
        <PersonAvatar person={inspector} size="lg" />
        <div className="min-w-0">
          <p className="type-section-title wrap-break-word">{text(inspector.name)}</p>
          <p className="text-sm text-muted wrap-break-word">
            {t("oversight.handshake.visitor.from", { authority: text(authority.name) })}
          </p>
          <p className="text-sm text-muted">
            {t("oversight.handshake.visitor.kind", {
              kind: td(`oversight.visit.kind.${kind}`, kind),
            })}
          </p>
        </div>
      </div>
      {approved ? (
        <p className="text-sm text-muted">{t("oversight.handshake.visitor.approved")}</p>
      ) : (
        <Notice kind="warning" role="note" title={t("oversight.handshake.visitor.noPhoto")}>
          {t("oversight.handshake.visitor.noPhotoWhy")}
        </Notice>
      )}
    </section>
  );
}
