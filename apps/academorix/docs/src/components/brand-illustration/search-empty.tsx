import type { ChromeCopy } from "@/src/functions/chrome-copy";
import { noResultWords, type SearchTag } from "@/src/functions/search-filter";
import { SUPPORT_URL } from "@/src/functions/site.function";

import { LineIcon } from "./line-icons";

/**
 * "Nothing matches" in the search dialog and on the `/search` page (Help canvas v3 HelpSearch §3,
 * ACA-2692). With one product chosen it names the product, says the search was narrowed to it and
 * offers "Search all products", which clears the filter; "Contact support" goes to the support
 * request page, as the header's does. No "Ask the Assistant" here: the header's deep link is the
 * help centre's only way to the Assistant (CTO 29 Nov, Item 5).
 */
export function SearchEmpty({
  words,
  contact,
  q,
  product,
  onSearchAll,
}: {
  words: ChromeCopy["search"];
  /** "Contact support" in the reader's language (lib/shell-copy.ts `header.contact`). */
  contact: string;
  q: string;
  product: SearchTag | undefined;
  onSearchAll: () => void;
}) {
  const { title, hint } = noResultWords(words, q, product);
  return (
    <div className="help-search-empty" role="status">
      <span aria-hidden className="help-search-empty-tile">
        <LineIcon name="search" />
      </span>
      <p className="help-search-empty-title">{title}</p>
      <p className="help-search-empty-hint">{hint}</p>
      <div className="help-search-empty-actions">
        {product ? (
          <button className="help-button" type="button" onClick={onSearchAll}>
            <LineIcon name="grid" />
            {words.searchAll}
          </button>
        ) : null}
        <a className="help-search-empty-link" href={SUPPORT_URL}>
          <LineIcon name="send" />
          {contact}
        </a>
      </div>
    </div>
  );
}
