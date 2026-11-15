/**
 * SCRATCH PAGE, delete before release: a lab that shows every live product screen
 * (components/land/kit/live-shot) next to its picture, at three widths, on a light and a dark
 * band, so the generated markup and styles/land/live-shots.css can be checked by eye and by
 * scripts. Not linked from anywhere and never indexed.
 */
import type { Metadata } from "next";

import { LiveShot } from "@/components/land/kit/live-shot";
import { LIVE_SHOTS } from "@/lib/marketing/live-shots";

export const metadata: Metadata = {
  title: "Live frames lab",
  robots: { index: false, follow: false },
};

const WIDTHS = [320, 640, 1100] as const;

export default async function LiveLabPage({
  searchParams,
}: {
  searchParams: Promise<{ only?: string; native?: string }>;
}) {
  const { only, native } = await searchParams;
  const names = Object.keys(LIVE_SHOTS)
    .filter((n) => !only || n.startsWith(only))
    .sort();
  const shots = await Promise.all(
    names.map(async (name) => ({ name, data: (await LIVE_SHOTS[name]()).default })),
  );
  return (
    <div className="flex flex-col gap-12 px-4 py-12">
      <h1 className="type-h1">Live frames lab ({names.length})</h1>
      {shots.map(({ name, data }) => (
        <section className="flex flex-col gap-6" data-lab-shot={name} key={name}>
          <h2 className="type-h3">
            {name} · {data.viewW}×{data.viewH} · {data.theme ?? "follows the page"} · {data.dir}
          </h2>
          {native ? (
            // The screen at its board size (scale 1): what the comparison scripts measure.
            <div data-lab-native style={{ inlineSize: `${data.viewW}px` }}>
              <LiveShot name={name} />
            </div>
          ) : null}
          {(["light", "dark"] as const).map((band) => (
            <div
              className={`${band} flex flex-wrap items-start gap-6 rounded-[16px] bg-background p-6 text-foreground`}
              data-lab-band={band}
              key={band}
            >
              {WIDTHS.map((w) => (
                <div
                  className="overflow-clip rounded-[12px] shadow-[0_0_0_1px_var(--border)]"
                  data-lab-width={w}
                  key={w}
                  style={{ inlineSize: `${w}px`, maxInlineSize: "100%" }}
                >
                  <LiveShot name={name} />
                </div>
              ))}
              {band === "light" ? (
                <div
                  className="overflow-clip rounded-[12px] shadow-[0_0_0_1px_var(--border)]"
                  data-lab-picture
                  style={{ inlineSize: "640px", maxInlineSize: "100%" }}
                >
                  {/* the picture it replaces, for comparison */}
                  <img alt="" className="block h-auto w-full" src={`/shots/${name}.webp`} />
                </div>
              ) : null}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
