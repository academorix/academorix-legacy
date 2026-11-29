import { PageState } from "@/components/platform/page-states";
import type { ShortLink } from "@academorix/api";
import {
  useCreateShortLink,
  useRevokeShortLink,
  useShortLinkScans,
  useShortLinks,
} from "@academorix/api/react";
import type { ShortLinkStatus } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { CircleCheck, CircleXmark, Clock, Plus, Printer } from "@gravity-ui/icons";
import { Button, Description, Modal, Skeleton } from "@heroui/react";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { ResourceKpis, type KpiSpec } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { TrendChart } from "../analytics";
import {
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { PrintStyles } from "../reports/kit";
import { ToneChip, type ChipTone } from "../tone-chip";
import { ErrorNote, PageHeader } from "../ui";
import { WorkspaceLogo } from "../workspace/workspace-picker";
import { useErrorText, useFormatDateTime, useFormatNumber, useMayManageMarketing } from "./shared";
import {
  PLACEMENT_IDS,
  scanSeries,
  shortLinkFormErrors,
  toShortLinkInput,
  type ShortLinkFormValues,
} from "./short-links-model";
import { useNow } from "@/hooks/use-now";
import { academyToday } from "../datetime";

/*
 * /marketing/short-links (row 11.7, slice 3) — the academy's signed short links: make one
 * (house UTM convention, optional expiry), copy it, revoke it, and print it as a QR poster with
 * the academy's logo and name. Scan counts are the server's PII-free day counters. Make and
 * revoke need `marketing.manage` (the server decides; the buttons only hide).
 */

type Translate = ReturnType<typeof useT>;

const STATUS: Record<ShortLinkStatus, { tone: ChipTone; icon: typeof Clock }> = {
  active: { tone: "success", icon: CircleCheck },
  expired: { tone: "warning", icon: Clock },
  revoked: { tone: "default", icon: CircleXmark },
};

function StatusChip({ status }: { status: ShortLinkStatus }) {
  const t = useT();
  const s = STATUS[status];
  return (
    <ToneChip icon={s.icon} label={t(`marketing.shortLinks.status.${status}`)} tone={s.tone} />
  );
}

export function ShortLinksView() {
  const t = useT();
  const navigate = useNavigate();
  const when = useFormatDateTime();
  const n = useFormatNumber();
  const errorText = useErrorText();
  const mayManage = useMayManageMarketing();
  const q = useShortLinks();
  const revoke = useRevokeShortLink();
  const [poster, setPoster] = useState<ShortLink | null>(null);
  const [scansOf, setScansOf] = useState<ShortLink | null>(null);
  const links = useResource({
    noun: t("marketing.shortLinks.noun"),
    plural: t("marketing.shortLinks.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });

  const columns: readonly ResourceColumn<ShortLink>[] = [
    {
      id: "label",
      header: t("marketing.shortLinks.label"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.label,
      cell: (r) => <span className="font-semibold">{r.label}</span>,
    },
    {
      id: "url",
      header: t("marketing.shortLinks.url"),
      card: "subtitle",
      value: (r) => r.url,
      cell: (r) => (
        <span className="font-mono type-caption" dir="ltr" translate="no">
          {r.url}
        </span>
      ),
    },
    {
      id: "status",
      header: t("marketing.shortLinks.statusLabel"),
      sortable: true,
      card: "status",
      value: (r) => t(`marketing.shortLinks.status.${r.status}`),
      cell: (r) => <StatusChip status={r.status} />,
    },
    {
      id: "scans",
      header: t("marketing.shortLinks.scans"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.scans,
      cell: (r) => <span className="tabular-nums">{n(r.scans)}</span>,
    },
    {
      id: "expires",
      header: t("marketing.shortLinks.expires"),
      card: "field",
      value: (r) => r.expiresAt ?? "",
      cell: (r) =>
        r.expiresAt ? (
          <time dateTime={r.expiresAt}>{when(r.expiresAt)}</time>
        ) : (
          <span className="text-muted">{t("marketing.shortLinks.never")}</span>
        ),
    },
    {
      id: "created",
      header: t("marketing.shortLinks.created"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.createdAt,
      cell: (r) => <time dateTime={r.createdAt}>{when(r.createdAt)}</time>,
    },
  ];

  const rowActions: readonly RowAction<ShortLink>[] = [
    {
      id: "poster",
      label: t("marketing.shortLinks.poster.open"),
      isAvailable: (r) => r.status === "active",
      onAction: (r) => setPoster(r),
    },
    {
      id: "scans",
      label: t("marketing.shortLinks.scansChart.open"),
      onAction: (r) => setScansOf(r),
    },
    {
      id: "copy",
      label: t("marketing.shortLinks.copy"),
      isAvailable: (r) => r.status === "active",
      onAction: async (r) => {
        try {
          await navigator.clipboard.writeText(r.url);
          notify.success(t("marketing.shortLinks.copied"));
        } catch (e) {
          notify.apiError(e);
        }
      },
    },
    {
      id: "revoke",
      label: t("marketing.shortLinks.revoke.action"),
      tone: "danger",
      isAvailable: (r) => mayManage && r.status === "active",
      confirm: (r) => ({
        title: t("marketing.shortLinks.revoke.title"),
        body: t("marketing.shortLinks.revoke.body", { label: r.label }),
        confirmLabel: t("marketing.shortLinks.revoke.confirm"),
      }),
      onAction: async (r) => {
        try {
          await revoke.mutateAsync({ linkId: r.id });
          notify.success(t("marketing.shortLinks.revoke.done"));
        } catch (e) {
          notify.danger(t("marketing.shortLinks.revoke.failed"), { description: errorText(e) });
        }
      },
    },
  ];

  const bulkActions: readonly BulkAction<ShortLink>[] = mayManage
    ? [
        {
          id: "revoke",
          label: t("marketing.shortLinks.revoke.action"),
          tone: "danger",
          confirm: (rows) => ({
            title: t("marketing.shortLinks.revoke.bulkTitle", {
              count: rows.filter((r) => r.status === "active").length,
            }),
            body: t("marketing.shortLinks.revoke.bulkBody"),
            confirmLabel: t("marketing.shortLinks.revoke.confirm"),
            tone: "danger",
          }),
          onAction: (rows) =>
            runBulk(t, rows, (r) => revoke.mutateAsync({ linkId: r.id }), {
              applies: (r) => r.status === "active",
              done: (count) => t("marketing.shortLinks.revoke.bulkDone", { count }),
            }),
        },
      ]
    : [];

  const kpis: readonly KpiSpec<ShortLink>[] = useMemo(
    () => [
      {
        id: "active",
        label: t("marketing.shortLinks.kpi.active"),
        value: (rows) => rows.filter((r) => r.status === "active").length,
      },
      {
        id: "scans",
        label: t("marketing.shortLinks.kpi.scans"),
        value: (rows) => rows.reduce((sum, r) => sum + r.scans, 0),
      },
    ],
    [t],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/short-links/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.shortLinks.new")}
            </Button>
          ) : null
        }
        description={t("marketing.shortLinks.pageDescription")}
        title={t("marketing.shortLinks.pageTitle")}
      />
      <ResourceKpis
        items={kpis}
        label={t("marketing.shortLinks.kpi.label")}
        rows={q.data?.items ?? null}
      />
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <ResourceTable
          ariaLabel={t("marketing.shortLinks.pageTitle")}
          bulkActions={bulkActions}
          columns={columns}
          csvFilename="marketing-short-links"
          empty={{
            title: t("marketing.shortLinks.empty"),
            description: t("marketing.shortLinks.emptyHint"),
            pictogram: "report",
          }}
          getRowId={(r) => r.id}
          initialSort={{ column: "created", direction: "descending" }}
          resource={links}
          rowActions={rowActions}
        />
      )}
      <PosterDialog link={poster} onClose={() => setPoster(null)} />
      <ScansDialog link={scansOf} onClose={() => setScansOf(null)} />
    </div>
  );
}

// --- scans per day ------------------------------------------------------------------------------

/** The window the chart shows; the server keeps up to 366 days of day counters. */
const SCAN_DAYS = 30;

function ScansDialog({ link, onClose }: { link: ShortLink | null; onClose: () => void }) {
  const openedAt = useNow();
  const t = useT();
  const n = useFormatNumber();
  const q = useShortLinkScans(link?.id, SCAN_DAYS);
  // Server days are UTC, so "today" is the UTC date too.
  const series = useMemo(
    () => scanSeries(q.data?.items ?? [], SCAN_DAYS, academyToday(new Date(openedAt))),
    [openedAt, q.data],
  );
  const total = series.reduce((sum, d) => sum + d.scans, 0);

  return (
    <Modal.Backdrop isOpen={!!link} onOpenChange={(open) => !open && onClose()}>
      <Modal.Container size="lg">
        <Modal.Dialog>
          <Modal.CloseTrigger aria-label={t("marketing.shortLinks.scansChart.close")} />
          <Modal.Header>
            <Modal.Heading>
              {t("marketing.shortLinks.scansChart.title", { label: link?.label ?? "" })}
            </Modal.Heading>
            <Description>
              {t("marketing.shortLinks.scansChart.description", { days: SCAN_DAYS })}
            </Description>
          </Modal.Header>
          <Modal.Body>
            <PageState
              error={q.error}
              isPending={!q.data}
              label={t("marketing.shortLinks.scansChart.open")}
              onRetry={() => void q.refetch()}
            >
              {total === 0 ? (
                <p className="type-small text-muted">
                  {t("marketing.shortLinks.scansChart.empty", { days: SCAN_DAYS })}
                </p>
              ) : (
                <div className="space-y-3">
                  <p className="type-small font-medium tabular-nums">
                    {t("marketing.shortLinks.scansChart.total", {
                      days: SCAN_DAYS,
                      count: n(total),
                    })}
                  </p>
                  <TrendChart
                    data={series}
                    series={[{ key: "scans", label: t("marketing.shortLinks.scans") }]}
                    x="day"
                  />
                </div>
              )}
            </PageState>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

// --- the printable QR poster ------------------------------------------------------------------

function PosterDialog({ link, onClose }: { link: ShortLink | null; onClose: () => void }) {
  const t = useT();
  const { tenant } = useTenant();
  const [src, setSrc] = useState<string | null>(null);
  // A different link clears the old poster while rendering (keyed on the address, not the object;
  // the seen address starts with the empty poster). Drawing the new one stays an effect.
  const linkUrl = link?.url ?? null;
  const [seenUrl, setSeenUrl] = useState(linkUrl);
  if (seenUrl !== linkUrl) {
    setSeenUrl(linkUrl);
    setSrc(null);
  }
  useEffect(() => {
    if (!link) return;
    let live = true;
    // Black on white at print size: scanners need contrast, so the academy colour stays off it.
    void QRCode.toDataURL(link.url, { margin: 2, width: 640 }).then((u) => live && setSrc(u));
    return () => {
      live = false;
    };
  }, [link]);

  return (
    <Modal.Backdrop isOpen={!!link} onOpenChange={(open) => !open && onClose()}>
      <Modal.Container size="md">
        <Modal.Dialog>
          <Modal.CloseTrigger aria-label={t("marketing.shortLinks.poster.close")} />
          <Modal.Header className="print:hidden">
            <Modal.Heading>{t("marketing.shortLinks.poster.title")}</Modal.Heading>
            <Description>{t("marketing.shortLinks.poster.description")}</Description>
          </Modal.Header>
          <Modal.Body>
            <PrintStyles />
            {link ? (
              <figure className="report-print flex flex-col items-center gap-4 rounded-surface border border-separator bg-surface p-6 text-center">
                {tenant ? (
                  <div className="flex items-center gap-3">
                    <BrandLogo
                      fallback={<WorkspaceLogo size={48} workspace={tenant} />}
                      size={48}
                    />
                    <span className="bidi-name type-h3 font-semibold" dir="auto">
                      {tenant.name}
                    </span>
                  </div>
                ) : null}
                <p className="type-heading type-h2" dir="auto">
                  {link.label}
                </p>
                {src ? (
                  <img
                    alt={t("marketing.shortLinks.poster.qrAlt", { label: link.label })}
                    className="size-64 rounded-surface bg-white p-2"
                    src={src}
                  />
                ) : (
                  <Skeleton className="size-64" />
                )}
                <figcaption className="space-y-1">
                  <span className="type-small block">{t("marketing.shortLinks.poster.scan")}</span>
                  <span className="block font-mono type-small" dir="ltr" translate="no">
                    {link.url}
                  </span>
                </figcaption>
              </figure>
            ) : null}
          </Modal.Body>
          <Modal.Footer className="print:hidden">
            {src && link ? (
              <a
                className="type-small self-center font-medium text-accent underline-offset-2 hover:underline"
                download={`${link.code}-qr.png`}
                href={src}
              >
                {t("marketing.shortLinks.poster.download")}
              </a>
            ) : null}
            <Button isDisabled={!src} onPress={() => window.print()}>
              <Printer aria-hidden className="size-4" />
              {t("marketing.shortLinks.poster.print")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

// --- New short link (drawer flow) -------------------------------------------------------------

function shortLinkFlow(t: Translate) {
  return defineCreateFlow<ShortLinkFormValues, null>({
    id: "m10.short-link",
    resource: "short-links",
    tier: "drawer",
    module: "M10",
    title: t("marketing.shortLinks.new"),
    description: t("marketing.shortLinks.form.description"),
    submitLabel: t("marketing.shortLinks.form.submit"),
    review: false,
    draft: false,
    initialValues: () => ({
      label: "",
      targetUrl: "https://",
      placement: "qr",
      campaign: "",
      expiresOn: "",
      idempotencyKey: crypto.randomUUID(),
    }),
    steps: [
      {
        id: "link",
        title: t("marketing.shortLinks.form.step"),
        fields: () => [
          {
            name: "label",
            label: t("marketing.shortLinks.label"),
            kind: "text",
            required: true,
            description: t("marketing.shortLinks.form.labelHint"),
          },
          {
            name: "targetUrl",
            label: t("marketing.shortLinks.form.target"),
            kind: "text",
            required: true,
          },
          {
            name: "placement",
            label: t("marketing.shortLinks.form.placement"),
            kind: "select",
            required: true,
            options: PLACEMENT_IDS.map((id) => ({
              id,
              label: t(`marketing.shortLinks.placement.${id}`),
            })),
          },
          {
            name: "campaign",
            label: t("marketing.shortLinks.form.campaign"),
            kind: "text",
            description: t("marketing.shortLinks.form.campaignHint"),
          },
          {
            name: "expiresOn",
            label: t("marketing.shortLinks.form.expires"),
            kind: "date",
            description: t("marketing.shortLinks.form.expiresHint"),
          },
        ],
        validate: (v): Record<string, string> => {
          const found = shortLinkFormErrors(v, academyToday());
          const e: Record<string, string> = {};
          if (found.label) e.label = t("marketing.shortLinks.error.label");
          if (found.targetUrl) e.targetUrl = t("marketing.shortLinks.error.target");
          if (found.campaign) e.campaign = t("marketing.shortLinks.error.campaign");
          if (found.expiresOn) e.expiresOn = t("marketing.shortLinks.error.expires");
          return e;
        },
      },
    ],
  });
}

/** `/marketing/short-links/new` — a drawer over the list. */
export function NewShortLinkRoute() {
  const t = useT();
  const flow = useMemo(() => shortLinkFlow(t), [t]);
  const create = useCreateShortLink();
  return (
    <CreateFlow
      data={null}
      flow={flow}
      onSubmit={async (v) => {
        const made = await create.mutateAsync(toShortLinkInput(v));
        notify.success(t("marketing.shortLinks.made"), { description: made.url });
        return { to: "/marketing/short-links" };
      }}
    />
  );
}
