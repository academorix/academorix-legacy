/**
 * A plan's price as the cards print it (PAGE-TYPES 22 and 25): the figure large, in the display
 * face, 900 italic, tabular, rolling once as it comes into view (Arabic upright, Latin digits);
 * the words around it ("from", "a month") are the page's own, from its document, and each part is
 * its own run so the price never reads out of order: «ابتداءً من SAR 3,299.00 شهرياً».
 */
import { Roll } from "#components/land/kit/motion";

export function PriceLine({
  price,
  from,
  perMonth,
  as: Tag = "p",
  roll = true,
}: {
  /** The formatted price ("AED 249.00"), from the price formatter. */
  price: string;
  /** Before a price agreed with the academy ("from"); a word of the page's language. */
  from?: string;
  /** After the price ("a month"); a word of the page's language. */
  perMonth?: string;
  as?: "p" | "span";
  /** `false` where the figure changes while the visitor looks (a live estimate). */
  roll?: boolean;
}) {
  return (
    <Tag className="ld-price">
      {from ? <span className="ld-price-w">{from}</span> : null}
      <b className="ld-price-fig">
        <bdi dir="ltr">{roll && /\d/.test(price) ? <Roll value={price} /> : price}</bdi>
      </b>
      {perMonth ? <span className="ld-price-w">{perMonth}</span> : null}
    </Tag>
  );
}
