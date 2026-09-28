import type { Metadata } from "next";

import { Display, Eyebrow } from "@/components/marketing/display";
import { FeatureCard } from "@/components/marketing/feature-card";
import { FEATURE_GROUPS } from "@/components/marketing/features";
import { FinalCta } from "@/components/marketing/final-cta";
import { CtaLink } from "@/components/marketing/cta-link";
import { DEMO_HREF } from "@/components/marketing/nav";
import { Section } from "@/components/marketing/section";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { SportGrid } from "@/components/marketing/sport-grid";

export const metadata: Metadata = {
  title: "Features",
  description:
    "Scheduling and RSVP, offline attendance with NFC check-in, sport-specific progress cards, memberships and Stripe payments, safeguarding and medical records, multi-branch access and Arabic.",
};

const chip =
  "inline-flex h-9 items-center rounded-full border border-border px-4 text-sm font-medium hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export default function FeaturesPage() {
  return (
    <>
      <section
        aria-labelledby="features-heading"
        className="dark bg-background px-4 pt-14 pb-14 text-foreground sm:px-6 md:pt-20 md:pb-20 lg:px-10"
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-6">
          <Eyebrow>Features</Eyebrow>
          <div className="flex gap-4">
            <SpeedBar className="w-2.5 sm:w-4" />
            <Display as="h1" id="features-heading">
              From the first reminder to the last receipt
            </Display>
          </div>
          <p className="type-body-lg max-w-[62ch] text-muted">
            Academorix runs the academy week end to end — sessions, attendance, progress,
            safeguarding and fees — for every sport, every branch and everyone involved.
          </p>
          <div className="flex flex-wrap gap-3">
            <CtaLink href={DEMO_HREF} size="lg">
              Book a demo
            </CtaLink>
            <CtaLink href="/pricing" size="lg" variant="tertiary">
              See pricing
            </CtaLink>
          </div>
          <nav aria-label="Feature areas" className="mt-4">
            <ul className="flex flex-wrap gap-2">
              {FEATURE_GROUPS.map((g) => (
                <li key={g.id}>
                  <a className={chip} href={`#${g.id}`}>
                    {g.eyebrow}
                  </a>
                </li>
              ))}
              <li>
                <a className={chip} href="#every-sport">
                  Every sport
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </section>

      {FEATURE_GROUPS.map((g, i) => (
        <Section
          key={g.id}
          className={i % 2 === 1 ? "bg-surface-secondary/60" : undefined}
          eyebrow={g.eyebrow}
          id={g.id}
          lede={g.lede}
          title={g.title}
        >
          <ul className="grid gap-4 md:grid-cols-3">
            {g.items.map((f) => (
              <FeatureCard key={f.title} feature={f} />
            ))}
          </ul>
        </Section>
      ))}

      <Section
        className={FEATURE_GROUPS.length % 2 === 1 ? "bg-surface-secondary/60" : undefined}
        eyebrow="Every sport"
        id="every-sport"
        lede="Terminology, scoring and progress come from each sport's profile in the registry. Add a sport we haven't coded yet and it runs on the universal profile from day one."
        title="One platform, every sport"
      >
        <SportGrid />
      </Section>

      <FinalCta />
    </>
  );
}
