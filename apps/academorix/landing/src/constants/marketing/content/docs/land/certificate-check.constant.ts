/**
 * The public certificate check (board CertificateVerify, console canvas 3): `/check`,
 * `/check/<number>` and `/c/<token>`. Words are the board's, as drawn. One `certificateCheck`
 * section holds all of them; the routes (`src/components/land/routes/certificate-route.tsx`) pick the
 * state from what the service answers. Kept out of search: an answer is about one certificate.
 */
import type { AnyDoc, PageDoc } from "#constants/marketing/content/schema/index";

const CHECK: PageDoc = {
  _type: "page",
  _id: "page.check",
  slug: "check",
  path: "/check",
  title: "Certificate check",
  seo: {
    title: "Certificate check",
    description: "Check that a certificate was issued by an academy and has not been withdrawn.",
    noIndex: true,
  },
  sections: [
    {
      _type: "certificateCheck",
      _key: "check",
      anchor: "check",
      eyebrow: "Certificate check",
      title: "Check a certificate",
      lede: "See whether a certificate was issued by an academy and is still valid.",
      form: {
        label: "Certificate number",
        placeholder: "ELT-2026-0481",
        hint: "It is printed under the QR code, next to the word Number.",
        button: "Check",
        again: "Check again",
        another: "Check another certificate",
        formLabel: "Certificate number",
      },
      checked: "Checked {date}",
      rows: {
        awardedTo: "Awarded to",
        award: "Award",
        academy: "Academy",
        issued: "Issued",
        revoked: "Revoked",
        number: "Certificate number",
      },
      verified: {
        chip: "Verified",
        label: "Verified academy: how academies are verified",
        href: "/trust/how-academies-are-verified",
      },
      valid: {
        title: "Valid certificate",
        qrNote:
          "The name shows because this page was opened from the code on the certificate. A typed number never shows a name.",
        numberNote: "The name is on the certificate itself. Scan its QR code to see it here.",
      },
      revoked: {
        title: "This certificate was revoked",
        line: "{academy} withdrew it on {date}.",
      },
      notFound: {
        title: "Certificate not found",
        line: "We have no certificate with the number {number}.",
        lineAny: "We have no certificate for this number or code.",
      },
      limited: {
        title: "Try again in a few minutes",
        line: "Too many numbers were checked from this connection. Nothing is wrong with your certificate.",
        hint: "Scanning the QR code on the certificate still works.",
        countdown: "Check again in {time}",
      },
      unavailable: {
        title: "The check is not available right now",
        line: "We could not reach the check. Nothing is wrong with your certificate. Try again in a few minutes.",
      },
      explainer: {
        label: "How academies are verified",
        href: "/trust/how-academies-are-verified",
      },
    },
  ],
};

export const DOCS: AnyDoc[] = [CHECK];
