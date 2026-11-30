// Academorix file contract:
// Purpose: ReaderEvents, the listeners the module hands Stripe Terminal for the terminal, Bluetooth readers and Tap to
//          Pay; it keeps nothing and lets the SDK's defaults handle updates and prompts (updates install on connect,
//          prompts show on the reader or the system screen).
// Boundary: forwards nothing to JavaScript; no card data. Not certified on a device.
// Runtime: android
// Governing contract: ACA-2792 wave h5; ADR 0052 (copied from Stackra native-card-terminal `ReaderEvents.kt`, see NOTICE).
package app.academorix.cardterminal

import com.stripe.stripeterminal.external.callable.MobileReaderListener
import com.stripe.stripeterminal.external.callable.TapToPayReaderListener
import com.stripe.stripeterminal.external.callable.TerminalListener

object ReaderEvents : TerminalListener, MobileReaderListener, TapToPayReaderListener
