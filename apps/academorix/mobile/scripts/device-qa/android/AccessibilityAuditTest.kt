package app.academorix.mobile.deviceqa

import android.content.Intent
import android.os.ParcelFileDescriptor
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import com.google.android.apps.common.testing.accessibility.framework.AccessibilityCheckPreset
import com.google.android.apps.common.testing.accessibility.framework.AccessibilityCheckResult.AccessibilityCheckResultType
import com.google.android.apps.common.testing.accessibility.framework.Parameters
import com.google.android.apps.common.testing.accessibility.framework.uielement.AccessibilityHierarchyAndroid
import com.google.android.apps.common.testing.accessibility.framework.utils.contrast.BitmapImage
import java.util.Locale
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith

/**
 * ACA-75 (CTO decision 26 Nov): the Android half of the automated pass that replaces the
 * device-QA gate. With a persona already signed in (Maestro,
 * __tests__/maestro/device-qa/persona-signed-in.yaml), open the app, visit every bottom tab, screenshot it
 * and run Google's Accessibility Test Framework (the LATEST preset: touch targets, labels, contrast,
 * duplicate descriptions, clickable spans, traversal order …) on the screen.
 *
 * Copied into the prebuilt project only when ACADEMORIX_DEVICE_QA=1 (app.config.ts,
 * withDeviceQaAndroid); a store build never contains it. Run by apps/academorix/mobile/scripts/device-qa-android.sh:
 *   am instrument -w -r -e label <persona> -e class app.academorix.mobile.deviceqa.AccessibilityAuditTest \
 *     app.academorix.mobile.test/androidx.test.runner.AndroidJUnitRunner
 *
 * Findings of type ERROR fail the test unless scripts/device-qa/allow.json (pushed to
 * /data/local/tmp/device-qa/allow.json) parks them behind a Linear issue. Screenshots and the
 * findings report are written to /data/local/tmp/device-qa/ through the shell, which the script pulls.
 */
@RunWith(AndroidJUnit4::class)
class AccessibilityAuditTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val device = UiDevice.getInstance(instrumentation)
  private val context = instrumentation.targetContext
  private val pkg = context.packageName
  private val args = InstrumentationRegistry.getArguments()
  private val label = args.getString("label")?.takeIf { it.isNotBlank() } ?: "device-qa"
  private val settleMs = args.getString("settleMs")?.toLongOrNull() ?: 2_000L

  @Test
  fun everyTabPassesTheAccessibilityChecks() {
    val allow = readAllow()
    val intent =
      context.packageManager.getLaunchIntentForPackage(pkg)
        ?: return fail("no launch intent for $pkg")
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
    device.wait(Until.hasObject(By.pkg(pkg).depth(0)), 30_000)

    // The bottom tab bar appears once the signed-in app has loaded its persona.
    val deadline = System.currentTimeMillis() + 60_000
    while (tabs().isEmpty() && System.currentTimeMillis() < deadline) Thread.sleep(1_000)
    val count = tabs().size
    assertTrue("$label: no bottom tabs after 60 s; is the persona signed in?", count > 0)

    val checks =
      AccessibilityCheckPreset.getAccessibilityHierarchyChecksForPreset(
        AccessibilityCheckPreset.LATEST
      )
    val findings = JSONArray()
    val failures = mutableListOf<String>()
    for (index in 0 until count) {
      val tab = tabs().getOrNull(index) ?: break
      val tabName = tab.contentDescription ?: tab.text ?: "tab ${index + 1}"
      tab.click()
      device.waitForIdle()
      Thread.sleep(settleMs)
      val screen = "$label-${String.format(Locale.ROOT, "%02d", index + 1)}"
      shell("screencap -p /data/local/tmp/device-qa/$screen.png")

      val root = instrumentation.uiAutomation.rootInActiveWindow ?: continue
      val hierarchy = AccessibilityHierarchyAndroid.newBuilder(root, context).build()
      val parameters = Parameters()
      instrumentation.uiAutomation.takeScreenshot()?.let {
        parameters.putScreenCapture(BitmapImage(it))
      }
      for (check in checks) {
        for (result in check.runCheckOnHierarchy(hierarchy, null, parameters)) {
          if (result.type != AccessibilityCheckResultType.ERROR) continue
          val element = result.element
          val finding =
            JSONObject()
              .put("platform", "android")
              .put("persona", label)
              .put("tab", tabName)
              .put("screen", screen)
              .put("check", check.javaClass.simpleName)
              .put("identifier", element?.resourceName ?: "")
              .put("label", element?.contentDescription?.toString() ?: element?.text?.toString() ?: "")
              .put("bounds", element?.boundsInScreen?.toString() ?: "")
              .put("summary", result.getMessage(Locale.ENGLISH).toString())
          val allowedBy = allow.firstOrNull { it.matches(finding) }
          finding.put("allowed", allowedBy?.issue ?: "")
          findings.put(finding)
          Log.i(TAG, finding.toString())
          if (allowedBy == null) {
            failures +=
              "$screen (${finding.getString("tab")}): ${finding.getString("check")} " +
                "${finding.getString("identifier")} ${finding.getString("summary")}"
          }
        }
      }
    }
    writeReport(findings)
    if (failures.isNotEmpty()) {
      fail("$label: ${failures.size} accessibility finding(s)\n" + failures.joinToString("\n"))
    }
  }

  /** The bottom tabs: the lowest row of clickable nodes of the app, left to right. */
  private fun tabs(): List<UiObject2> {
    val height = device.displayHeight
    val bottom =
      device.findObjects(By.pkg(pkg).clickable(true)).filter {
        val r = it.visibleBounds
        r.top > height * 0.8 && r.height() < height * 0.15
      }
    if (bottom.isEmpty()) return emptyList()
    val lowest = bottom.maxOf { it.visibleBounds.centerY() }
    return bottom
      .filter { abs(it.visibleBounds.centerY() - lowest) < 24 }
      .sortedBy { it.visibleBounds.left }
  }

  private data class Allow(val check: String, val element: String, val issue: String) {
    fun matches(finding: JSONObject): Boolean {
      if (check != finding.getString("check")) return false
      if (element == "*") return true
      return finding.getString("identifier").contains(element) ||
        finding.getString("label").contains(element)
    }
  }

  private fun readAllow(): List<Allow> {
    val text = shell("cat /data/local/tmp/device-qa/allow.json").trim()
    if (text.isEmpty()) return emptyList()
    val list = JSONArray(text)
    return (0 until list.length())
      .map { list.getJSONObject(it) }
      .filter { it.optString("platform") == "android" }
      .map { Allow(it.getString("check"), it.getString("element"), it.getString("issue")) }
  }

  /**
   * The report goes through the shell user, which may write /data/local/tmp (the app may not).
   * The command is split on spaces, not run by a shell, so `dd` takes the JSON on its stdin (and,
   * unlike `tee`, echoes nothing back that could fill the pipe while we write).
   */
  private fun writeReport(findings: JSONArray) {
    val pipes =
      instrumentation.uiAutomation.executeShellCommandRw(
        "dd of=/data/local/tmp/device-qa/$label-audit.json"
      )
    ParcelFileDescriptor.AutoCloseOutputStream(pipes[1]).use {
      it.write(findings.toString(2).toByteArray())
    }
    ParcelFileDescriptor.AutoCloseInputStream(pipes[0]).use { it.readBytes() }
  }

  private fun shell(command: String): String {
    val out = instrumentation.uiAutomation.executeShellCommand(command)
    return ParcelFileDescriptor.AutoCloseInputStream(out).use { String(it.readBytes()) }
  }

  private companion object {
    const val TAG = "DeviceQA"
  }
}
