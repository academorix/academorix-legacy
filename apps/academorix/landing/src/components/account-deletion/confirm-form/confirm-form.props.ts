/**
 * The props of `ConfirmDeletion` (`confirm-form.tsx`), the one step of `/delete-account#token=…`
 * (ACA-2557): the words it shows, in one language, and where its two ways out go.
 */

/** Every word the confirm step shows, in one language. */
export interface ConfirmDeletionLabels {
  intro: string;
  kept: string;
  confirm: string;
  deleting: string;
  keep: string;
  doneTitle: string;
  doneBody: string;
  ownerTitle: string;
  ownerBody: string;
  operatorTitle: string;
  operatorBody: string;
  goneTitle: string;
  goneBody: string;
  limitedTitle: string;
  limitedBody: string;
  errorTitle: string;
  errorBody: string;
  newLink: string;
  retry: string;
}

/** What `ConfirmDeletion` takes. */
export interface ConfirmDeletionProps {
  /**
   * The link's token. ACA-2952: null on the fragment form (`/delete-account#token=…`), whose token
   * the server never sees: it is read here, in the browser, and taken out of the address bar.
   */
  token: string | null;
  labels: ConfirmDeletionLabels;
  /** Where "Keep my account" goes (the home page in this language). */
  home: string;
  /** The delete-account page's form, for a new link. */
  requestPage: string;
}
