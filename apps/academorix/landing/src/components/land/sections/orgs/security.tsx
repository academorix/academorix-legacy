/**
 * "Security and residency" (`entSecurity`, anchor `security`, the ledger `data-residency`;
 * LandEnterprise v2 P2 / PhoneP3): words and points beside the residency ledger (what is kept
 * where, in a card with its column heads), then two cards: what never rolls up to the organization,
 * and where certification stands. The hosting country's flag comes from the registry in code.
 */
import { Clock, Xmark } from "@gravity-ui/icons";
import { defaultDataRegion } from "@/src/functions/marketing/residency.function";

import { Checks, More } from "#components/land/kit/base";
import type { EntSecuritySection } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { EntFlag, EntLabel, EntSec } from "./parts";

export function EntSecurity({ section }: SectionProps<EntSecuritySection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  // The flag of where the data is hosted today (Qatar), not of the region's planned home (ACA-2342).
  const region = defaultDataRegion();
  const country = region.hosting?.country ?? region.country;
  return (
    <EntSec id={id} labelledBy={headingId} raised>
      <div className="en-sec-g">
        <div className="en-head en-sec-words">
          <EntLabel label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.lede ? <p className="en-lead">{section.lede}</p> : null}
          <Checks items={section.checks} />
          {section.links.length ? (
            <div className="en-links">
              {section.links.map((l) => (
                <More key={l.href} href={l.href} track={`enterprise.security.${l.href}`}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : null}
        </div>
        <div className="en-ledger en-cardbox" id={section.ledgerAnchor}>
          <div aria-hidden="true" className="en-ledger-h">
            <span>{section.ledgerHead.what}</span>
            <span className="en-ledger-w">{section.ledgerHead.where}</span>
          </div>
          <dl aria-label={section.ledgerLabel} className="en-ledger-l">
            {section.ledger.map((row) => (
              <div key={row.title} className="en-led">
                <dt>
                  <b>{row.title}</b>
                  <small>{row.body}</small>
                </dt>
                <dd className="en-where">
                  <span className="en-where-t">
                    {row.flag ? <EntFlag country={country} /> : null}
                    <b>{row.where}</b>
                  </span>
                  {row.whereNote ? <span className="en-where-n">{row.whereNote}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <div className="en-pair">
        <div className="en-box en-cardbox">
          <div className="en-box-h">
            <h3 className="ld-h3">{section.never.title}</h3>
            {section.never.note ? (
              <span className="ld-small text-muted">{section.never.note}</span>
            ) : null}
          </div>
          <ul className="en-never">
            {section.never.items.map((item) => (
              <li key={item}>
                <Xmark aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="en-box en-cardbox en-cert">
          <div className="en-box-h">
            <h3 className="ld-h3">{section.cert.title}</h3>
            <span className="ld-st">
              <Clock aria-hidden="true" />
              {section.cert.chip}
            </span>
          </div>
          {section.cert.paragraphs.map((p) => (
            <p key={p} className="ld-small text-muted">
              {p}
            </p>
          ))}
        </div>
      </div>
    </EntSec>
  );
}
