/** A non-2xx response from the Footbar API. */
export class FootbarHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Seconds from `Retry-After`, when present (429 / 503). */
    readonly retryAfterS: number | null = null,
  ) {
    super(message);
    this.name = "FootbarHttpError";
  }
}

/** An OAuth error from `/oauth/token/` (`invalid_grant`, `invalid_client`, …). */
export class FootbarOAuthError extends Error {
  constructor(
    readonly error: string,
    message: string,
  ) {
    super(message);
    this.name = "FootbarOAuthError";
  }
}

/**
 * The refresh token was rejected (`invalid_grant`): expired, revoked, already
 * used or the player removed the app. The connection is now `needs_reconnect`.
 */
export class FootbarReconnectRequired extends Error {
  constructor(readonly connectionId: string) {
    super("Footbar needs to be reconnected");
    this.name = "FootbarReconnectRequired";
  }
}

/** A response body that doesn't match the schema we rely on. */
export class FootbarParseError extends Error {
  constructor(
    readonly what: string,
    readonly issues: readonly string[],
  ) {
    super(`Unexpected Footbar ${what}: ${issues.slice(0, 3).join("; ")}`);
    this.name = "FootbarParseError";
  }
}
