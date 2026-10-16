import { formatMoney } from "@academorix/domain";
import { createContext, useContext, type ReactNode } from "react";

import { formatDate, formatDateTime } from "@/components/dashboard/format";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";
import type {
  AthleteBadgeDoc,
  BadgeDoc,
  BoardDoc,
  InvoiceDoc,
  PickupSlipDoc,
  PrintDoc,
  PrintMoney,
  ReceiptDoc,
} from "@/lib/print-job";

/*
 * The paper documents (backlog 3D.8). Each is a pure view of one `PrintDoc`; the host mounts it
 * in the print root. Colours are fixed black on white (paper, not UI chrome — the theme's tokens
 * would print white-on-white in dark mode), spacing and alignment are logical so Arabic prints
 * right-to-left. Nothing here shows a pickup code, a photo or a medical detail.
 */

const money = (m: PrintMoney) => formatMoney(m);

/** When the job was requested (set once by `printDocument`, so a re-render never changes it). */
const PrintedAt = createContext<string>("");

/** The academy's own name (never a demo tenant's) on every printout. */
function useAcademyName(): string | null {
  const me = useConsoleSession().me;
  return me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name ?? null;
}

function Letterhead({
  title,
  children,
  stacked,
}: {
  title: string;
  children?: ReactNode;
  /** Narrow paper (the 80 mm receipt): title above details. */
  stacked?: boolean;
}) {
  const academy = useAcademyName();
  return (
    <header
      className={`mb-4 flex gap-2 border-b border-black pb-3 ${stacked ? "flex-col" : "items-start justify-between gap-4"}`}
    >
      <div>
        <p className="text-[9pt] font-semibold tracking-wide text-neutral-600 uppercase">
          {academy ? `${academy} · Academorix` : "Academorix"}
        </p>
        <h1 className="text-[18pt] leading-tight font-bold">{title}</h1>
      </div>
      {children ? (
        <div className={stacked ? "text-[10pt]" : "text-end text-[10pt]"}>{children}</div>
      ) : null}
    </header>
  );
}

function Footer() {
  const t = useT();
  const at = useContext(PrintedAt);
  return (
    <footer className="mt-6 border-t border-neutral-300 pt-2 text-[8pt] text-neutral-600">
      {at ? t("console.print.printedAt", { time: formatDateTime(at) }) : null}
    </footer>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="break-inside-avoid">
      <dt className="text-[8pt] font-semibold tracking-wide text-neutral-600 uppercase">{label}</dt>
      <dd className="mt-0.5 text-[11pt] font-medium">{value}</dd>
    </div>
  );
}

const Facts = ({ children, single }: { children: ReactNode; single?: boolean }) => (
  <dl className={`grid gap-x-6 gap-y-3 ${single ? "grid-cols-1" : "grid-cols-2"}`}>{children}</dl>
);

// --- receipt --------------------------------------------------------------------------------------

function Receipt({ doc }: { doc: ReceiptDoc }) {
  const t = useT();
  const settled = doc.balance.amountMinor === 0;
  return (
    <article className="mx-auto max-w-[72mm] text-[10pt]">
      <Letterhead title={t("console.print.receipt.title")} stacked>
        <p className="font-semibold">
          {t("console.print.receipt.invoice", { number: doc.invoiceNumber })}
        </p>
        {doc.paidOn ? <p>{formatDate(doc.paidOn)}</p> : null}
      </Letterhead>
      <Facts single>
        <Fact label={t("console.print.receipt.from")} value={doc.payer} />
        <Fact label={t("console.print.receipt.athlete")} value={doc.athlete} />
        {doc.method ? (
          <Fact
            label={t("console.print.receipt.method")}
            value={
              doc.method === "cash"
                ? t("console.print.receipt.cash")
                : t("console.print.receipt.transfer")
            }
          />
        ) : null}
        {doc.reference ? (
          <Fact
            label={t("console.print.receipt.reference")}
            value={<span className="bidi-ltr">{doc.reference}</span>}
          />
        ) : null}
      </Facts>
      <table className="mt-5 w-full border-collapse text-[10pt]">
        <tbody>
          <tr className="border-b border-neutral-300">
            <th className="py-1.5 text-start font-normal">{t("console.print.receipt.total")}</th>
            <td className="py-1.5 text-end tabular-nums">{money(doc.total)}</td>
          </tr>
          <tr className="border-b border-black">
            <th className="py-2 text-start text-[12pt] font-bold">
              {t("console.print.receipt.received")}
            </th>
            <td className="py-2 text-end text-[13pt] font-bold tabular-nums">
              {money(doc.received)}
            </td>
          </tr>
          <tr>
            <th className="py-1.5 text-start font-normal">{t("console.print.receipt.balance")}</th>
            <td className="py-1.5 text-end tabular-nums">
              {settled ? t("console.print.receipt.settled") : money(doc.balance)}
            </td>
          </tr>
        </tbody>
      </table>
      <Footer />
    </article>
  );
}

// --- invoice --------------------------------------------------------------------------------------

function Invoice({ doc }: { doc: InvoiceDoc }) {
  const t = useT();
  return (
    <article>
      <Letterhead title={t("console.print.invoice.title")}>
        <p className="font-semibold">{doc.number}</p>
        <p>{doc.status}</p>
      </Letterhead>
      <Facts>
        <Fact label={t("console.print.invoice.billTo")} value={doc.payer} />
        <Fact label={t("console.print.invoice.athlete")} value={doc.athlete} />
        <Fact label={t("console.print.invoice.issued")} value={formatDate(doc.issuedOn)} />
        <Fact label={t("console.print.invoice.due")} value={formatDate(doc.dueOn)} />
        {doc.paidOn ? (
          <Fact label={t("console.print.invoice.paidOn")} value={formatDate(doc.paidOn)} />
        ) : null}
      </Facts>
      <table className="mt-6 w-full border-collapse text-[10.5pt]">
        <thead>
          <tr className="border-b border-black text-[8.5pt] tracking-wide text-neutral-600 uppercase">
            <th className="py-1.5 text-start font-semibold">{t("console.print.invoice.item")}</th>
            <th className="py-1.5 text-end font-semibold">{t("console.print.invoice.qty")}</th>
            <th className="py-1.5 text-end font-semibold">{t("console.print.invoice.amount")}</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i} className="break-inside-avoid border-b border-neutral-300">
              <td className="py-1.5 pe-3">{l.description}</td>
              <td className="py-1.5 text-end tabular-nums">{l.quantity}</td>
              <td className="py-1.5 text-end tabular-nums">{money(l.total)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="break-inside-avoid">
          {doc.discount.amountMinor ? (
            <tr>
              <th className="pt-2 text-end font-normal" colSpan={2}>
                {t("console.print.invoice.discount")}
              </th>
              <td className="pt-2 text-end tabular-nums">−{money(doc.discount)}</td>
            </tr>
          ) : null}
          <tr>
            <th className="pt-1 text-end font-normal" colSpan={2}>
              {t("console.print.invoice.tax")}
            </th>
            <td className="pt-1 text-end tabular-nums">{money(doc.tax)}</td>
          </tr>
          <tr>
            <th className="pt-1 text-end font-bold" colSpan={2}>
              {t("console.print.invoice.total")}
            </th>
            <td className="pt-1 text-end font-bold tabular-nums">{money(doc.total)}</td>
          </tr>
          <tr>
            <th className="pt-1 text-end text-[12pt] font-bold" colSpan={2}>
              {t("console.print.invoice.amountDue")}
            </th>
            <td className="pt-1 text-end text-[12pt] font-bold tabular-nums">
              {money(doc.amountDue)}
            </td>
          </tr>
        </tfoot>
      </table>
      <Footer />
    </article>
  );
}

// --- visitor badge --------------------------------------------------------------------------------

function Badge({ doc }: { doc: BadgeDoc }) {
  const t = useT();
  const academy = useAcademyName();
  return (
    <article className="flex h-[49mm] flex-col justify-between overflow-hidden border border-black p-[2mm]">
      <header className="flex items-baseline justify-between gap-2">
        <p className="text-[8pt] font-semibold tracking-wide text-neutral-600 uppercase">
          {academy ?? "Academorix"}
        </p>
        <p className="text-[9pt] font-bold tracking-widest uppercase">
          {t("console.print.badge.title")}
        </p>
      </header>
      <div>
        <p className="text-[15pt] leading-tight font-bold break-words">{doc.name}</p>
        {doc.company ? <p className="text-[8pt] text-neutral-700">{doc.company}</p> : null}
      </div>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[7pt]">
        <Line label={t("console.print.badge.host")} value={doc.host} />
        <Line label={t("console.print.badge.purpose")} value={doc.purpose} />
        <Line label={t("console.print.badge.area")} value={doc.area} />
        <Line label={t("console.print.badge.in")} value={formatDateTime(doc.inAt)} />
      </dl>
      <footer className="flex items-end justify-between gap-2">
        <p className="text-[6.5pt] leading-tight font-semibold">
          {doc.escortRequired
            ? doc.escortName
              ? t("console.print.badge.escort", { name: doc.escortName })
              : t("console.print.badge.escortRequired")
            : t("console.print.badge.return")}
        </p>
        <p className="bidi-ltr text-[13pt] leading-none font-bold tabular-nums">{doc.badge}</p>
      </footer>
    </article>
  );
}

// --- athlete badge --------------------------------------------------------------------------------

function AthleteBadge({ doc }: { doc: AthleteBadgeDoc }) {
  const t = useT();
  const academy = useAcademyName();
  return (
    <article className="flex h-[49mm] items-stretch justify-between gap-[3mm] overflow-hidden border border-black p-[2mm]">
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <p className="text-[8pt] font-semibold tracking-wide text-neutral-600 uppercase">
          {academy ?? "Academorix"}
        </p>
        <div>
          <p className="text-[15pt] leading-tight font-bold break-words">{doc.name}</p>
          {doc.detail ? <p className="text-[8pt] text-neutral-700">{doc.detail}</p> : null}
        </div>
        <p className="bidi-ltr text-[11pt] leading-none font-bold tabular-nums">{doc.displayId}</p>
      </div>
      <img
        alt={t("console.print.badgeQr", { id: doc.displayId })}
        className="block aspect-square h-full shrink-0 object-contain"
        src={doc.qrDataUrl}
      />
    </article>
  );
}

function Line({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[5.5pt] tracking-wide text-neutral-600 uppercase">{label}</dt>
      <dd className="truncate font-medium">{value}</dd>
    </div>
  );
}

// --- pickup slip ----------------------------------------------------------------------------------

function PickupSlip({ doc }: { doc: PickupSlipDoc }) {
  const t = useT();
  return (
    <article>
      <Letterhead title={t("console.print.pickup.title")}>
        <p>{formatDate(doc.at)}</p>
      </Letterhead>
      <Facts>
        <Fact label={t("console.print.pickup.athlete")} value={doc.athlete} />
        <Fact label={t("console.print.pickup.collector")} value={doc.collector} />
        {doc.relationship ? (
          <Fact label={t("console.print.pickup.relationship")} value={doc.relationship} />
        ) : null}
        {doc.session ? (
          <Fact label={t("console.print.pickup.session")} value={doc.session} />
        ) : null}
        <Fact label={t("console.print.pickup.at")} value={formatDateTime(doc.at)} />
        <Fact label={t("console.print.pickup.verifiedBy")} value={doc.verifiedBy} />
      </Facts>
      <div className="mt-10 border-t border-black pt-1 text-[9pt] text-neutral-700">
        {t("console.print.pickup.signature")}
      </div>
      <Footer />
    </article>
  );
}

// --- Coach Studio board ---------------------------------------------------------------------------

function Board({ doc }: { doc: BoardDoc }) {
  const t = useT();
  return (
    <article>
      <h1 className="mb-2 text-[18pt] font-bold">{doc.title}</h1>
      <img
        alt={doc.title}
        className="block max-h-[150mm] w-full object-contain"
        src={doc.dataUrl}
      />
      {doc.lines.length ? (
        <ul className="mt-3 list-disc ps-5 text-[10pt]">
          {doc.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : null}
      <footer className="mt-2 text-[8pt] text-neutral-600">
        {t("console.print.board.footer")}
      </footer>
    </article>
  );
}

/** The document for a print job. */
export function PrintDocument({ doc, printedAt }: { doc: PrintDoc; printedAt: string }) {
  return (
    <PrintedAt.Provider value={printedAt}>
      <Document doc={doc} />
    </PrintedAt.Provider>
  );
}

function Document({ doc }: { doc: PrintDoc }) {
  switch (doc.kind) {
    case "receipt":
      return <Receipt doc={doc} />;
    case "invoice":
      return <Invoice doc={doc} />;
    case "badge":
      return <Badge doc={doc} />;
    case "athleteBadge":
      return <AthleteBadge doc={doc} />;
    case "pickup":
      return <PickupSlip doc={doc} />;
    case "board":
      return <Board doc={doc} />;
  }
}
