import type { CertificateAccent, CertificateView } from "@academorix/domain";
import { Medal, Printer } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

import { PrintStyles } from "../reports/kit";

/*
 * A certificate laid out for paper: one A4 landscape-friendly sheet in the academy's own accent.
 * Words come from the server's `CertificateView` (the recipient's name is already cut to what the
 * viewer may see). Athletes are drawn characters, so there is never a photo on the sheet.
 */

const BORDER: Record<CertificateAccent, string> = {
  gold: "border-certificate-gold",
  silver: "border-certificate-silver",
  bronze: "border-certificate-bronze",
  navy: "border-certificate-navy",
};

export function CertificateSheet({ c }: { c: CertificateView }) {
  const t = useT();
  return (
    <>
      <PrintStyles />
      <section
        aria-label={t("console.development.awards.certificateAria", { title: c.title })}
        className={clsx(
          "report-print mx-auto aspect-[1.414/1] w-full max-w-3xl rounded-surface border-4 bg-surface p-8 text-center",
          "flex flex-col items-center justify-center gap-3",
          BORDER[c.accent],
        )}
      >
        <Medal aria-hidden className="size-10 text-muted" />
        <p className="type-label tracking-widest text-muted uppercase">{c.academyName}</p>
        <h2 className="type-h1 font-semibold">{c.title}</h2>
        <p className="type-small text-muted">{t("console.development.awards.sheet.presentedTo")}</p>
        <p className="type-h2">{c.recipientName}</p>
        <p className="max-w-lg type-body">{c.body}</p>
        <p className="mt-2 type-small text-muted">
          {c.issuedOn} · <span className="font-mono">#{c.code}</span>
        </p>
      </section>
    </>
  );
}

export function PrintCertificateButton() {
  const t = useT();
  return (
    <Button className="print:hidden" size="sm" variant="secondary" onPress={() => window.print()}>
      <Printer aria-hidden className="size-4" />
      {t("console.development.awards.sheet.print")}
    </Button>
  );
}
