import { Fragment } from "react";

import { policyBlocks, type PolicyInline } from "./policy-markup";

/* A policy paragraph as the page draws it: headings, lists, bold and links as elements. */

function Parts({ parts }: { parts: PolicyInline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === "bold" ? (
          <strong key={i}>{p.text}</strong>
        ) : p.kind === "link" ? (
          <span key={i} className="text-link underline">
            {p.text}
          </span>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

export function PolicyBlocks({ text }: { text: string }) {
  return (
    <>
      {policyBlocks(text).map((b, i) =>
        b.kind === "h" ? (
          <h5 key={i} className="type-small font-semibold!">
            <Parts parts={b.parts} />
          </h5>
        ) : b.kind === "ul" ? (
          <ul key={i} className="type-small grid list-disc gap-0.5 ps-5 text-muted">
            {b.items.map((it, k) => (
              <li key={k}>
                <Parts parts={it} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="type-small text-muted">
            <Parts parts={b.parts} />
          </p>
        ),
      )}
    </>
  );
}
