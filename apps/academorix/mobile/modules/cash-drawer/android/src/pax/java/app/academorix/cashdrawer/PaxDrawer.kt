// Academorix file contract:
// Purpose: the PAX family of the `DeskCashDrawer` module: a pass-through to PAX's NeptuneLite API (`IDAL`) for the
//          drawer on a PAX terminal's drawer port.
// Boundary: compiled only when the config plugin links `pax` (the SDK from PAX's portal, under PAX's terms, an owner
//           step). `IPrinter.getStatus()` for the status of the printer that drives the drawer, the cash drawer's
//           `open()` for the pulse; a non-zero answer from `open` throws. Not certified, not compiled in this
//           repository's CI.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer `PaxDrawer.kt`, see NOTICE).
package app.academorix.cashdrawer

import android.content.Context
import com.pax.dal.IDAL
import com.pax.neptunelite.api.NeptuneLiteUser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The PAX drawer port, passed through. */
class PaxDrawer : VendorDrawer {
  override suspend fun status(context: Context): Int =
    withContext(Dispatchers.IO) { dal(context).printer.status }

  override suspend fun open(context: Context) =
    withContext(Dispatchers.IO) {
      val code = dal(context).cashDrawer.open()
      if (code != 0) throw IllegalStateException("PAX cash drawer answered $code")
    }

  /** The terminal's device abstraction layer. */
  private fun dal(context: Context): IDAL = NeptuneLiteUser.getInstance().getDal(context)
}
