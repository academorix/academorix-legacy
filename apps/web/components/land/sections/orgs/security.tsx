/**
 * "Security and residency" (`entSecurity`, LandEnterpriseP2 / PhoneP2–P3): the words and points
 * beside the residency ledger (what is kept where), then what never rolls up to the organization and
 * where certification stands. The data region's flag comes from the registry in code. The trust
 * wording is being rewritten by the design lane; every word is in the content document.
 */
import { Clock, Xmark } from "@gravity-ui/icons";
import { defaultDataRegion } from "@academorix/domain";

import { Checks, More } from "../../kit/base";
import type { EntSecuritySection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { EntFlag, EntLabel, EntSec } from "./parts";

export function EntSecurity({ section }: SectionProps<EntSecuritySection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const country = defaultDataRegion().country;
  return (
    <EntSec id={id} labelledBy={headingId}>
      <div className="en-sec-top">
        <div className="en-head en-sec-words">
          <EntLabel label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.lede ? <p className="ld-lead en-lead">{section.lede}</p> : null}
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
        <dl aria-label={section.ledgerLabel} className="en-ledger">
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
      <div className="en-sec-bottom">
        <div className="en-never-box">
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
        <div className="en-cert">
          <div className="en-box-h en-box-h-sp">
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
