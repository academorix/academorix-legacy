import {
  SITE_TYPE_PAIRINGS,
  defaultTypePairing,
  isSiteTypePairing,
  type SiteDesign,
  type SiteTypePairing,
} from "@academorix/domain";
import type { CSSProperties } from "react";

import { ChoiceCards } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * More type pairings (canvas EditorTypeInvoice, "Type pairings"): four vetted heading and text
 * pairings from the fonts already in the budget, for the website and its emails. Arabic always
 * uses Changa and Tajawal and Russian Roboto, whatever is chosen; the app keeps the Academorix
 * type. A card per pairing, each drawing "Free trial" in its heading face.
 *
 * The choice lives on the document's design (`design.type`, `SiteTypePairing`); until the domain's
 * `SiteDesign` carries the field (see the w3-assistant report), it is read leniently and a design
 * without one shows its preset's pairing.
 */

const FACE: Record<SiteTypePairing, CSSProperties> = {
  sport: {
    fontFamily: "var(--font-display)",
    fontStyle: "italic",
    fontWeight: 800,
    textTransform: "uppercase",
  },
  clean: { fontFamily: "var(--font-display)", fontWeight: 700 },
  plain: { fontFamily: "var(--font-sans)", fontWeight: 600 },
  modern: { fontFamily: "'Geist', var(--font-sans)", fontWeight: 600 },
};

/** The pairing a design shows: its own, else its preset's. */
export function typePairingOf(design: SiteDesign): SiteTypePairing {
  const own = (design as SiteDesign & { type?: unknown }).type;
  return isSiteTypePairing(own) ? own : defaultTypePairing(design.preset);
}

/** The Design tab's "Type" block: a card per pairing and the note on Arabic and Russian. */
export function TypePairingPicker({
  design,
  onChange,
}: {
  design: SiteDesign;
  onChange: (design: SiteDesign) => void;
}) {
  const t = useT();
  return (
    <section aria-labelledby="website-type-title" className="grid gap-3">
      <div className="grid gap-0.5">
        <h3 className="type-h4" id="website-type-title">
          {t("console.website.type.title")}
        </h3>
        <p className="type-caption text-muted">{t("console.website.type.where")}</p>
      </div>
      <ChoiceCards<SiteTypePairing>
        ariaLabel={t("console.website.type.label")}
        className="grid-cols-2"
        options={SITE_TYPE_PAIRINGS.map((id) => ({
          id,
          label: t.dynamic(`console.website.type.${id}`, id),
          description: t.dynamic(`console.website.type.${id}Line`, id),
          preview: (
            <span className="block truncate px-3 py-4 type-h3 leading-none" style={FACE[id]}>
              {t("console.website.type.sample")}
            </span>
          ),
        }))}
        value={typePairingOf(design)}
        onChange={(type) => onChange({ ...design, type } as SiteDesign)}
      />
      <p className="type-caption text-muted">{t("console.website.type.scripts")}</p>
    </section>
  );
}
