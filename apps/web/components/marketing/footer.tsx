import Link from "next/link";

import type { NavigationDoc } from "@/lib/marketing/content";

import { FooterColumn } from "./footer-column";
import { SpeedBar } from "./speed-bar";
import { ThemeToggle } from "./theme-toggle";
import { Wordmark } from "./wordmark";

/**
 * Site footer from the `navigation` document. Logo, tagline, copyright, language and theme
 * stay visible at every width; the link columns collapse into disclosures below 768px.
 */
export function MarketingFooter({ nav }: { nav: NavigationDoc }) {
  return (
    <footer className="border-t border-separator bg-surface-secondary/60 px-4 pt-14 pb-10 sm:px-6 lg:px-10">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1fr_3fr] lg:gap-12">
        <div className="flex flex-col gap-5">
          <Link
            aria-label="Academorix home"
            className="self-start rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href="/"
          >
            <Wordmark className="h-7 w-auto" />
          </Link>
          <p className="type-body max-w-sm text-muted">
            The operating system for sports academies. Schedules, squads, attendance, progress,
            safeguarding and payments, for every sport and every branch.
          </p>
          <p className="flex items-center gap-3 text-sm font-semibold">
            <SpeedBar className="h-4 w-1.5" />
            Train · Learn · Compete · Belong
          </p>
        </div>
        <nav aria-label="Footer" className="grid md:grid-cols-5 md:gap-8">
          {nav.footer.map((col) => (
            <FooterColumn key={col.heading} heading={col.heading} items={col.items} />
          ))}
        </nav>
      </div>
      <div className="mx-auto mt-10 flex max-w-7xl flex-col gap-3 border-t border-separator pt-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} Academorix. All rights reserved.</p>
        <div className="flex items-center gap-4">
          <p>
            English · <bdi lang="ar">العربية</bdi> (coming soon)
          </p>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
