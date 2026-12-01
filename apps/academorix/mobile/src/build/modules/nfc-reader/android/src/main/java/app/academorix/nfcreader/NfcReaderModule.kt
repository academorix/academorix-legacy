package app.academorix.nfcreader

import android.nfc.NfcAdapter
import android.nfc.Tag
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the UID of one NFC band / card with the platform NfcAdapter in reader mode (while the
 * gate screen waits). Only the identifier is read — NDEF is skipped, the tag is never written.
 */
class NfcReaderModule : Module() {
  private var pending: Promise? = null

  private val adapter: NfcAdapter?
    get() = appContext.reactContext?.let { NfcAdapter.getDefaultAdapter(it) }

  override fun definition() = ModuleDefinition {
    Name("NfcReader")

    Function("isAvailable") { adapter?.isEnabled == true }

    AsyncFunction("readTagUid") { _: String, promise: Promise ->
      val nfc = adapter
      val activity = appContext.currentActivity
      if (nfc == null || !nfc.isEnabled || activity == null) {
        promise.reject("ERR_NFC_UNAVAILABLE", "NFC is off or not on this phone", null)
        return@AsyncFunction
      }
      // One read at a time: a new request ends the previous one as cancelled.
      pending?.resolve(null)
      pending = promise
      val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
        NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V or
        NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK
      activity.runOnUiThread {
        nfc.enableReaderMode(activity, { tag: Tag ->
          val uid = tag.id?.joinToString("") { "%02X".format(it) }
          stop()
          pending?.resolve(if (uid.isNullOrEmpty()) null else uid)
          pending = null
        }, flags, null)
      }
    }

    AsyncFunction("cancel") {
      stop()
      pending?.resolve(null)
      pending = null
    }

    OnActivityEntersBackground {
      stop()
      pending?.resolve(null)
      pending = null
    }
  }

  private fun stop() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread { adapter?.disableReaderMode(activity) }
  }
}
