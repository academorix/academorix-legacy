import type { SampleDataState } from "@academorix/api";
import { useAcademyPlan, useAdminHouseholds } from "@academorix/api/react";
import { ArrowRight, CircleCheckFill, Flask, QrCode } from "@gravity-ui/icons";
import QRCode from "qrcode";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";
import { appLinkUrl } from "@/lib/landing";

/** The sample records the finish page lists, in this order (other kinds stay out of the summary). */
const SAMPLE_KINDS = ["athletes", "teams", "sessions", "branches", "seasons"] as const;

/** What the sample data contains and how to remove it later; only while it is loaded. */
export function SampleSummary({ sample }: { sample: SampleDataState | undefined }): ReactNode {
  const { t } = useI18n();
  if (sample?.status !== "loaded") return null;
  const rows = SAMPLE_KINDS.filter((k) => (sample.counts[k] ?? 0) > 0);
  return (
    <section aria-labelledby="onb-sample" className="space-y-2 rounded-lg bg-warning-soft p-3">
      <h2 className="flex items-center gap-1.5 type-small font-semibold" id="onb-sample">
        <Flask aria-hidden className="size-4" />
        {t("console.onb.finish.sample.title")}
      </h2>
      {rows.length ? (
        <ul className="type-small grid grid-cols-2 gap-x-3 gap-y-1">
          {rows.map((k) => (
            <li key={k}>
              {t.dynamic(`console.onb.finish.sample.count.${k}`, "", { n: sample.counts[k] ?? 0 })}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="type-small text-muted">{t("console.onb.finish.sample.remove")}</p>
    </section>
  );
}

/**
 * The next steps with real progress. Sample athletes are not counted, so "0 added" is true on a
 * fresh academy whose sample data has loaded.
 */
export function NextSteps({ sample }: { sample: SampleDataState | undefined }): ReactNode {
  const { t } = useI18n();
  const plan = useAcademyPlan();
  const households = useAdminHouseholds();
  const sampleAthletes = sample?.status === "loaded" ? (sample.counts.athletes ?? 0) : 0;
  const athletes = Math.max(0, (plan.data?.usage?.athletes ?? 0) - sampleAthletes);
  const limit = plan.data?.limits?.athletes ?? null;
  const families = households.data?.total ?? 0;
  const items = [
    {
      id: "athletes",
      to: "/people/athletes/new",
      done: athletes > 0,
      progress:
        limit === null
          ? t("console.onb.finish.progress.athletes", { n: athletes })
          : t("console.onb.finish.progress.athletesOf", { n: athletes, limit }),
    },
    {
      id: "families",
      to: "/people/guardians",
      done: families > 0,
      progress: t("console.onb.finish.progress.families", { n: families }),
    },
  ] as const;
  return (
    <>
      {items.map((n) => (
        <li key={n.id}>
          <Link
            className="flex items-center gap-2 rounded-md border border-separator px-3 py-2 outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
            to={n.to}
          >
            {n.done ? (
              <CircleCheckFill aria-hidden className="size-4 shrink-0 text-success" />
            ) : null}
            <span className="flex-1">
              <span className="block">{t(`console.onb.finish.${n.id}`)}</span>
              <span className="type-caption block tabular-nums text-muted">{n.progress}</span>
            </span>
            <ArrowRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
          </Link>
        </li>
      ))}
    </>
  );
}

const PLATFORMS = ["ios", "android"] as const;

/**
 * One QR per platform, each to the app smart link (#31): a phone lands in its own store (or the
 * public beta), anything else on the download page.
 */
const appLink = (p: (typeof PLATFORMS)[number]) => `${appLinkUrl()}?platform=${p}`;
export function AppQrCodes(): ReactNode {
  const { t } = useI18n();
  const [codes, setCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(
      PLATFORMS.map(async (p) => [
        p,
        await QRCode.toDataURL(appLink(p), { margin: 1, width: 160 }),
      ]),
    )
      .then((r) => live && setCodes(Object.fromEntries(r)))
      .catch(() => live && setCodes({}));
    return () => {
      live = false;
    };
  }, []);
  return (
    <li className="space-y-2 rounded-md border border-separator px-3 py-2">
      <span className="block type-small font-medium">{t("console.onb.finish.app")}</span>
      <ul className="flex flex-wrap gap-4">
        {PLATFORMS.map((p) => {
          const name = t(`console.onb.finish.platform.${p}`);
          return (
            <li key={p} className="flex items-center gap-2">
              {codes[p] ? (
                <img
                  alt={t("console.onb.finish.qrAltPlatform", { platform: name })}
                  className="size-20 rounded-sm bg-white p-1"
                  src={codes[p]}
                />
              ) : (
                <QrCode aria-hidden className="size-8 text-muted" />
              )}
              <a className="type-small text-link" href={appLink(p)} rel="noopener" target="_blank">
                {name}
              </a>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
