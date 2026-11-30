// Academorix file contract:
// Purpose: `VendorDrawer`, what one drawer port family's pass-through does: read the raw status of the printer that
//          drives the drawer, and pulse the drawer port, each a direct call to the vendor SDK.
// Boundary: an interface only. An implementation maps nothing: the status is the SDK's own number (the TypeScript
//           driver reads it through the family's ready codes) and an SDK failure is thrown so the module rejects.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer `VendorDrawer.kt`, see NOTICE).
package app.academorix.cashdrawer

import android.content.Context

/** One family's drawer port, passed through. */
interface VendorDrawer {
  /** The status of the printer that drives the drawer, exactly as the SDK returns it. */
  suspend fun status(context: Context): Int

  /** Pulses the drawer port. */
  suspend fun open(context: Context)
}
