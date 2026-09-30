{
  "$schema": "https://encore.dev/schemas/appfile.schema.json",
  "id": "academorix-backend-xff2",
  "lang": "typescript",
  "global_cors": {
    "allow_headers": ["Idempotency-Key", "X-Scope-Path", "X-Request-Id"],
    "expose_headers": ["X-Request-Id", "set-auth-token"],
    "allow_origins_with_credentials": [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:3200",
      "http://localhost:3000",
      "https://app.academorix.com",
      "https://academorix.app",
      "https://*.academorix.app"
    ]
  }
}
