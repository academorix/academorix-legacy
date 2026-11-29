import {
  fakePortraitProvider,
  isAllowedPortraitProvider,
  type PortraitProvider,
} from "@academorix/domain";

import { coded } from "../../../../../../lib/errors";

/*
 * The provider registry. The allow-list is a code constant in `@academorix/domain`
 * (`PORTRAIT_PROVIDER_ALLOW`, today only "fake": no network, no likeness). A real provider is added
 * there, with its own `secret()`, only after the Media day privacy assessment is signed and UAE
 * processing is settled; a settings row for the list is a later row (MD-8 / MD-12). Any name outside
 * the list is refused with `mediaday_provider_not_allowed`, so a stored `provider` value can never
 * start a call to something nobody approved.
 */

let fake: (PortraitProvider & { removed: string[] }) | null = null;
let override: PortraitProvider | null = null;

/** The provider for `name`; refuses every name that is not on the allow-list. */
export function portraitProvider(name: string): PortraitProvider {
  if (!isAllowedPortraitProvider(name))
    throw coded.failedPrecondition(
      "mediaday_provider_not_allowed",
      "That portrait provider is not allowed",
    );
  return override ?? (fake ??= fakePortraitProvider());
}

/** Tests swap the (allowed) provider for a failing or counting one; `null` puts the fake back. */
export const _setPortraitProvider = (p: PortraitProvider | null): void => {
  override = p;
};
