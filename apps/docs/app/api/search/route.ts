import { createFromSource } from "fumadocs-core/search/server";

import { source } from "@/lib/source";

/**
 * The static search index (Fumadocs' built-in search): written once at build, served as a static
 * file and searched in the browser (components/search-dialog.tsx). One multilingual index,
 * filtered by the page's language.
 */
export const revalidate = false;

export const { staticGET: GET } = createFromSource(source);
