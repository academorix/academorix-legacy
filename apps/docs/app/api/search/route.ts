// Academorix file contract:
// Purpose: route, part of this unit.
// Boundary: what route declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { createFromSource } from "fumadocs-core/search/server";

import { source } from "@/src/modules/articles/functions/source.function";

/**
 * The static search index (Fumadocs' built-in search): written once at build, served as a static
 * file and searched in the browser (components/search-dialog.tsx). One multilingual index,
 * filtered by the page's language.
 */
export const revalidate = false;

export const { staticGET: GET } = createFromSource(source);
