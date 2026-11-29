import type { ThemeOutput } from "@academorix/theming";
import { QrCode } from "@gravity-ui/icons";

import { useI18n } from "@/components/i18n/i18n";

import { Crest, Frame, type PreviewMode } from "../branding-editor/preview-frame";

/*
 * The look of a wallet membership pass drawn from the academy's brand (R1-48): the crest and the
 * academy name on the brand colour, the holder, and the place the QR code takes. The QR itself is
 * made by the server when a pass is issued and shown once, so the face holds a marked place for
 * it, never a drawn code. Apple and Google differ in the edge treatment only: Apple's card is
 * taller with the code under the holder, Google's puts the code to the side.
 */

export type PassPlatform = "apple" | "google";

export function PassFace({
  output,
  mode,
  platform,
  academyName,
  holder,
}: {
  output: ThemeOutput;
  mode: PreviewMode;
  platform: PassPlatform;
  academyName: string;
  /** The person the pass stands for, from the record being shown; never an invented name. */
  holder: string;
}) {
  const { t } = useI18n();
  const apple = platform === "apple";
  return (
    <Frame
      className="w-full max-w-72"
      label={t(`console.brand.r148.pass.${platform}`)}
      mode={mode}
      output={output}
    >
      <div
        className="space-y-4 bg-accent p-4 text-accent-foreground"
        data-testid={`pass-face-${platform}`}
      >
        <div className="flex items-center gap-2">
          <Crest academyName={academyName} mode={mode} output={output} size={28} />
          <span className="min-w-0 flex-1 truncate font-semibold">{academyName}</span>
        </div>
        <div className={apple ? "space-y-3" : "flex items-end justify-between gap-3"}>
          <div className="min-w-0">
            <p className="type-caption">{t("console.brand.r148.pass.kind")}</p>
            <p className="truncate font-semibold">{holder}</p>
          </div>
          <div className="grid size-16 shrink-0 place-items-center rounded-surface bg-surface text-muted">
            <QrCode aria-label={t("console.brand.r148.pass.qr")} role="img" className="size-8" />
          </div>
        </div>
      </div>
    </Frame>
  );
}
