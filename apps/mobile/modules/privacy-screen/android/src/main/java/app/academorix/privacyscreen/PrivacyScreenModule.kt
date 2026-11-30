package app.academorix.privacyscreen

import android.os.Build
import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Hides the app's content in the recent-apps screen while a medical, pickup, safeguarding or
 * incident screen is open, or on every screen when the biometric lock is on (spec 050
 * Requirement 17.2). The JS privacy cover can't do it on Android: the recents snapshot is taken
 * before JS hears that the app left the foreground.
 *
 * Android 13+ (API 33): `setRecentsScreenshotEnabled(false)` blanks the recents card and leaves
 * screenshots alone. Older Android has only `FLAG_SECURE`, which also blocks screenshots and
 * screen recordings of the window while it is set.
 */
class PrivacyScreenModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PrivacyScreen")

    AsyncFunction("setHiddenInRecents") { hidden: Boolean, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      activity.runOnUiThread {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          activity.setRecentsScreenshotEnabled(!hidden)
        } else if (hidden) {
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        promise.resolve(true)
      }
    }
  }
}
