{
  "$schema": "https://encore.dev/schemas/appfile.schema.json",
  "id": "academorix-xt52",
  "lang": "typescript",
  "global_cors": {
    "allow_headers": ["Idempotency-Key", "X-Scope-Path", "X-Request-Id", "If-None-Match", "X-Tenant-Hint", "X-Document-Open-Note"],
    "expose_headers": ["X-Request-Id", "set-auth-token", "ETag", "Retry-After"],
    "allow_origins_with_credentials": [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:3200",
      "http://localhost:4200",
      "http://localhost:4201",
      "http://localhost:3000",
      "https://console.academorix.com",
      "https://staging.console.academorix.com",
      "https://app.academorix.com",
      "https://auth.academorix.com",
      "https://academorix.com",
      "https://staging.academorix.com",
      "https://academorix.app",
      "https://*.academorix.app",
      "https://*.academorix.com",
      "https://*.console.academorix.com",
      "https://*.staging.console.academorix.com",
      "https://academorix.online",
      "https://www.academorix.online",
      "https://app.academorix.online",
      "https://auth.academorix.online",
      "https://console.academorix.online",
      "https://ops.academorix.online",
      "https://help.academorix.online",
      "https://elite.academorix.online",
      "https://ace.academorix.online"
    ]
  }
}
