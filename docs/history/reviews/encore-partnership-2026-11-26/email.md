# Email to Encore (draft)

| | |
| --- | --- |
| Who reviews it | The owner. He edits it and sends it from his own address. |
| What we need back | "OK to send", or edits. Then Encore's reply, pasted into the answers table in [`README.md`](README.md). |
| By when | TO SET |
| Linear | ACA-188 (row 14.9) |

Before sending: fill in the two `[…]` placeholders, and drop the optional questions if they are not wanted. The email
asks questions only. It offers no commitment, money or terms, and it accepts none.

---

**To:** TO CONFIRM (owner): the Encore contact or partnerships address
**Subject:** Academorix on Encore.ts: five questions before we build anything upstream

Hello [name],

We build Academorix, a platform for sports academies, on Encore.ts. It is one Encore app with 45 services, on
`encore.dev` 1.58.

As the app grew, we built a few things around Encore that Encore may already plan to offer. Before we go further,
or publish any of it, we would like to ask you five questions. We are not asking for a commitment, and we are not
proposing terms. We just want to avoid building something you are about to ship, and to build the rest the way you
would recommend.

1. **Code generation.** Encore's parser needs literal resource names, so shared code cannot declare a database or a
   topic. We now generate committed Encore files from one declaration per service. Is there, or will there be, a
   supported plugin or code-generation hook in the Encore build? Can an endpoint carry our own metadata (permission,
   audit action, idempotency, cache invalidation) inside Encore's app metadata?

2. **Durable workflows.** We run multi-step work (retries, timers, compensation, publish-after-commit) as a library:
   runs in each service's Postgres, driven by a tick topic and a one-minute cron. Are durable workflows on your
   roadmap? If not, is this pattern one you would endorse, or is there a better primitive?

3. **One app from several packages.** Can an Encore app include services or resource declarations that live in a
   workspace package rather than under the app root? Is that planned?

4. **Client hooks.** On top of the typed client, we generate TanStack Query hooks and query keys. Is that on your
   roadmap? Is the app metadata a stable input for a generator that we might publish?

5. **Licence and name.** Encore.ts is MPL-2.0. Are files our generator writes (they call Encore APIs but hold no Encore
   source) outside MPL's file-level copyleft? If we contribute upstream, which licence and contributor agreement apply?
   May we publish packages named `@figentra/encore-*` that say "for Encore"?

Optional:

6. Do preview environments per pull request fit a 45-service app, and what do they cost?
7. Which cloud regions can an Encore Cloud environment use on our own AWS account? Our personal data stays in the UAE.

We are happy to show you the generator and the workflow library on a call, if that helps.

Thank you,
[Owner name]
Academorix (Figentra Technologies FZ-LLC)
