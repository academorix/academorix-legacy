import { createFromSource } from "fumadocs-core/search/server";

import { source } from "@/src/functions/source.function";

/**
 * The static search index (Fumadocs' built-in search): written once at build, served as a static
 * file and searched in the browser (src/components/search-dialog/search-dialog.tsx). One multilingual index,
 * filtered by the page's language.
 */
export const revalidate = false;

export const { staticGET: GET } = createFromSource(source);
