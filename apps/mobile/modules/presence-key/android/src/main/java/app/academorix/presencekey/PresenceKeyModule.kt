package app.academorix.presencekey

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.ProviderException
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * The presence key (ACA-1975): a P-256 key pair in the Android Keystore (StrongBox when the phone
 * has one) whose private half signs only inside a BiometricPrompt that passed with a STRONG
 * biometric, on every use (`setUserAuthenticationRequired`, no validity window). Enrolling a new
 * fingerprint or face retires the key (`setInvalidatedByBiometricEnrollment`), so the phone is
 * bound again. Only the public half and signatures leave the Keystore; nothing biometric reaches
 * this module, which only learns whether the key signed.
 */
class PresenceKeyModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PresenceKey")

    Function("isAvailable") {
      val context = appContext.reactContext ?: return@Function false
      BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG) ==
        BiometricManager.BIOMETRIC_SUCCESS
    }

    AsyncFunction("createKey") {
      deleteKey()
      val pair =
        try {
          generate(strongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
        } catch (e: ProviderException) {
          // No StrongBox on this phone: the Keystore's trusted environment still holds the key.
          generate(strongBox = false)
        }
      mapOf("publicKey" to base64url(pair.public.encoded), "platform" to "android")
    }

    AsyncFunction("publicKey") {
      keyStore().getCertificate(ALIAS)?.publicKey?.encoded?.let { base64url(it) }
    }

    AsyncFunction("sign") { text: String, prompt: String, cancel: String, promise: Promise ->
      val activity = appContext.currentActivity as? FragmentActivity
      if (activity == null) {
        promise.resolve(mapOf("status" to "unavailable"))
        return@AsyncFunction
      }
      val signature: Signature
      try {
        val key = keyStore().getKey(ALIAS, null) as? PrivateKey
        if (key == null) {
          promise.resolve(mapOf("status" to "no_key"))
          return@AsyncFunction
        }
        signature = Signature.getInstance("SHA256withECDSA").apply { initSign(key) }
      } catch (e: KeyPermanentlyInvalidatedException) {
        // A new fingerprint or face was enrolled: the key is gone for good.
        deleteKey()
        promise.resolve(mapOf("status" to "no_key"))
        return@AsyncFunction
      }

      activity.runOnUiThread {
        val callback =
          object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
              try {
                val unlocked = result.cryptoObject?.signature ?: signature
                unlocked.update(text.toByteArray(Charsets.UTF_8))
                promise.resolve(mapOf("status" to "signed", "signature" to base64url(unlocked.sign())))
              } catch (e: Exception) {
                promise.reject("ERR_PRESENCE_SIGN", "The presence key could not sign", e)
              }
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
              val status =
                when (errorCode) {
                  BiometricPrompt.ERROR_USER_CANCELED,
                  BiometricPrompt.ERROR_NEGATIVE_BUTTON,
                  BiometricPrompt.ERROR_CANCELED,
                  BiometricPrompt.ERROR_TIMEOUT -> "cancelled"
                  BiometricPrompt.ERROR_LOCKOUT,
                  BiometricPrompt.ERROR_LOCKOUT_PERMANENT -> "locked_out"
                  BiometricPrompt.ERROR_NO_BIOMETRICS,
                  BiometricPrompt.ERROR_HW_NOT_PRESENT,
                  BiometricPrompt.ERROR_HW_UNAVAILABLE,
                  BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL -> "unavailable"
                  else -> null
                }
              if (status != null) promise.resolve(mapOf("status" to status))
              else promise.reject("ERR_PRESENCE_PROMPT", "Biometric prompt failed ($errorCode)", null)
            }

            // One face or finger not matched: the prompt stays open for another try.
            override fun onAuthenticationFailed() = Unit
          }
        val info =
          BiometricPrompt.PromptInfo.Builder()
            .setTitle(prompt)
            .setNegativeButtonText(cancel)
            .setAllowedAuthenticators(BIOMETRIC_STRONG)
            .setConfirmationRequired(false)
            .build()
        BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
          .authenticate(info, BiometricPrompt.CryptoObject(signature))
      }
    }

    AsyncFunction("deleteKey") { deleteKey() }
  }

  private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  private fun deleteKey() {
    try {
      val store = keyStore()
      if (store.containsAlias(ALIAS)) store.deleteEntry(ALIAS)
    } catch (e: Exception) {
      // Nothing to remove.
    }
  }

  private fun generate(strongBox: Boolean): java.security.KeyPair {
    val spec =
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .setUserAuthenticationRequired(true)
        .setInvalidatedByBiometricEnrollment(true)
        .apply {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
          } else {
            @Suppress("DEPRECATION") setUserAuthenticationValidityDurationSeconds(-1)
          }
          if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setIsStrongBoxBacked(true)
        }
        .build()
    return KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE).run {
      initialize(spec)
      generateKeyPair()
    }
  }

  private fun base64url(bytes: ByteArray): String =
    Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

  companion object {
    private const val KEYSTORE = "AndroidKeyStore"
    private const val ALIAS = "app.academorix.presence-key"
  }
}
