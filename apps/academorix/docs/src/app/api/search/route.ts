import { createFromSource } from "fumadocs-core/search/server";

import { source } from "@/src/functions/source.function";

/**
 * The static search index (Fumadocs' built-in search): written once at build, served as a static
 * file and searched in the browser (src/components/search-dialog/search-dialog.tsx). One multilingual
 * index, filtered by the page's language. Each page carries its product as its tag (`buildIndex`), so
 * the dialog's product filter (Fumadocs `TagsList`) narrows the results in the browser too.
 */
export const revalidate = false;

export const { staticGET: GET } = createFromSource(source, {
  buildIndex: (page) => ({
    id: page.url,
    url: page.url,
    title: page.data.title,
    description: page.data.description,
    structuredData: page.data.structuredData,
    tag: page.data.product,
  }),
});
