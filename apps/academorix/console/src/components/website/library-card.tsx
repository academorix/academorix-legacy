import type { PictogramName } from "@academorix/brand/pictograms";
import {
  Calendar,
  CircleQuestion,
  Clock,
  Comment,
  Cup,
  FileText,
  Flag,
  Handset,
  Hashtag,
  LayoutCells,
  ListUl,
  MapPin,
  Medal,
  Megaphone,
  Person,
  Picture,
  QuoteClose,
  ShieldCheck,
  Smartphone,
  Star,
  Tag,
  Target,
  TextAlignLeft,
  Thunderbolt,
} from "@gravity-ui/icons";
import type { ComponentType } from "react";

import { Pictogram } from "@/components/dashboard/pictogram";
import { StatusChip } from "@/components/platform";
import { Pressable } from "@/components/platform/pressable";
import { useT } from "@/components/i18n/i18n";

/*
 * A card of the section library (canvas EditorLibrary, EditorEmbedBlocks): the kind's pictogram,
 * its name, "Live data" where the records fill it, and one line of what it shows.
 */

/** The line icon each card wears on the board (EditorLibrary), by section kind, form or the bar. */
const ICONS: Record<string, ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  hero: Star,
  cta: Target,
  announcement: Megaphone,
  openday: Calendar,
  text: TextAlignLeft,
  features: LayoutCells,
  numbers: Hashtag,
  coaches: Medal,
  quotes: QuoteClose,
  partners: ShieldCheck,
  programmes: ListUl,
  schedule: Clock,
  trials: Person,
  fees: Tag,
  branches: MapPin,
  events: Flag,
  results: Cup,
  "form-trial": FileText,
  "form-register": Person,
  "form-enquiry": Comment,
  contact: Handset,
  faq: CircleQuestion,
  app: Smartphone,
  gallery: Picture,
  news: FileText,
};

/** One card: a pressable button with every state (hover, pressed, focus, disabled). */
export function LibraryCard({
  name,
  help,
  pictogram,
  iconKey,
  live,
  isDisabled,
  onPress,
}: {
  /** The board's line icon (see ICONS); without one the pictogram is drawn. */
  iconKey?: string;
  name: string;
  help: string;
  pictogram: PictogramName;
  live: boolean;
  isDisabled: boolean;
  onPress: () => void;
}) {
  const t = useT();
  return (
    <Pressable
      className="flex w-full min-w-0 items-start gap-2.5 rounded-control border border-field-border bg-field-background px-3 py-2.5 text-start text-foreground data-[hovered=true]:bg-surface-secondary"
      isDisabled={isDisabled}
      onPress={onPress}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-tertiary text-accent">
        {iconKey && ICONS[iconKey] ? (
          (() => {
            const Icon = ICONS[iconKey]!;
            return <Icon aria-hidden className="size-5" />;
          })()
        ) : (
          <Pictogram name={pictogram} size={20} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="type-small leading-tight font-semibold!">{name}</span>
          {live ? (
            <StatusChip icon={Thunderbolt} label={t("console.website.liveData")} tone="accent" />
          ) : null}
        </span>
        {help ? <span className="type-caption text-muted">{help}</span> : null}
      </span>
    </Pressable>
  );
}
