import { InlineLink } from "@/src/components/land/kit/link";
import { readPrivacyLead } from "@/src/functions/website/client.function";

/**
 * The platform's Privacy Lead contact under the privacy policy (owner decision 17 (C), ACA-2014):
 * the role and role address an operator set, read from `GET /website/public/privacy-lead` (public,
 * cached 60 s). Nothing renders while none is set, while the backend does not answer, or where there
 * is no API (tests, offline builds): the policy text names the legal address itself. A role and a
 * role address only, never a person's own details; no Data Protection Officer is named
 * (apps/academorix/help/src/internal/runbooks/privacy-lead.md).
 */
export async function PrivacyLeadContact() {
  const read = await readPrivacyLead();
  const contact = read.status === "ok" ? read.data.contact : null;
  if (!contact || typeof contact.name !== "string" || typeof contact.email !== "string")
    return null;
  return (
    <aside aria-label={contact.name} className="px-(--ld-gutter) pb-16">
      <p className="ld-wrap text-sm text-muted">
        <span className="font-semibold text-foreground">{contact.name}</span>
        {" · "}
        <InlineLink
          className="rounded-(--radius) hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={`mailto:${contact.email}`}
        >
          {contact.email}
        </InlineLink>
      </p>
    </aside>
  );
}
