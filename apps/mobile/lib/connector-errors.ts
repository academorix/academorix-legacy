import { stableErrorCode } from "@academorix/api";

/*
 * Connecting an outside assistant (AI-D17): the server shows a connector token once. When the
 * same "Allow" is sent again (a retry, a second tap, a replayed request) the grant already
 * exists and the token cannot be shown a second time: the server answers `already_exists` with the
 * stable code below. That is not a failure to save: the person has to remove the connection and
 * connect again, so the sheet says so and opens Connected apps instead of a red "could not save".
 */
export const CONNECTOR_TOKEN_ALREADY_SHOWN = "assistant_connector_token_already_shown";

/** True for exactly that answer (read from the error's stable code, never from its words). */
export function isConnectorTokenAlreadyShown(e: unknown): boolean {
  return stableErrorCode(e) === CONNECTOR_TOKEN_ALREADY_SHOWN;
}
