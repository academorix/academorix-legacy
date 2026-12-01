// Academorix file contract:
// Purpose: the Sunmi family of the `DeskCashDrawer` module: a pass-through to the Sunmi printer service
//          (`woyou.aidlservice.jiuiv5`, bound through Sunmi's printer library) for the drawer on a Sunmi terminal's
//          drawer port.
// Boundary: compiled only when the config plugin links `sunmi` (com.sunmi:printerlibrary, Maven Central, pinned).
//           `updatePrinterState()` for the status of the printer that drives the drawer, `openDrawer()` for the pulse.
//           The service is bound once and kept. Not certified, not compiled in this repository's CI.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer `SunmiDrawer.kt`, see NOTICE).
package app.academorix.cashdrawer

import android.content.Context
import com.sunmi.peripheral.printer.InnerPrinterCallback
import com.sunmi.peripheral.printer.InnerPrinterManager
import com.sunmi.peripheral.printer.SunmiPrinterService
import kotlinx.coroutines.CompletableDeferred

/** The Sunmi drawer port, passed through. */
class SunmiDrawer : VendorDrawer {
  /** The bound service, once bound. */
  private var service: CompletableDeferred<SunmiPrinterService>? = null

  override suspend fun status(context: Context): Int = bound(context).updatePrinterState()

  override suspend fun open(context: Context) = bound(context).openDrawer(null)

  /** The printer service, bound on first use; a failed bind throws. */
  private suspend fun bound(context: Context): SunmiPrinterService {
    val pending = synchronized(this) {
      service ?: CompletableDeferred<SunmiPrinterService>().also { deferred ->
        service = deferred
        val callback = object : InnerPrinterCallback() {
          override fun onConnected(connected: SunmiPrinterService) {
            deferred.complete(connected)
          }

          override fun onDisconnected() {
            synchronized(this@SunmiDrawer) { service = null }
          }
        }
        if (!InnerPrinterManager.getInstance().bindService(context, callback)) {
          service = null
          deferred.completeExceptionally(IllegalStateException("The Sunmi printer service is not on this device"))
        }
      }
    }
    return pending.await()
  }
}
