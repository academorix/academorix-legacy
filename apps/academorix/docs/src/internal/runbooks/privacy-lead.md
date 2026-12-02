# Privacy Lead contact and the DPO assessment (owner decision 17 (C), ACA-2014)

Owner decision 17 (C), approved with the Legal & Compliance Framework v2.2: **an internal Privacy
Lead; assess whether a Data Protection Officer is mandatory before launch; appoint one if it is.**
No DPO is named today. Legal gate L07 asks for the DPO threshold and independence, the Privacy
Lead's designation, and DPIAs for child, medical and AI processing before they are enabled.

Related: `apps/academorix/docs/src/internal/runbooks/legal-gates.md`, `packages/academorix/domain/src/core/platform/legal-gates.ts`
(`privacyLeadContact`).

## 1. The settings

Two platform settings, operators only (reason, second factor, audited like every operator write),
**empty by default; nothing is seeded**:

| Setting | Holds | Rules |
| --- | --- | --- |
| `legal.privacyLead.name` | The role's name as shown, such as `Privacy Lead` | One line, at most 80 characters. A role, never a person's name. Empty shows `Privacy Lead`. |
| `legal.privacyLead.email` | A role address, such as a `privacy@` mailbox | One email address. Empty shows nothing anywhere. |

Never put a person's own name, phone or personal mailbox here: the value is public.

## 2. Where it shows

Only once the email is set (an invalid value counts as unset):

- the website's privacy policy page (`/legal/privacy`), below the policy, read from
  `GET /website/public/privacy-lead` (public, cached 60 seconds);
- the console, Settings → Data & privacy, a "Privacy contact" row where a DPO's contact would be.

Changing either setting reaches both within a few minutes; clearing the email removes the contact
from both.

## 3. Before setting the email

The approved privacy policy says the dedicated privacy address must be **activated and tested
before it is substituted** for `legal@academorix.com`. So:

1. The mailbox exists, is monitored by the Privacy Lead role, and a test message sent from outside
   the company arrives and is answered.
2. The Privacy Lead is designated in writing (role, deputy, response times for rights requests and
   breach escalation, `apps/academorix/docs/src/internal/runbooks/breach-procedure.md`).
3. Then an operator sets `legal.privacyLead.email` (and the name if not `Privacy Lead`), with the
   reason naming ACA-2014.

## 4. Is a DPO mandatory before launch? (assessment)

Owner and counsel decide; record the outcome on ACA-2014 and in the approval record. Work through:

1. **UAE Federal Decree-Law 45/2021 (PDPL) and its regulations (L02):** whether the processing
   (large-scale or systematic monitoring, special-category data such as health, children's data)
   meets a threshold that requires a DPO, and the rules on independence.
2. **Qatar (storage location) and any other regime that applies (L05):** whether hosting in Doha or
   serving residents elsewhere brings a DPO or representative duty.
3. **The processing in scope:** medical profiles and safeguarding cases (special category), athletes
   under 18, AI processing in Ireland and the US. Both product gates in `apps/academorix/docs/src/internal/runbooks/legal-gates.md`
   stay closed until their DPIAs are signed off.
4. **Outcome:** either "not mandatory, Privacy Lead designated" (keep this page; the public texts
   name the Privacy Lead contact only) or "mandatory": appoint a qualified, independent DPO before
   public launch, then update the public texts through the legal release workflow. A DPO's contact
   is not entered in these settings without that update.
