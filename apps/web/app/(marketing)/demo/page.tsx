import { CircleCheck } from "@gravity-ui/icons";
import type { Metadata } from "next";

import { Display, Eyebrow } from "@/components/marketing/display";
import { DemoForm } from "@/components/marketing/demo-form";
import { SpeedBar } from "@/components/marketing/speed-bar";

export const metadata: Metadata = {
  title: "Book a demo",
  description:
    "See Academorix with your own sports, branches and squads in a 30-minute demo with our team.",
};

const EXPECT = [
  "A 30-minute video call at a time that suits you",
  "Your sports, branches and squads — not a generic tour",
  "The coach, family and athlete app, and the owner console",
  "A price sized to your academy",
];

export default async function DemoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const plan = typeof sp.plan === "string" ? sp.plan : undefined;

  return (
    <section aria-labelledby="demo-heading" className="px-4 py-14 sm:px-6 md:py-20 lg:px-10">
      <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[1fr_1.35fr]">
        <div className="flex flex-col gap-6">
          <Eyebrow>Book a demo</Eyebrow>
          <div className="flex gap-4">
            <SpeedBar className="w-2.5 sm:w-3.5" />
            <Display as="h1" id="demo-heading">
              See it with your academy
            </Display>
          </div>
          <p className="type-body-lg text-muted">
            Tell us a little about your academy and we&apos;ll set up a walkthrough with your own
            sports and structure.
          </p>
          <h2 className="type-label mt-4 text-foreground">What to expect</h2>
          <ul className="flex flex-col gap-3">
            {EXPECT.map((e) => (
              <li key={e} className="flex gap-3">
                <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-mark" />
                <span className="type-body">{e}</span>
              </li>
            ))}
          </ul>
        </div>
        <DemoForm plan={plan} />
      </div>
    </section>
  );
}
