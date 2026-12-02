import { ApiError } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  CONNECTOR_TOKEN_ALREADY_SHOWN,
  isConnectorTokenAlreadyShown,
} from "../connector-errors.function";

const withCode = (code: string | undefined) => {
  const e = new ApiError("failed_precondition", "words that must not matter") as ApiError & {
    errorCode?: string;
  };
  if (code !== undefined) e.errorCode = code;
  return e;
};

describe("isConnectorTokenAlreadyShown", () => {
  it("is true for the server's stable code, whatever the words say", () => {
    expect(isConnectorTokenAlreadyShown(withCode(CONNECTOR_TOKEN_ALREADY_SHOWN))).toBe(true);
  });
  it("is false for another code, for none, and for things that are not API errors", () => {
    expect(isConnectorTokenAlreadyShown(withCode("assistant_connector_not_found"))).toBe(false);
    expect(isConnectorTokenAlreadyShown(withCode(undefined))).toBe(false);
    expect(isConnectorTokenAlreadyShown(new Error(CONNECTOR_TOKEN_ALREADY_SHOWN))).toBe(false);
    expect(isConnectorTokenAlreadyShown(null)).toBe(false);
  });
});
