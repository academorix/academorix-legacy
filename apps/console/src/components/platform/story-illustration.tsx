import { Card, Chip } from "@heroui/react";

import { NAV } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useI18n, useLabel } from "@/components/i18n/i18n";

/** Sample counts for the snippet's rows — illustrative, never real data. */
const SAMPLE = [12, 4, 27, 8] as const;

/*
 * A story's illustration (spec 053, decision O7a): a UI Snippet of the story's own console
 * section — the section's real nav entries rendered with the console's own Card, Chip and
 * Pictogram and sample counts. Loaded lazily by the Story Dialog, so it is its own chunk.
 * Decorative: `aria-hidden` + `inert`; the slide's title and body carry the meaning.
 */
export default function StoryIllustration({ surface }: { surface: string }) {
  const { t, format } = useI18n();
  const label = useLabel();
  const entry = NAV.find((e) => e.id === surface);
  if (!entry) return null;
  const title = label(entry.kind === "group" ? "nav.group" : "nav.item", entry.id, entry.label);
  const rows = entry.kind === "group" ? entry.items.slice(0, SAMPLE.length) : [entry];

  return (
    <div aria-hidden className="w-full max-w-md px-6" inert>
      <Card className="gap-0 rounded-surface border border-separator/60 p-0 shadow-lg">
        <div className="flex items-center justify-between gap-3 border-b border-separator px-4 py-3">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-surface bg-accent text-accent-foreground">
              <Pictogram name={entry.pictogram} size={18} />
            </span>
            <span className="truncate font-semibold">{title}</span>
          </span>
          {/* Sample content is never presented as real (S.31). */}
          <Chip size="sm" variant="tertiary">
            <Chip.Label>{t("auth.snippet.example")}</Chip.Label>
          </Chip>
        </div>
        <ul className="divide-y divide-separator">
          {rows.map((item, i) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span className="flex min-w-0 items-center gap-2.5 text-muted">
                <Pictogram name={item.pictogram} size={16} />
                <span className="truncate type-small text-foreground">
                  {label("nav.item", item.id, item.label)}
                </span>
              </span>
              <Chip {...(i === 0 ? { color: "accent" as const } : {})} size="sm" variant="soft">
                <Chip.Label className="tabular-nums">{format.number(SAMPLE[i]!)}</Chip.Label>
              </Chip>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
