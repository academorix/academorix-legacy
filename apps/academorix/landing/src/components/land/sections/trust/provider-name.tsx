/**
 * A provider by name in a neutral tile ("Works with", PAGE-TYPES section 5): its one-colour mark
 * and its name, or its official wordmark alone (Encore, Unifonic, Footbar; the name is then read
 * out), from the kit's provider marks. A provider without a mark keeps its name only.
 */
import { cn } from "@heroui/styles";

import { ProviderTile, providerMarkFor } from "#components/land/kit/provider";

export function ProviderName({ name, small }: { name: string; small?: boolean }) {
  const mark = providerMarkFor(name);
  if (mark?.src)
    return (
      <span className={cn("tr-tile has-file", small && "sm")}>
        <ProviderTile className="tr-mk" entry={{ name, mark }} size="xs" />
        <span className="sr-only">{name}</span>
      </span>
    );
  return (
    <span className={cn("tr-tile", small && "sm")}>
      {mark ? <ProviderTile className="tr-mk" entry={{ name, mark }} size="xs" /> : null}
      {name}
    </span>
  );
}
