import type { PictogramName } from "@academorix/brand/pictograms";
import { Database } from "@gravity-ui/icons";
import { clsx } from "clsx";

import { Pictogram } from "@/components/dashboard/pictogram";
import { StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * A card of the section library (canvas EditorLibrary, EditorEmbedBlocks): the kind's pictogram,
 * its name, "Live data" where the records fill it, and one line of what it shows.
 */

/** One card: a pressable button with every state (hover, pressed, focus, disabled). */
export function LibraryCard({
  name,
  help,
  pictogram,
  live,
  isDisabled,
  onPress,
}: {
  name: string;
  help: string;
  pictogram: PictogramName;
  live: boolean;
  isDisabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  return (
    <button
      aria-disabled={isDisabled || undefined}
      className={clsx(
        "flex w-full min-w-0 items-start gap-2.5 rounded-surface border border-field-border bg-field-background px-3 py-2.5 text-start text-foreground outline-none transition-[background-color,box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        isDisabled
          ? "cursor-not-allowed opacity-50"
          : "hover:bg-surface-secondary active:scale-[0.97] motion-reduce:active:scale-100",
      )}
      disabled={isDisabled}
      type="button"
      onClick={onPress}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-surface bg-surface-tertiary text-accent">
        <Pictogram name={pictogram} size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="type-small font-semibold!">{name}</span>
          {live ? (
            <StatusChip icon={Database} label={t("console.website.liveData")} tone="accent" />
          ) : null}
        </span>
        {help ? <span className="type-caption text-muted">{help}</span> : null}
      </span>
    </button>
  );
}
