# Data Processing Agreement (DPA)

**Version 2.2.1**

This DPA forms part of the Academy agreement with {{company}} (Figentra), trading as Academorix, United Arab Emirates.

## Contents

- 1\. Scope and precedence
- 2\. Controller and processor duties
- 3\. Confidentiality and security
- 4\. Sub-processors
- 5\. International transfers
- 6\. Assistance and rights
- 7\. Breach notification
- 8\. Return, retention and deletion
- 9\. Audit and information
- 10\. Authorities, term and liability
- Annex A — Processing details
- Annex B — Technical and organizational measures
- Annex C — Sub-processors
- Contact

## 1. Scope and precedence

This DPA forms part of the Academy agreement with {{company}} (Figentra), trading as Academorix, United Arab Emirates. It governs personal data that Figentra processes on the Academy's behalf. It prevails for data protection matters over inconsistent general or commercial terms, subject always to mandatory law. Each party is independently responsible for processing for which it determines purposes and means.

## 2. Controller and processor duties

The Academy determines lawful purposes, provides accurate lawful instructions, supplies required notices and verifies guardian authority and permissions. Figentra processes only on documented instructions in the agreement, DPA and authorized use, unless legally required otherwise. It informs the Academy if an instruction appears unlawful and may suspend that processing pending resolution. Figentra will not sell or independently exploit Academy personal data, use identifiable customer data to train models or permit providers to train on customer data. Lawful anonymization requires documented authorization and risk assessment before independent reuse.

## 3. Confidentiality and security

Authorized personnel are bound to confidentiality, trained and granted least-privilege access. Figentra will implement the confirmed measures in Annex B, review them against risks, and not materially reduce agreed protections. No absolute security guarantee is given. Health, safeguarding and child data receive enhanced safeguards. Restricted clinical data must not be processed in a location prohibited by law.

## 4. Sub-processors

Only authorized providers confirmed in Annex C may process Academy personal data. Figentra imposes appropriate written protections and remains accountable for its sub-processing obligations. The 30-day change notice and reasonable data-protection objection process are retained. A justified objection is assessed in good faith; parties seek a reasonable alternative or lawful termination of the affected service where necessary. Urgent changes must be handled in accordance with law and contract. Every affected document must be updated directly when providers change.

## 5. International transfers

Academorix platform data is stored in Doha, Qatar. Academorix AI requests are processed in the United States or the European Union, and are not used to train models: in the United States by Anthropic (Claude), the default AI provider, and in Sweden by Amazon Bedrock (eu-north-1). Some features process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar. Video analysis GPU processing runs on Google Cloud in the Netherlands (europe-west4): footage is processed there transiently and is not stored there. Only data necessary for the authorized AI task may be transferred for processing, subject to applicable law, required permissions and safeguards. The providers’ routing, retention, logging and onward processing arrangements remain subject to technical and contractual verification. This describes platform storage, not a guarantee of zero retention by external providers. UAE hosting is planned without a guaranteed date. Figentra will identify transfer locations and appropriate lawful mechanisms, review local health and child restrictions, and obtain required approvals before processing. Transfers and remote access are limited to necessary purposes. The Academy is notified of relevant hosting changes in advance in accordance with applicable law and agreed terms. No assumption of unrestricted transfer is authorized.

## 6. Assistance and rights

Figentra provides reasonable and timely assistance with data subject requests, correction, deletion, portability, restrictions, impact assessments, regulatory inquiries and breach notices. It forwards requests concerning Academy-controlled data unless law requires direct action. Requests concerning Figentra-controlled accounts are handled independently. Assistance charges for extraordinary requests may be agreed only where lawful and may not obstruct mandatory rights.

## 7. Breach notification

Figentra notifies affected Academies without undue delay and no later than 24 hours after becoming aware of a personal data breach affecting their data, or sooner if law requires. The initial notice includes available facts without waiting for a completed investigation. Within 48 hours of awareness, provide an available-information update covering nature, likely impact, affected categories and containment measures; provide further updates and final report after investigation. Preserve evidence securely and cooperate with lawful notifications. Initial notification is not an admission of liability. The Academy promptly reports incidents affecting its access or instructions. Providers must notify Figentra promptly under appropriate contractual obligations.

## 8. Return, retention and deletion

At termination or trial expiry, provide read-only access and export for 30 days, then restricted archive until active-system deletion by the end of day 90, unless lawful earlier instructions apply. Backups expire within the verified maximum 90-day rotation. Lawfully retained information is isolated, access-limited and deleted when no longer needed. Individual deletion is handled within 30 days of verified request subject to earlier legal deadlines and lawful exceptions. On request, provide reasonable evidence of completion, including provider deletion where relevant.

## 9. Audit and information

Provide available documentation and security evidence first. Ordinary independent audits may occur once annually with 30 days' notice at Academy expense, during business hours, under confidentiality and an agreed scope. Protect other tenants, source code and trade secrets. No unauthorized production testing. Exceptional audits following a breach, material compliance concern or lawful regulatory request are allowed without ordinary restrictions where necessary. Mandatory audit rights prevail. Remedy validated findings proportionate to risk.

## 10. Authorities, term and liability

Notify the Academy of legally compelled disclosure where permitted, assess the request and disclose only what is required. This DPA lasts while Figentra processes Academy personal data. Agreement liability and indemnity provisions apply, including the two-times base cap for confidentiality/data-protection breaches to the extent enforceable, without limiting statutory rights or regulatory powers. Mandatory law prevails. B2B jurisdiction follows the Academy agreement.

## Annex A — Processing details

- Subject and duration: Hosted academy management; subscription/trial plus approved return and deletion period
- Data subjects: Players including minors, guardians, academy employees/coaches, visitors, customers and authorized contacts
- Categories: Identity/contact, age, role, membership, attendance, communications, payment references, coaching and performance, photos/video, consents, security logs; lawful health/safeguarding records and optional wearable data
- Operations: Collection, hosting in Qatar, organization, retrieval, access control, necessary cross-border transmission for authorized AI inference in the United States (Anthropic Claude) or Sweden (Amazon Bedrock, eu-north-1) and for transient video-analysis GPU processing in the Netherlands (Google Cloud, europe-west4), approved analytics, support, export, restricted archive and deletion
- Purpose: Deliver, secure and support authorized academy operations
- Sensitive restrictions: Limited access; no health/safeguarding data in AI or analytics; no unapproved biometric identification or restricted cross-border health processing
- Instructions: Agreement, approved feature configuration and documented lawful Academy requests

## Annex B — Technical and organizational measures

TLS in transit and encryption at rest; tenant isolation at application and database level; privileged MFA; role-based permissions and restricted time-bound support access; enhanced medical/safeguarding controls; logging and monitoring of sensitive access; backups and tested recovery; secure development, vulnerability management and risk-based penetration tests; incident response, employee training and confidentiality; verified deletion and consent enforcement. Required controls must be implemented before the relevant feature is enabled.

## Annex C — Sub-processors

The sub-processors of Academy personal data, their purposes and locations:

- Google Cloud: primary hosting and storage, Doha, Qatar (me-central1)
- Encore Cloud: deployment and operations
- Cloudflare: edge network (global)
- Stripe: payments
- Resend: email
- Expo: push notifications
- Sentry: error monitoring, Germany (EU); no personal data: no user, IP, screenshots or replay
- Anthropic: AI analysis (Claude), United States, the default AI provider
- Amazon Bedrock: AI analysis, Sweden (eu-north-1), the fallback AI provider
- Google Cloud EMEA: video-analysis GPU processing, Netherlands (europe-west4); transient, no storage
- Better Stack: monitoring and status page
- Twilio and Unifonic (SMS), Footbar (wearables) and PostHog (product analytics): only when the academy turns the feature on

## Contact

Legal and privacy requests: {{legalContact}}.
