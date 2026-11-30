/**
 * Gmail / Outlook email markup (schema.org JSON-LD, BL 11.12). The `<script>` sits in the head, so
 * it never reaches the plain-text part. Gmail shows the action only for a sender registered with
 * Google (SPF, DKIM, DMARC aligned) — an owner step; until then the markup is ignored, harmless.
 */
export interface EmailAction {
  /** ViewAction opens `url`; ConfirmAction needs an HttpActionHandler endpoint, so not used yet. */
  type: "ViewAction";
  /** Button label, same words as the email's CTA. */
  name: string;
  url: string;
}

export function emailMarkup(description: string, action: EmailAction) {
  return {
    "@context": "http://schema.org",
    "@type": "EmailMessage",
    description,
    potentialAction: { "@type": action.type, name: action.name, url: action.url },
  };
}

/** JSON for a `<script>` body: `<` escaped so a name can never close the tag. */
export const jsonLd = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");
