/**
 * The types of `deleteAccountRoute` (`confirm-route.tsx`), the `/delete-account` page (ACA-2557,
 * ACA-2952): its words per language and the route's params.
 */
import type { ConfirmDeletionLabels } from "../confirm-form";

/** The page's words in one language, with the confirm step's. */
export interface DeleteAccountLabels {
  eyebrow: string;
  title: string;
  metaBody: string;
  form: ConfirmDeletionLabels;
}

/** The route's params: the language, and an older link's token in the path. */
export interface DeleteAccountRouteParams {
  params: Promise<{ locale: string; token?: string }>;
}
