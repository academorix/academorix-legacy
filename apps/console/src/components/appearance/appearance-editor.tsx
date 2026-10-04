import { TEXT_SIZES, type ModePreference, type TextSize } from "@academorix/theming";
import { Description, Label, Modal } from "@heroui/react";
import { Check, Display, Moon, Sun } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { Radio, RadioGroup } from "react-aria-components";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { THEME_DEFS } from "@/lib/theme-defs";

import { PRESET_SWATCHES } from "./swatches";

/*
 * The member's Appearance Preference editor (spec 043, requirement 8): mode, colour preset and
 * text size. Colours only — the academy's logo, typeface, corners and the status colours stay.
 * Every change applies at once (animated by the runtime) and is saved to the member's account
 * and this device. Opened from the account menu; INTEGRATION(045): the personal onboarding
 * journey renders <AppearanceEditor /> as its appearance step.
 */
export function AppearanceEditor() {
  const { t } = useI18n();
  const { appearance, setAppearance, modeLocked, output } = useTheme();
  const academyAccent = output.light["academy-accent"];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-sm font-semibold" id="appearance-mode">
          {t("theming.mode.label")}
        </p>
        <ViewSegment<ModePreference>
          fullWidth
          ariaLabel={t("theming.mode.label")}
          options={[
            { id: "light", label: t("theming.mode.light"), icon: Sun, isDisabled: modeLocked },
            { id: "dark", label: t("theming.mode.dark"), icon: Moon, isDisabled: modeLocked },
            {
              id: "system",
              label: t("theming.mode.system"),
              icon: Display,
              isDisabled: modeLocked,
            },
          ]}
          value={output.mode}
          onChange={(mode) => setAppearance({ mode })}
        />
        {modeLocked ? <p className="type-small text-muted">{t("theming.mode.locked")}</p> : null}
      </div>

      <RadioGroup
        className="space-y-2"
        value={appearance.preset}
        onChange={(preset) => setAppearance({ preset })}
      >
        <Label className="text-sm font-semibold">{t("theming.preset.label")}</Label>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          <Swatch
            id="academy"
            label={t("theming.preset.academy")}
            hint={t("theming.preset.academyHint")}
            fill={academyAccent}
          />
          {THEME_DEFS.presets.ids.map((id) => (
            <Swatch
              key={id}
              id={id}
              image={PRESET_SWATCHES[id]}
              label={t.dynamic(`theming.preset.${id}`, id)}
            />
          ))}
        </div>
      </RadioGroup>

      <div className="space-y-2">
        <p className="text-sm font-semibold">{t("theming.textSize.label")}</p>
        <ViewSegment<TextSize>
          fullWidth
          ariaLabel={t("theming.textSize.label")}
          options={TEXT_SIZES.map((s) => ({ id: s, label: t(`theming.textSize.${s}`) }))}
          value={appearance.textSize}
          onChange={(textSize) => setAppearance({ textSize })}
        />
      </div>
    </div>
  );
}

function Swatch({
  id,
  label,
  hint,
  image,
  fill,
}: {
  id: string;
  label: string;
  hint?: string;
  image?: string;
  fill?: string;
}) {
  return (
    <Radio
      aria-label={hint ? `${label}, ${hint}` : label}
      className={({ isSelected, isFocusVisible }) =>
        clsx(
          "group flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border p-2 text-center outline-none transition-colors",
          isSelected ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-secondary",
          isFocusVisible && "outline-2 outline-offset-2 outline-focus",
        )
      }
      value={id}
    >
      {({ isSelected }) => (
        <>
          <span className="relative block size-12 overflow-hidden rounded-full border border-separator">
            {image ? (
              <img alt="" className="size-full object-cover" height={48} src={image} width={48} />
            ) : (
              <span className="block size-full" style={{ background: fill }} />
            )}
            {isSelected ? (
              // Selection is shown by the check and the border, never colour alone.
              <span className="absolute inset-0 grid place-items-center bg-black/30">
                <Check aria-hidden className="size-5 text-white" />
              </span>
            ) : null}
          </span>
          <span className="text-xs font-medium">{label}</span>
        </>
      )}
    </Radio>
  );
}

/** The editor in a dialog (account menu → Appearance…). */
export function AppearanceDialog({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="md">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("theming.appearance.title")}</Modal.Heading>
            <Description>{t("theming.appearance.description")}</Description>
          </Modal.Header>
          <Modal.Body>
            <AppearanceEditor />
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
