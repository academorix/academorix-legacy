# wallet

Apple Wallet and Google Wallet passes (membership, staff ID, shop loyalty) (row 2.21, ADR 0023). The QR is an opaque,
revocable token; only its SHA-256 is stored.

| Endpoint | |
| --- | --- |
| `POST /wallet/passes` | issue a pass for me or my child: token (once), signed .pkpass (base64), Google save link; revokes the previous one |
| `POST /wallet/passes/own` | issue my own staff ID (staff only) or shop loyalty card; revokes my previous one of that kind |
| `GET /wallet/passes` | my passes (no token) |
| `PUT /wallet/passes/:id/revoke` | holder, or owner / admin; idempotent |
| `POST /internal/wallet/resolve` | internal: scanned token → pass + subject in the caller's academy; else `not_found` |

Not built yet: revocation push to the wallet apps (PassKit web service, Google object PATCH),
reservation passes, the front-desk scanner calling `resolvePass`, the "Add to Wallet" buttons in
mobile and console (the client contract and hooks are in: `@academorix/api` `walletPasses` /
`issueWalletPass` / `revokeWalletPass`, `useWalletPasses` / `useIssueWalletPass` / `useRevokeWalletPass`).

Owner: create the Pass Type ID and the Google Wallet issuer account, then set
`AppleWalletPassTypeId`, `AppleWalletTeamId`, `AppleWalletCertificate`, `AppleWalletPrivateKey`,
`AppleWalletWwdrCertificate`, `GoogleWalletIssuerId`, `GoogleWalletServiceAccountEmail`,
`GoogleWalletPrivateKey` per environment.
