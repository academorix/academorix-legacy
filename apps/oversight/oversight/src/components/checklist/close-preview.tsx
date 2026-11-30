import type { CloseMissing, VisitChecklist, VisitClosePreview } from "@academorix/oversight-api";
import { useVisitClosePreview } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useMemo } from "react";

import { useChecklistWords } from "@/components/checklist/use-words";
import { jumpToItem } from "@/components/checklist/jump";
import type { TypedView } from "@/components/checklist/use-typed";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { localClosePreview, missingByKind, previewOf } from "@/functions/checklist-items.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useOutbox } from "@/components/inspector-outbox/inspector-outbox";

const OUTCOMES = ["met", "not_met", "not_seen", "not_applicable"] as const;

export interface ClosePreviewView {
  preview: VisitClosePreview;
  /** Who worked it out: the server (nothing waits on the phone) or the phone itself. */
  source: "server" | "device";
  /** Items of this visit still waiting on the phone. */
  unsent: number;
  groups: { kind: CloseMissing["kind"]; keys: string[] }[];
}

/**
 * The close preview of a visit: the server's when it has seen everything, the phone's own while answers wait to be
 * sent and with no connection (`lib/checklist-items.ts` `previewOf`). The sign-off sheet reads `preview.canClose`.
 */
export function useClosePreview(checklist: VisitChecklist, typed: TypedView): ClosePreviewView {
  const outbox = useOutbox();
  const server = useVisitClosePreview(checklist.inspection.id);
  const unsent = outbox.items.filter(
    (i) => i.inspectionId === checklist.inspection.id && i.state !== "sent",
  ).length;
  const local = useMemo(
    () => localClosePreview(typed.states, checklist),
    [typed.states, checklist],
  );
  const { preview, source } = previewOf(local, server.data, unsent);
  const groups = useMemo(
    () =>
      missingByKind(
        preview.missing,
        typed.states.map((s) => s.item.key),
      ),
    [preview.missing, typed.states],
  );
  return { preview, source, unsent, groups };
}

/**
 * What the visit still needs before it can be signed off, shown IN the sign-off sheet: the counts, what is not
 * answered, which evidence is missing and which reason is missing (each a link to its item), the findings, and
 * whether the handshake is in. The server's preview stands when nothing waits on this phone; while answers are
 * waiting, and with no connection, the preview is worked out on the phone and says so.
 */
export function ClosePreview({
  view,
  typed,
  onJump,
}: {
  view: ClosePreviewView;
  typed: TypedView;
  /** Closes the sheet the preview is in, so the item can be reached. */
  onJump?: () => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useChecklistWords();
  const { preview, source, unsent, groups } = view;
  const nameOf = (key: string) => {
    const state = typed.byKey.get(key);
    return state ? words.itemName(state.item) : key;
  };

  return (
    <section aria-label={t("oversight.checklist.preview.title")} className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-semibold">{t("oversight.checklist.preview.title")}</h3>
        <p className="text-xs text-muted">
          {source === "server"
            ? t("oversight.checklist.preview.fromServer")
            : unsent > 0
              ? t("oversight.checklist.preview.fromPhoneWaiting", { count: unsent })
              : t("oversight.checklist.preview.fromPhone")}
        </p>
      </div>

      <KpiTiles
        className="grid-cols-2 @min-[560px]:grid-cols-4"
        label={t("oversight.checklist.preview.title")}
        layout="grid"
      >
        {OUTCOMES.map((a) => (
          <KpiTile key={a} nested label={words.answer(a)} value={n(preview.outcomes[a])} />
        ))}
      </KpiTiles>

      <p className="text-sm text-muted">
        {t("oversight.checklist.preview.totals", {
          answered: n(preview.totals.answered),
          items: n(preview.totals.items),
          findings: n(preview.findings),
        })}
      </p>

      {preview.canClose ? (
        <Notice kind="success" role="status" title={t("oversight.checklist.preview.ready")} />
      ) : (
        <Notice
          kind="warning"
          role="status"
          title={t("oversight.checklist.preview.blocked", { count: preview.missing.length })}
        />
      )}

      {groups.map((g) => (
        <div key={g.kind} className="space-y-1.5">
          <h4 className="text-sm font-medium">
            {t(`oversight.checklist.preview.missing.${g.kind}`, { count: g.keys.length })}
          </h4>
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {g.keys.map((key) => (
              <li
                key={key}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
              >
                <span className="min-w-0 text-sm wrap-break-word">{nameOf(key)}</span>
                <Button
                  aria-label={t("oversight.checklist.preview.goTo", { item: nameOf(key) })}
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    onJump?.();
                    jumpToItem(key);
                  }}
                >
                  {t("oversight.checklist.preview.go")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <p className="text-xs text-muted">
        {t(`oversight.checklist.preview.handshake.${preview.handshake}`)}
      </p>
    </section>
  );
}
