import type { ReactNode } from "react";

/*
 * The paper side of printing (docs/adr/0023, backlog 3D.8): an invoice or receipt, a badge and a
 * pickup slip. Plain markup in the print stylesheet's black on white (`.print-doc`); the text
 * arrives already translated and formatted by the caller. A badge and a slip carry a child's
 * name: the caller prints them on request, and nothing here is stored or sent anywhere.
 */

const HAIRLINE = "1px solid black";

/** A titled page: the academy's name on top, the document below. */
function Sheet({
  academy,
  title,
  children,
}: {
  academy: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section style={{ padding: "12mm", maxWidth: "190mm" }}>
      <header style={{ borderBottom: HAIRLINE, paddingBottom: "4mm", marginBottom: "6mm" }}>
        <p style={{ margin: 0, fontSize: "11pt" }}>{academy}</p>
        <h1 style={{ margin: "1mm 0 0", fontSize: "20pt", fontWeight: 700 }}>{title}</h1>
      </header>
      {children}
    </section>
  );
}

export interface InvoicePrintProps {
  academy: string;
  /** "Invoice" or "Receipt" (a paid invoice reads as a receipt). */
  title: string;
  number: string;
  /** Label / value rows under the heading (dates, athlete, payer, status). */
  facts: readonly { label: string; value: string }[];
  columns: { item: string; qty: string; amount: string };
  lines: readonly { description: string; quantity: number; total: string }[];
  totals: readonly { label: string; value: string; strong?: boolean }[];
}

export function InvoicePrint(p: InvoicePrintProps) {
  return (
    <Sheet academy={p.academy} title={`${p.title} ${p.number}`}>
      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "max-content 1fr",
          gap: "1mm 6mm",
          margin: 0,
        }}
      >
        {p.facts.map((f) => (
          <div key={f.label} style={{ display: "contents" }}>
            <dt style={{ fontWeight: 600 }}>{f.label}</dt>
            <dd style={{ margin: 0 }}>{f.value}</dd>
          </div>
        ))}
      </dl>
      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "8mm" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "start", borderBottom: HAIRLINE, padding: "1mm 0" }}>
              {p.columns.item}
            </th>
            <th style={{ textAlign: "end", borderBottom: HAIRLINE, padding: "1mm 0" }}>
              {p.columns.qty}
            </th>
            <th style={{ textAlign: "end", borderBottom: HAIRLINE, padding: "1mm 0" }}>
              {p.columns.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {p.lines.map((l, i) => (
            <tr key={i}>
              <td style={{ padding: "1.5mm 0" }}>{l.description}</td>
              <td style={{ textAlign: "end", padding: "1.5mm 0" }}>{l.quantity}</td>
              <td style={{ textAlign: "end", padding: "1.5mm 0" }}>{l.total}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {p.totals.map((r) => (
            <tr key={r.label}>
              <td
                colSpan={2}
                style={{
                  textAlign: "end",
                  paddingBlockStart: "1mm",
                  paddingInlineEnd: "4mm",
                  fontWeight: r.strong ? 700 : 400,
                }}
              >
                {r.label}
              </td>
              <td
                style={{
                  textAlign: "end",
                  paddingBlockStart: "1mm",
                  fontWeight: r.strong ? 700 : 400,
                }}
              >
                {r.value}
              </td>
            </tr>
          ))}
        </tfoot>
      </table>
    </Sheet>
  );
}

export interface BadgePrintProps {
  academy: string;
  name: string;
  /** Team or group line; empty when there is none. */
  detail: string;
  /** The record's display id (ATH-000123), also the scanner's input. */
  displayId: string;
  /** A QR code of the display id as a data URL. */
  qr: string;
  qrAlt: string;
}

/** A card-sized badge: name large, id, QR the front-desk scanner reads. */
export function BadgePrint(p: BadgePrintProps) {
  return (
    <section
      style={{
        width: "90mm",
        height: "58mm",
        border: HAIRLINE,
        borderRadius: "3mm",
        padding: "5mm",
        display: "flex",
        gap: "4mm",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: "9pt" }}>{p.academy}</p>
        <p style={{ margin: "4mm 0 0", fontSize: "20pt", fontWeight: 700, lineHeight: 1.1 }}>
          {p.name}
        </p>
        {p.detail ? <p style={{ margin: "2mm 0 0", fontSize: "11pt" }}>{p.detail}</p> : null}
        <p dir="ltr" style={{ margin: "4mm 0 0", fontSize: "12pt", fontFamily: "monospace" }}>
          {p.displayId}
        </p>
      </div>
      <img
        alt={p.qrAlt}
        src={p.qr}
        style={{ width: "34mm", height: "34mm", alignSelf: "center" }}
      />
    </section>
  );
}

export interface PickupSlipPrintProps {
  academy: string;
  title: string;
  /** Label / value rows: athlete (first name), collector, session, time, released by. */
  facts: readonly { label: string; value: string }[];
  footer: string;
}

/** A pickup slip: who collected which child, when, released by whom. No contact details, no codes. */
export function PickupSlipPrint(p: PickupSlipPrintProps) {
  return (
    <Sheet academy={p.academy} title={p.title}>
      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "max-content 1fr",
          gap: "2mm 6mm",
          margin: 0,
          fontSize: "13pt",
        }}
      >
        {p.facts.map((f) => (
          <div key={f.label} style={{ display: "contents" }}>
            <dt style={{ fontWeight: 600 }}>{f.label}</dt>
            <dd style={{ margin: 0 }}>{f.value}</dd>
          </div>
        ))}
      </dl>
      <p style={{ marginTop: "10mm", fontSize: "10pt" }}>{p.footer}</p>
    </Sheet>
  );
}
