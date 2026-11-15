/**
 * A provider by name in a neutral tile ("Works with", PAGE-TYPES section 5): its one-colour mark
 * and its name, or its official wordmark alone (Encore, Unifonic, Footbar; the name is then read
 * out), from the kit's provider marks. A provider without a mark keeps its name only.
 */
import { cn } from "@heroui/styles";

import { ProviderTile } from "../../kit/provider";
import { PROVIDER_MARKS } from "../../kit/provider-marks";

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function ProviderName({ name, small }: { name: string; small?: boolean }) {
  const mark = Object.hasOwn(PROVIDER_MARKS, slug(name)) ? PROVIDER_MARKS[slug(name)] : null;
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
