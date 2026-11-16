import { isApiError, type ApiError } from "@academorix/oversight-api";

/*
 * The server refuses free text that holds a person (`invalid_argument`, reason `person_in_text`,
 * named on the field). Every screen with a field an official or an academy writes in its own words
 * answers that refusal at the field with `oversight.person.refused`, not with a generic error.
 */
export function isPersonRefusal(error: unknown): error is ApiError {
  return isApiError(error, "invalid_argument") && error.reason === "person_in_text";
}
