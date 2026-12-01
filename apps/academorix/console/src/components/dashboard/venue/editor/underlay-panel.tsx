import { fitWidthScale, underlayFromDxf, type Vec2 } from "@academorix/venue-geometry";
import { CircleExclamationFill, CloudArrowUpIn, Eye, EyeSlash, TrashBin } from "@gravity-ui/icons";
import { Button, Label, Slider, Switch } from "@heroui/react";
import { DropZone } from "@heroui-pro/react/drop-zone";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { MetreField } from "./fields";
import type { CalibrationPoints, Underlay } from "./types";
import { MAX_DXF_BYTES, MAX_IMAGE_BYTES } from "./underlay-record";
import { useUnderlayKeep } from "./use-stored-underlay";

/*
 * The Underlay tab (E3): a site plan or floor plan picture (PNG, JPG, WebP) or a CAD drawing (DXF) to trace over. It
 * is read in this browser and never uploaded and never part of the venue's data (a copy stays in this browser's
 * own storage so a reload finds it again, `use-stored-underlay`; Remove clears it too). A picture needs its scale:
 * mark two points on it and type the real distance. A DXF that names its unit is drawn at that unit; one that
 * does not asks the same way. Then drag it into place. DWG is not read (export DXF or an image from the CAD
 * program); a PDF is saved as an image first.
 */

type Problem = "dwg" | "pdf" | "format" | "empty" | "read" | "imageTooBig" | "dxfTooBig";

// size caps (20 MB picture, 10 MB drawing) are checked before a file is read: see `underlay-record`
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export function UnderlayPanel(p: {
  underlay: Underlay | null;
  plotWidth: number;
  plotOrigin: Vec2;
  onChange(u: Underlay | null): void;
  aligning: boolean;
  onAligning(on: boolean): void;
  calibrating: boolean;
  onCalibrating(on: boolean): void;
  points: CalibrationPoints;
  onApplyScale(realMetres: number): void;
}) {
  const t = useT();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [distance, setDistance] = useState(10);
  const keep = useUnderlayKeep();
  const u = p.underlay;

  async function take(file: File) {
    setProblem(null);
    const name = file.name;
    const lower = name.toLowerCase();
    if (lower.endsWith(".dwg")) return setProblem("dwg");
    if (lower.endsWith(".pdf") || file.type === "application/pdf") return setProblem("pdf");
    try {
      if (lower.endsWith(".dxf")) {
        if (file.size > MAX_DXF_BYTES) return setProblem("dxfTooBig");
        const d = underlayFromDxf(await file.text());
        if (!d.segments.length || !d.sizeUnits) return setProblem("empty");
        p.onChange({
          kind: "dxf",
          name,
          src: null,
          pixels: null,
          segments: d.segments,
          units: d.sizeUnits,
          at: p.plotOrigin,
          scale: d.extentMetres ? 1 : fitWidthScale(p.plotWidth, d.sizeUnits[0]),
          opacity: 0.7,
          visible: true,
          calibrated: d.extentMetres !== null,
        });
        return;
      }
      if (IMAGE_TYPES.includes(file.type)) {
        if (file.size > MAX_IMAGE_BYTES) return setProblem("imageTooBig");
        // the object URL is released by `use-stored-underlay` once the picture is not the one shown
        const src = URL.createObjectURL(file);
        const size = await new Promise<[number, number]>((ok, fail) => {
          const img = new Image();
          img.addEventListener("load", () => ok([img.naturalWidth, img.naturalHeight]));
          img.addEventListener("error", () => fail(new Error("image")));
          img.src = src;
        }).catch((e: unknown) => {
          URL.revokeObjectURL(src); // a picture that cannot be read leaves no object URL behind
          throw e;
        });
        p.onChange({
          kind: "image",
          name,
          src,
          blob: file,
          pixels: size,
          segments: null,
          units: null,
          at: p.plotOrigin,
          scale: fitWidthScale(p.plotWidth, size[0]),
          opacity: 0.6,
          visible: true,
          calibrated: false,
        });
        return;
      }
      setProblem("format");
    } catch {
      setProblem("read");
    }
  }

  if (!u)
    return (
      <div className="flex flex-col gap-3 pt-3" data-testid="underlay-empty">
        <p className="type-small text-muted">{t("console.venueEditor.underlay.intro")}</p>
        <DropZone className="w-full">
          <DropZone.Area
            onDrop={(e) => {
              for (const item of e.items) if (item.kind === "file") void item.getFile().then(take);
            }}
          >
            <DropZone.Icon>
              <CloudArrowUpIn aria-hidden />
            </DropZone.Icon>
            <DropZone.Label>{t("console.venueEditor.underlay.drop")}</DropZone.Label>
            <DropZone.Description>
              {t("console.venueEditor.underlay.formatsAll")}
            </DropZone.Description>
            <DropZone.Trigger>{t("console.venueEditor.underlay.choose")}</DropZone.Trigger>
          </DropZone.Area>
          <DropZone.Input
            accept="image/png,image/jpeg,image/webp,.dxf,.dwg,.pdf,application/pdf"
            aria-label={t("console.venueEditor.underlay.drop")}
            onSelect={(list) => {
              const first = Array.from(list)[0];
              if (first) void take(first);
            }}
          />
        </DropZone>
        {problem ? (
          <p className="flex items-start gap-1.5 type-small text-danger" role="alert">
            <CircleExclamationFill aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t(`console.venueEditor.underlay.problem.${problem}`)}
          </p>
        ) : null}
        <p className="type-caption text-muted">{t("console.venueEditor.underlay.private")}</p>
      </div>
    );

  const ready = p.points.a && p.points.b;
  const widthM =
    u.kind === "image" && u.pixels ? u.pixels[0] * u.scale : u.units ? u.units[0] * u.scale : null;
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="underlay-panel">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate type-label">{u.name}</span>
          <span className="type-caption text-muted">
            {u.calibrated && widthM !== null
              ? t("console.venueEditor.underlay.width", { n: Math.round(widthM * 10) / 10 })
              : t("console.venueEditor.underlay.notScaled")}
          </span>
        </div>
        <Button
          size="sm"
          variant="danger-soft"
          onPress={() => {
            p.onCalibrating(false);
            p.onAligning(false);
            p.onChange(null);
          }}
        >
          <TrashBin aria-hidden className="size-4" />
          {t("console.venueEditor.underlay.remove")}
        </Button>
      </div>

      <section className="flex flex-col gap-2">
        <h4 className="type-label">{t("console.venueEditor.underlay.scaleTitle")}</h4>
        {!u.calibrated ? (
          <p className="type-small text-warning-text">
            {t(
              u.kind === "dxf"
                ? "console.venueEditor.underlay.dxfNoUnit"
                : "console.venueEditor.underlay.needScale",
            )}
          </p>
        ) : null}
        <p className="type-small text-muted">{t("console.venueEditor.underlay.scaleHow")}</p>
        <Button
          aria-pressed={p.calibrating}
          className="self-start"
          data-testid="calibrate"
          size="sm"
          variant={p.calibrating ? "secondary" : u.calibrated ? "ghost" : "primary"}
          onPress={() => p.onCalibrating(!p.calibrating)}
        >
          {p.calibrating
            ? t("console.venueEditor.underlay.cancelMark")
            : t("console.venueEditor.underlay.mark")}
        </Button>
        {p.calibrating ? (
          <div className="flex flex-col gap-2" role="status">
            <p className="type-small">
              {!p.points.a
                ? t("console.venueEditor.underlay.pickA")
                : !p.points.b
                  ? t("console.venueEditor.underlay.pickB")
                  : t("console.venueEditor.underlay.typeDistance")}
            </p>
            {ready ? (
              <div className="flex items-end gap-2">
                <MetreField
                  label={t("console.venueEditor.underlay.distance")}
                  max={2000}
                  min={0.1}
                  testId="calibrate-distance"
                  unit="meter"
                  value={distance}
                  onChange={setDistance}
                />
                <Button
                  data-testid="calibrate-apply"
                  variant="primary"
                  onPress={() => p.onApplyScale(distance)}
                >
                  {t("console.venueEditor.underlay.apply")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h4 className="type-label">{t("console.venueEditor.underlay.placeTitle")}</h4>
        <Switch isSelected={p.aligning} onChange={p.onAligning}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className="type-small">{t("console.venueEditor.underlay.move")}</Label>
          </Switch.Content>
        </Switch>
        <Slider
          aria-label={t("console.venueEditor.underlay.opacity")}
          maxValue={1}
          minValue={0.1}
          step={0.05}
          value={u.opacity}
          onChange={(v) => typeof v === "number" && p.onChange({ ...u, opacity: v })}
        >
          <Label>{t("console.venueEditor.underlay.opacity")}</Label>
          <Slider.Output />
          <Slider.Track>
            <Slider.Fill />
            <Slider.Thumb />
          </Slider.Track>
        </Slider>
        <Button
          className="self-start"
          size="sm"
          variant="ghost"
          onPress={() => p.onChange({ ...u, visible: !u.visible })}
        >
          {u.visible ? (
            <EyeSlash aria-hidden className="size-4" />
          ) : (
            <Eye aria-hidden className="size-4" />
          )}
          {u.visible
            ? t("console.venueEditor.underlay.hide")
            : t("console.venueEditor.underlay.show")}
        </Button>
      </section>
      {keep === "failed" ? (
        <p
          className="type-caption text-warning-text"
          data-testid="underlay-keep-failed"
          role="status"
        >
          {t("console.venueEditor.underlay.keepFailed")}
        </p>
      ) : (
        <p className="type-caption text-muted" data-testid="underlay-kept">
          {t("console.venueEditor.underlay.kept")}
        </p>
      )}
    </div>
  );
}
