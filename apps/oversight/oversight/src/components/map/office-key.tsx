import { BandShape } from "@/components/kit/kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

import type { MapCluster } from "./oversight-map";

const BANDS = ["meets", "improving", "below", "provisional"] as const;

/**
 * Where nobody can point at a ring, each office's band mix is printed in words. It sits beside or
 * under the map, never over it (design lane, 16 Nov): the map keeps its whole picture and the key
 * keeps its names, so a ring's name chip may give way to another mark without losing anything.
 */
export function OfficeBandKey({ offices }: { offices: readonly MapCluster[] }) {
  const { band } = useI18n();
  const { n } = useFmt();
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-x-5 gap-y-3 rounded-surface bg-surface p-4 text-lg leading-snug shadow-surface">
      {offices.map((c) => (
        <li key={c.id} className="min-w-0">
          <p className="font-semibold">
            {c.name} · {n(c.count)}
          </p>
          {c.bands ? (
            <p className="flex flex-wrap gap-x-4 text-muted">
              {BANDS.filter((k) => c.bands![k] > 0).map((k) => (
                <span key={k} className="flex items-center gap-1.5 whitespace-nowrap">
                  <BandShape band={k} />
                  {n(c.bands![k])} {band(k)}
                </span>
              ))}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
