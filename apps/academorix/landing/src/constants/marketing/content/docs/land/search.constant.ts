/**
 * The website's search (ACA-2482): `/search?q=`, the target of the WebSite SearchAction. One
 * `siteSearch` section holds every word of the page; the route (`app/[locale]/search/page.tsx`)
 * reads the query and draws the pages that match (`src/functions/marketing/search.function.ts`). Kept out of search
 * engines: a result list is a copy of the site's own pages.
 */
import type { AnyDoc, PageDoc } from "../../schema";

const SEARCH: PageDoc = {
  _type: "page",
  _id: "page.search",
  slug: "search",
  path: "/search",
  title: "Search",
  seo: {
    title: "Search",
    description: "Search academorix.com for features, prices, sports, guides and policies.",
    noIndex: true,
  },
  sections: [
    {
      _type: "siteSearch",
      _key: "search",
      anchor: "search",
      title: "Search the website",
      lede: "Find features, prices, sports, guides and policies.",
      form: {
        label: "Search the website",
        placeholder: "For example attendance or swimming",
        button: "Search",
      },
      results: "Search results",
      count: "Pages that match “{query}”: {count}",
      short: "Type at least two letters to search.",
      none: {
        title: "No pages match “{query}”",
        line: "Check the spelling or try another word.",
      },
      home: { label: "Go to the home page", href: "/" },
    },
  ],
};

export const DOCS: AnyDoc[] = [SEARCH];
