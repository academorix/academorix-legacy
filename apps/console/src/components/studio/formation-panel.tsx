import type { StudioFormationTemplate } from "@academorix/api";
import {
  useArchiveStudioFormationTemplate,
  useSaveStudioFormationTemplate,
  useStudioFormationTemplates,
} from "@academorix/api/react";
import {
  asFormation,
  formation as builtIn,
  formationTokenIds,
  surface as surfaceOf,
  type BoardContent,
  type BoardFormation,
  type Formation,
  type SurfaceId,
} from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Archive } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { FormationPicker, FormationThumb } from "./formation-picker";
import { SelectInput, TextInput } from "./studio-kit";

/*
 * The board's formation as an object (X.79): what the board holds now (where it came from, how
 * many slots are filled), the actions on it — select the shape, snap players back, mirror it for
 * the opponents, detach — and the library: built-in shapes for the surface's format plus the
 * academy's and the coach's saved templates. "Save this shape" captures the players as a new
 * template; every board keeps a snapshot, so editing or archiving a template moves nothing.
 */

/** A saved template as the formation snapshot a board keeps. */
export function templateFormation(t: StudioFormationTemplate): BoardFormation {
  return {
    templateId: t.id,
    name: t.name,
    format: t.format,
    area: t.area,
    slots: t.slots.map((s) => ({ ...s })),
  };
}

export function FormationPanel({
  content,
  surfaceId,
  readOnly,
  onApply,
  onLinkTemplate,
  onMirror,
  onSnap,
  onDetach,
  onSelectShape,
  onCapture,
}: {
  content: BoardContent;
  surfaceId: SurfaceId;
  readOnly: boolean;
  /** Lay a formation for the home side (re-flows players by slot, then role). */
  onApply(f: BoardFormation): void;
  /** The captured shape was saved as a template: point the board's formation at it. */
  onLinkTemplate(t: StudioFormationTemplate): void;
  /** Lay a formation's mirror image for the opponents. */
  onMirror(f: BoardFormation): void;
  onSnap(): void;
  onDetach(): void;
  onSelectShape(): void;
  /** Capture the players as a formation named `name`; null when there is no player. */
  onCapture(name: string): BoardFormation | null;
}) {
  const t = useT();
  const format = surfaceOf(surfaceId).format;
  const fm = content.formation;
  const templates = useStudioFormationTemplates(format);
  const save = useSaveStudioFormationTemplate();
  const archive = useArchiveStudioFormationTemplate();
  // Presentation only: the server decides (`studio.academy.edit`) and refuses anyone else.
  const canAcademy = useCan("studio.academy.edit", null);
  const [name, setName] = useState("");
  const [source, setSource] = useState<"own" | "academy">("own");
  const [archiving, setArchiving] = useState<StudioFormationTemplate | null>(null);

  const filled = formationTokenIds(content);
  const withPlayer = content.tokens.filter((x) => filled.includes(x.id) && x.athleteId).length;
  const origin = !fm
    ? null
    : fm.templateId === null
      ? t("console.studio.formation.origin.board")
      : builtIn(fm.templateId)
        ? t("console.studio.formation.origin.builtIn")
        : t("console.studio.formation.origin.saved");
  const saved = templates.data ?? [];

  const saveShape = () => {
    const captured = onCapture(name);
    if (!captured) {
      notify.warning(t("console.studio.formation.captureEmpty"));
      return;
    }
    save.mutate(
      {
        source,
        format: captured.format,
        name: captured.name,
        area: captured.area,
        slots: captured.slots,
      },
      {
        onSuccess: (tpl) => {
          // The board now points at the saved template (same slots, so nothing moves).
          onLinkTemplate(tpl);
          setName("");
          notify.success(t("console.studio.formation.saved", { name: tpl.name }));
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <div className="space-y-4">
      <Card className="gap-2 p-3" variant="secondary">
        {fm ? (
          <>
            <div className="flex items-start gap-2">
              <div className="w-20 shrink-0 text-muted">
                <FormationThumb formation={asFormation(fm)} surfaceId={surfaceId} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  <bdi>{fm.name}</bdi>
                </p>
                <p className="type-small text-muted">
                  {t("console.studio.formation.filled", {
                    filled: filled.length,
                    slots: fm.slots.length,
                    players: withPlayer,
                  })}
                </p>
                {origin ? (
                  <Chip className="mt-1" size="sm" variant="soft">
                    <Chip.Label>{origin}</Chip.Label>
                  </Chip>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" onPress={onSelectShape}>
                {t("console.studio.formation.select")}
              </Button>
              {!readOnly ? (
                <>
                  <Button size="sm" variant="secondary" onPress={onSnap}>
                    {t("console.studio.formation.snap")}
                  </Button>
                  {fm.area === "full" ? (
                    <Button size="sm" variant="secondary" onPress={() => onMirror(fm)}>
                      {t("console.studio.board.mirror")}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onPress={onDetach}>
                    {t("console.studio.formation.detach")}
                  </Button>
                </>
              ) : null}
            </div>
          </>
        ) : (
          <p className="type-small text-muted">{t("console.studio.formation.noneOnBoard")}</p>
        )}
      </Card>

      <section className="space-y-2" aria-label={t("console.studio.formation.library")}>
        <h3 className="type-label text-muted">{t("console.studio.formation.library")}</h3>
        <FormationPicker
          disabled={readOnly}
          surfaceId={surfaceId}
          value={fm?.templateId ?? null}
          onPick={(f: Formation) => onApply({ ...asBoardFormation(f) })}
        />
      </section>

      <section className="space-y-2" aria-label={t("console.studio.formation.savedTitle")}>
        <h3 className="type-label text-muted">{t("console.studio.formation.savedTitle")}</h3>
        {templates.isLoading ? (
          <p className="type-small text-muted">{t("console.studio.formation.loading")}</p>
        ) : saved.length ? (
          <ul className="grid grid-cols-2 gap-1.5">
            {saved.map((tpl) => (
              <li key={tpl.id} className="relative">
                <button
                  aria-pressed={fm?.templateId === tpl.id}
                  className={clsx(
                    "flex w-full flex-col items-stretch gap-1 rounded-lg border p-1.5 text-start text-xs font-semibold transition-colors disabled:opacity-50",
                    fm?.templateId === tpl.id
                      ? "border-accent bg-accent/10 text-foreground"
                      : "border-border hover:bg-surface-secondary",
                  )}
                  disabled={readOnly}
                  type="button"
                  onClick={() => onApply(templateFormation(tpl))}
                >
                  <FormationThumb
                    formation={asFormation(templateFormation(tpl))}
                    surfaceId={surfaceId}
                  />
                  <bdi className="truncate">{tpl.name}</bdi>
                  <span className="type-small font-normal text-muted">
                    {tpl.source === "academy"
                      ? t("console.studio.formation.source.academy")
                      : t("console.studio.formation.source.own")}
                  </span>
                </button>
                {tpl.canEdit ? (
                  <Button
                    isIconOnly
                    aria-label={t("console.studio.formation.archive", { name: tpl.name })}
                    className="absolute end-1 top-1"
                    size="sm"
                    variant="ghost"
                    onPress={() => setArchiving(tpl)}
                  >
                    <Archive aria-hidden className="size-3.5" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small text-muted">{t("console.studio.formation.savedEmpty")}</p>
        )}
      </section>

      {!readOnly ? (
        <section className="space-y-2" aria-label={t("console.studio.formation.saveTitle")}>
          <h3 className="type-label text-muted">{t("console.studio.formation.saveTitle")}</h3>
          <TextInput
            label={t("console.studio.formation.name")}
            maxLength={40}
            value={name}
            onChange={setName}
          />
          {canAcademy ? (
            <SelectInput<"own" | "academy">
              label={t("console.studio.formation.saveTo")}
              options={[
                { id: "own", label: t("console.studio.formation.source.own") },
                { id: "academy", label: t("console.studio.formation.source.academy") },
              ]}
              value={source}
              onChange={setSource}
            />
          ) : null}
          <Button
            isDisabled={name.trim().length < 1}
            isPending={save.isPending}
            size="sm"
            onPress={saveShape}
          >
            {t("console.studio.formation.save")}
          </Button>
          <p className="type-small text-muted">{t("console.studio.formation.saveHint")}</p>
        </section>
      ) : null}

      <ConfirmDialog
        isOpen={!!archiving}
        spec={{
          title: t("console.studio.formation.archiveTitle", { name: archiving?.name ?? "" }),
          body: t("console.studio.formation.archiveBody"),
          confirmLabel: t("console.studio.formation.archiveConfirm"),
          tone: "danger",
        }}
        onConfirm={() => {
          if (!archiving) return;
          archive.mutate(
            { id: archiving.id },
            {
              onSuccess: () => {
                notify.success(t("console.studio.formation.archived", { name: archiving.name }));
                setArchiving(null);
              },
              onError: (e) => notify.apiError(e),
            },
          );
        }}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
      />
    </div>
  );
}

/** A built-in formation as a board's formation snapshot. */
function asBoardFormation(f: Formation): BoardFormation {
  return {
    templateId: f.id,
    name: f.name,
    format: f.format,
    area: f.area,
    slots: f.slots.map((s) => ({ ...s })),
  };
}
