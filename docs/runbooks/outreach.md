# Runbook: launch direct outreach (email, WhatsApp, calls)

Compliance and operating rules for the launch-campaign outreach to Gulf coaches and academy owners (teaser 20 Oct –
1 Nov 2026, public launch Mon 2 Nov). Tool: `tools/outreach` (README there). Copy: `apps/reels/content/outreach/`.
Last checked: 2026-10-16.

> **This is not legal advice.** It summarises public sources so the owner can ask counsel the right questions.
> Every point marked **confirm with counsel** needs a lawyer's answer before the first message goes out.

## 1. What the list is, said plainly

The list (about 250 emails, 240 numbers) came from two places:

- **A UAE sports directory**: public business listings.
- **Academy and coach WhatsApp groups**: numbers seen in group chats.

**Nobody on it opted in to hear from Academorix.** Every contact is `consent=none`. Numbers harvested from groups
are **personal data collected for another purpose**: people shared them to take part in a group, not to receive
marketing. A public listing is not consent either. Treat the whole list as personal data: under the UAE PDPL a
phone number or a named email address identifies a person, whether or not it is a business contact.

The plan below therefore does three things only: one identified, easy-to-refuse approach per person; converting the
people who say yes into a recorded opt-in; and dropping everyone else.

## 2. The law, per country

| | What applies | What it implies here |
| --- | --- | --- |
| **UAE** | **PDPL**, Federal Decree-Law No. 45 of 2021 (in force 2 Jan 2022; whether its Executive Regulations are issued, and from when it is enforced, is reported inconsistently). **TDRA Regulations on Unsolicited Electronic Communications** (email, SMS and app messages with a UAE link need opt-in consent and an unsubscribe). **Cabinet Resolution No. 56 of 2024** on marketing by phone (calls 9:00–18:00, say who you are and why at the start, no calls to numbers on the Do Not Call Registry, use numbers registered to the company; fines AED 10,000–150,000). | Commentary reads the PDPL as needing consent for direct marketing, with **no "existing relationship" or legitimate-interest alternative**, and a right to object to marketing at any time. A cold email to a directory listing and a 1:1 WhatsApp to a group-harvested number both sit in that gap. **Confirm with counsel** whether a single, identified B2B approach to a published business address is defensible, and whether the PDPL's enforcement date affects the answer. |
| **KSA** | **PDPL** (Royal Decree M/19 of 1443H, amended by M/148 of 1444H; in force 14 Sep 2023) and its **Implementing Regulation**, Arts. 28–29 on advertising and direct marketing: consent where there's no prior relationship, identify yourself, give an opt-out, keep consent records. **SDAIA's draft amendments** to those articles are **in public consultation 6 Oct – 5 Nov 2026**: documented consent even when relying on a relationship, and on withdrawal, stop and destroy the data generated. **CST Regulation for the Reduction of SPAM** (CITC Decision 395/1439): recipients must actively consent to marketing messages. | KSA contacts get nothing without consent beyond what counsel clears. The rules may tighten during the campaign itself. **Confirm with counsel**, and re-check the final text after 5 Nov. |
| **Bahrain** | **PDPL**, Law No. 30 of 2018 (in force 1 Aug 2019): a data subject may object to processing for direct marketing, and must be told when their data will be used for it. | Every message says who we are and how to stop; an objection is final. **Confirm with counsel** whether a first approach needs prior consent. |
| **WhatsApp** | **WhatsApp Business Messaging Policy**: a business may message a person only if they gave their number **and** opted in to hear from that business; opt-in must name the business; messages without it lead to blocks and account suspension. | A group-harvested number has not opted in to Academorix. A 1:1 opener to it breaches the policy's letter, and a few blocks or reports can get the owner's WhatsApp Business number restricted or banned. That is why §4 allows at most one, by hand, naming the group, and why bulk tools are out. |

**Where our data processing sits:** Academorix hosts in the EU (Ireland); Resend processes the email list. Both are
cross-border transfers for UAE, KSA and Bahrain data. **Confirm with counsel** that the privacy notice and a
processing agreement with Resend cover it.

## 3. Channel rules by source

### Directory contacts (`source=directory`)

- **Email first, business addresses only.** A free-mail address (gmail, hotmail, outlook, icloud …) is a person, not
  a business: the tool skips it.
- **One email (`d1`) plus at most one follow-up (`d2`) a week later, then stop** unless they engage (reply, click
  through and sign up). The email says who we are, why we're writing ("listed in <directory> as <academy>"), and
  carries Resend's unsubscribe link and the sender's legal name and postal address.
- **No WhatsApp and no calls** to directory-only numbers.

### WhatsApp-group contacts (`source=whatsapp_group`)

- **The main channel is one post in the group itself** (`whatsapp-group-post.md`), only where the group's rules
  allow promotion; when unsure, ask the admin first (script in the same file).
- **1:1 only by hand, at most one opener**, which names the shared group ("we're both in <group>") and asks
  permission. **No reply means no** and the contact is never messaged again. A "no" gets the polite close and goes
  on the opt-out list.
- **Never add anyone to a broadcast list or a new group. No automated or API sending.** Business-initiated
  WhatsApp needs opt-in and approved templates through the Cloud API, and cold bulk sending gets numbers banned.
- **No email** to group-harvested contacts without consent.

### Converting to opt-in (the only way past one message)

A contact becomes `consent=opt_in` only by their own act: they **reply "yes"** (to the email, the opener or the group
post), **start the trial**, or ask to be contacted. Record it the same day in the CSV: `consent=opt_in`, and in
`notes` the date and channel. Only then do they get the `s1`–`s3` sequence, the warm WhatsApp follow-up, or a call.

### `consent=none` in one line

At most one polite, identified, opt-in-style message per person (plus the single directory follow-up). No reply or
an opt-out ends it, and the contact is dropped.

## 4. Opt-outs and the suppression list

- **Honour every opt-out within 24 hours**, from any channel: unsubscribe link, "stop", "no", "don't call",
  a block.
- The suppression list is `~/.config/academorix/outreach/optouts.txt` (one email or number per line). Every tool
  command drops these contacts. Resend unsubscribes are kept by Resend itself; the tool never re-subscribes a contact.
- From the WhatsApp page, "Copy opted-out numbers" puts the ticked numbers on the clipboard; paste them into
  `optouts.txt` the same day.
- Keep the suppression list after the campaign (it's what stops a later list from re-contacting them), and nothing
  else.

## 5. Sending caps and the subdomain

- **Email:** a dedicated sending subdomain, e.g. `news.academorix.com`, never the root domain, so a bad week can't hurt
  product email (`notifications@`). **30–50 emails a day**, warming up: about 20 a day in the first week, then up to
  50. Stop and review if bounces pass 3 % or any spam complaint arrives.
- **WhatsApp:** **20–30 new 1:1 chats a day at most**, by hand from the WhatsApp Business app.
- **Calls:** only to contacts who engaged; 9:00–18:00; identify yourself in the first sentence.

### Subdomain DNS (owner, in Cloudflare)

1. In Resend → Domains, add `news.academorix.com` (choose the EU region if Resend offers one, to match our hosting).
2. Add the records Resend shows, with names relative to `academorix.com`:
   - **SPF:** `MX send.news` → Resend's feedback host (priority 10), and `TXT send.news` → `v=spf1 include:amazonses.com ~all`
     (use Resend's exact values).
   - **DKIM:** `TXT resend._domainkey.news` → the key Resend shows.
3. **DMARC:** `TXT _dmarc.news` → `v=DMARC1; p=none; rua=mailto:<a mailbox you read>` to start; move to
   `p=quarantine` after two clean weeks. If `academorix.com` already has a DMARC record, the subdomain inherits it
   unless this one is set.
4. Wait for Resend to show the domain **Verified**, send one draft to the owner's own inbox, and check SPF, DKIM and
   DMARC all **pass** in the headers.
5. The sender is `Academorix <hello@news.academorix.com>`; replies go to a mailbox the founder reads
   (`--reply-to`).

## 6. Where the list lives, and deleting it

- Only at `~/.config/academorix/outreach/contacts.csv` on the owner's Mac: folder `chmod 700`, file `chmod 600`.
  Never in git, a test, a fixture, a log, a commit message, a chat, a shared drive or an agent report. The tool
  refuses an `OUTREACH_DIR` inside the repository and prints counts only.
- Generated files (`out/segments/*.csv`, `out/whatsapp.html`, `out/calls.html`, `out/email-preview/`) are personal
  data too and live in the same folder.
- The Resend segment holds the emailed contacts.
- **After the campaign (by 30 Nov 2026):** delete `contacts.csv` and `out/`; delete the outreach segments and
  every contact in them who didn't opt in from Resend; delete chats with non-responders from the WhatsApp
  Business app; shred the printed call sheet. Keep only: the opt-ins (with how and when they opted in) and
  `optouts.txt`. If the KSA amendments pass as drafted, also delete data generated from anyone who withdrew.

## 7. Schedule (Dubai time)

| When | What |
| --- | --- |
| Before Tue 27 Oct | Counsel's answers on §2. Subdomain verified. Native review of the Arabic. `[Founder name]`, legal name, postal address and hosted image URLs filled in. |
| Mon 26 Oct – Fri 30 Oct | Early-access invitation (`early-access.md`) 1:1 to warm, pilot-adjacent contacts only. Group posts where allowed, one per group. |
| **Tue 27 & Wed 28 Oct, 9:00** | `d1` to directory contacts with a business address, about 20 a day (warm-up). |
| **Tue 3 & Wed 4 Nov, 9:00** | `d1` to the rest (up to 50 a day). `d2` to the first batch (a week after their `d1`). `s1` to anyone who opted in. |
| After each email batch | WhatsApp: the one opener to group-harvested contacts (20–30 a day), never to directory-only numbers. |
| Mon 2 – Fri 6 Nov (launch week) | Calls to owners who engaged, from the call sheet. |
| **Tue 10 & Wed 11 Nov, 9:00** | `d2` to the second batch (the last directory email). `s2` to opt-ins. |
| **Tue 17 & Wed 18 Nov, 9:00** | `s3` to opt-ins. Then the outreach stops. |
| By 30 Nov | Deletion (§6). |

Emails are created as **Resend drafts** by the tool and sent by a human from the Resend dashboard, at the time above.

## 8. Open questions for counsel

1. UAE: is one identified B2B email to an address published in a business directory lawful under the PDPL and the
   TDRA rules without prior consent? Does the answer change with the PDPL's enforcement date?
2. UAE/KSA/Bahrain: is one hand-sent WhatsApp message to a number seen in a shared group lawful at all, given it was
   shared for another purpose? If not, the group post is the only WhatsApp channel.
3. KSA: may we email or message KSA contacts at all before they opt in? What changes if SDAIA's draft Arts. 28–29
   pass after 5 Nov?
4. Cross-border: does our privacy notice cover EU (Ireland) hosting and Resend as a processor for Gulf data? Do we
   need a processing agreement with Resend?
5. Calls: does Cabinet Resolution 56 of 2024 require a specific licence or number registration for the founder's
   calls to people who asked to be contacted?

## Sources

- UAE PDPL and direct marketing: [Baker McKenzie, UAE cookies and direct marketing](https://resourcehub.bakermckenzie.com/en/resources/global-data-and-cyber-handbook/emea/uae/topics/cookies-online-tracking-and-direct-marketing),
  [DataGuidance, UAE direct marketing overview](https://www.DataGuidance.com/opinion/uae-overview-direct-marketing-requirements),
  [Primerus, UAE data privacy law (2026)](https://www.primerus.com/sites/default/files/2026-03/UAE%20Data%20Privacy%20Law.pdf)
- UAE TDRA unsolicited communications: [Unifonic, anti-spam regulations](https://docs.unifonic.com/docs/compliance-anti-spam-regulations),
  [Mondaq, UAE electronic marketing consent regime](https://webiis08.mondaq.com/telecoms-mobile-cable-communications/111212/new-electronic-marketing-consent-regime-for-the-uae)
- UAE telemarketing (Cabinet Resolution 56 of 2024): [LY Lawyers, telemarketing regulations](https://lylawyers.com/telemarketing-regulations-in-the-uae),
  [Gulf News, reporting unwanted sales calls](https://gulfnews.com/living-in-uae/telephone-internet/what-you-need-to-know-about-reporting-unwanted-sales-calls-in-the-uae-1.500085724)
- KSA PDPL: [Latham & Watkins, Saudi data protection law enters into force](https://www.lw.com/en/insights/2023/12/Saudi-Arabias-data-protection-law-enters-into-force),
  [Clyde & Co, SDAIA draft amendments (Oct 2026)](https://www.clydeco.com/en/insights/2026/10/sdaia-publishes-draft-amendments-to-the-pdpl),
  [Al Tamimi, SDAIA consultation](https://www.tamimi.com/news/sdaia-opens-public-consultation-on-proposed-amendments-to-the-pdpl-implementing-regulation/)
- KSA CST anti-spam: [CST, Regulation for the Reduction of SPAM](https://www.cst.gov.sa/en/Decisionsoffers/Decisions/Documents/Attach259_SPAMReductionRegulation_Eng.pdf),
  [Al Tamimi, anti-spam regulations](https://tamimi.com/law-update-articles/congratulations-youre-a-winner-new-anti-spam-regulations-in-saudi-arabia)
- Bahrain PDPL: [Clyde & Co, Bahrain data protection law](https://www.clydeco.com/en/insights/2018/09/five-questions-you-should-ask-about-bahrains-new-d),
  [Lex Mundi, Bahrain privacy guide](https://www.lexmundi.com/guides/data-privacy-guide/jurisdictions/middle-east/bahrain/)
- WhatsApp: [Meta, get opt-in for WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in)
- Resend: [Domains](https://resend.com/docs/dashboard/domains/introduction), [Cloudflare DNS](https://resend.com/docs/dashboard/domains/cloudflare),
  [Create broadcast](https://resend.com/docs/api-reference/broadcasts/create-broadcast), [Contact properties](https://resend.com/docs/dashboard/contacts/properties)
