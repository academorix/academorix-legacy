import type { OverviewView } from "@academorix/oversight-api";

import { DataTable } from "@/components/data-table";
import { BandChip } from "@/components/kit";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/*
 * The bands chart as a table (board CcAiOff, the Bands menu's "Show as table"): the same figures
 * the chart draws, as words and numbers for anyone who reads a table better than a bar, and for
 * a screen reader. Academies by band at the last run; never a child.
 */

export const BAND_ORDER = ["meets", "improving", "below", "provisional"] as const;

export function BandsTableSheet({
  bands,
  onClose,
}: {
  bands: OverviewView["bands"];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const rows = BAND_ORDER.map((band) => ({ band, academies: bands[band] }));
  const total = rows.reduce((sum, r) => sum + r.academies, 0);
  return (
    <OverlaySheet
      footer={<OverlayCancel>{t("oversight.drawer.close")}</OverlayCancel>}
      title={t("oversight.overview.bandsTable.title")}
      onClose={onClose}
    >
      <p className="text-sm text-muted">{t("oversight.overview.bandsTable.intro")}</p>
      <DataTable
        caption={t("oversight.overview.bandsTable.title")}
        columns={[
          {
            id: "band",
            header: t("oversight.overview.bandsTable.band"),
            render: (r) => <BandChip band={r.band} />,
          },
          {
            id: "academies",
            header: t("oversight.overview.bandsTable.academies"),
            align: "end",
            render: (r) => <span className="tabular-nums">{n(r.academies)}</span>,
          },
        ]}
        getRowId={(r) => r.band}
        minWidth={280}
        rows={rows}
      />
      <p className="flex items-baseline justify-between gap-3 text-sm font-semibold">
        <span>{t("oversight.overview.bandsTable.total")}</span>
        <span className="tabular-nums">{n(total)}</span>
      </p>
    </OverlaySheet>
  );
}
