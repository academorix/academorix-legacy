package app.academorix.subjectlift

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

/**
 * Lifts the subject out of a photo on device (ML Kit Subject Segmentation), mirroring the iOS
 * module: resolves a `file://` PNG of the subject on transparency, or null when none is found.
 * Nothing is uploaded.
 */
class SubjectLiftModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SubjectLift")

    Function("isAvailable") { true }

    AsyncFunction("liftSubject") { uri: String, promise: Promise ->
      try {
        val path = Uri.parse(uri).path ?: throw IllegalArgumentException("unreadable")
        val source = BitmapFactory.decodeFile(path) ?: throw IllegalArgumentException("unreadable")
        val options = SubjectSegmenterOptions.Builder().enableForegroundBitmap().build()
        SubjectSegmentation.getClient(options)
          .process(InputImage.fromBitmap(source, 0))
          .addOnSuccessListener { result ->
            val cutout: Bitmap? = result.foregroundBitmap
            if (cutout == null) {
              promise.resolve(null)
              return@addOnSuccessListener
            }
            val out = File(path.substringBeforeLast('.') + ".cutout.png")
            FileOutputStream(out).use { cutout.compress(Bitmap.CompressFormat.PNG, 100, it) }
            promise.resolve(Uri.fromFile(out).toString())
          }
          .addOnFailureListener { promise.resolve(null) }
      } catch (e: Exception) {
        promise.reject("ERR_UNREADABLE", "The photo couldn't be read", e)
      }
    }
  }
}
