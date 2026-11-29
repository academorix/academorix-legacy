/**
 * Money inside a line of words, isolated so it never reads out of order in a right-to-left line
 * (PAGE-TYPES 25: «ابتداءً من SAR 3,299.00 شهرياً»). The currency code stays and the digits are Latin
 * on every language, so an amount is always one left-to-right run: `<bdi dir="ltr">` isolates it
 * from the words around it and the words keep the page's direction.
 */
import { Fragment, type ReactNode } from "react";

/** A currency code and its amount: "AED 249.00", "KWD 21.000", "USD 1,099.00". */
const AMOUNT = /[A-Z]{3}\s\d[\d,]*(?:\.\d+)?/g;

/** A string with every money amount in it isolated; a string with none comes back as it is. */
export function Amounts({ text }: { text: string }): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(AMOUNT)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <bdi key={at} dir="ltr">
        {m[0]}
      </bdi>,
    );
    last = at + m[0].length;
  }
  if (!parts.length) return text;
  if (last < text.length) parts.push(text.slice(last));
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </>
  );
}
