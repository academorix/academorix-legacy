import type { NavPhoneFooter, SiteSettingsDoc } from "@/src/constants/marketing/content";

import { FootItem } from "./footer";

/**
 * The More page (`/more`, ACA-2360): every footer link in the phone footer's seven groups (Product,
 * Scale, Solutions, Sports, Resources, Company, Trust). Each group is an anchor (`/more#product`), where the phone footer's
 * "All <group>" link lands. A new page reaches the phone footer only by replacing one of its six
 * links; until then it is listed here, with its desktop column. Words from the navigation.
 */
export function MorePage({ more, settings }: { more: NavPhoneFooter; settings: SiteSettingsDoc }) {
  return (
    <section aria-labelledby="more-title" className="ld-sec lk-more">
      <div className="ld-wrap">
        <header className="ld-head">
          <h1 className="ld-h1" id="more-title">
            {more.page.title}
          </h1>
          <p className="ld-lead text-muted">{more.page.description}</p>
        </header>
        <div className="lk-more-grid">
          {more.groups.map((g) => (
            <section
              key={g.key}
              aria-labelledby={`more-${g.key}-title`}
              className="lk-more-group"
              id={g.key}
            >
              <h2 className="ld-label" id={`more-${g.key}-title`}>
                {g.heading}
              </h2>
              <ul>
                {g.more.map((l) => (
                  <li key={l.href + l.title}>
                    <FootItem item={l} settings={settings} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
