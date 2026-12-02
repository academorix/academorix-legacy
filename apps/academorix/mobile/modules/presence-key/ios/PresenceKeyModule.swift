import CryptoKit
import ExpoModulesCore
import LocalAuthentication
import Security

/// The presence key (ACA-1975): a P-256 key pair made in the Secure Enclave whose private half
/// signs only after the phone's CURRENT Face ID / Touch ID set passes, on every use
/// (`.privateKeyUsage` + `.biometryCurrentSet`, no passcode fallback). Enrolling a new face or
/// finger retires the key, so the phone is bound again. Only the public half and signatures ever
/// leave the chip; nothing biometric reaches this module, which only learns whether the key signed.
public class PresenceKeyModule: Module {
  static let tag = Data("app.academorix.presence-key".utf8)

  public func definition() -> ModuleDefinition {
    Name("PresenceKey")

    Function("isAvailable") { () -> Bool in
      guard SecureEnclave.isAvailable else { return false }
      var error: NSError?
      return LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
    }

    AsyncFunction("createKey") { () -> [String: String] in
      Self.deleteKey()
      guard
        let access = SecAccessControlCreateWithFlags(
          kCFAllocatorDefault,
          kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
          [.privateKeyUsage, .biometryCurrentSet],
          nil
        )
      else { throw PresenceKeyException("access control") }
      let attributes: [String: Any] = [
        kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
        kSecAttrKeySizeInBits as String: 256,
        kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
        kSecPrivateKeyAttrs as String: [
          kSecAttrIsPermanent as String: true,
          kSecAttrApplicationTag as String: Self.tag,
          kSecAttrAccessControl as String: access,
        ] as [String: Any],
      ]
      var error: Unmanaged<CFError>?
      guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
        let reason = error.map { ($0.takeRetainedValue() as Error).localizedDescription } ?? "unknown"
        throw PresenceKeyException("create: \(reason)")
      }
      return ["publicKey": try Self.publicKey(of: key), "platform": "ios"]
    }

    AsyncFunction("publicKey") { () -> String? in
      guard let key = try Self.findKey(context: nil) else { return nil }
      return try Self.publicKey(of: key)
    }

    AsyncFunction("sign") { (text: String, prompt: String, cancel: String) -> [String: String] in
      let context = LAContext()
      context.localizedReason = prompt
      context.localizedCancelTitle = cancel
      // Biometrics only: the key can't be used with the passcode, so don't offer it.
      context.localizedFallbackTitle = ""
      guard let key = try Self.findKey(context: context) else { return ["status": "no_key"] }
      var error: Unmanaged<CFError>?
      // Blocks this (background) queue while the system Face ID sheet is up.
      guard
        let signature = SecKeyCreateSignature(
          key, .ecdsaSignatureMessageX962SHA256, Data(text.utf8) as CFData, &error
        ) as Data?
      else {
        let failure = error.map { $0.takeRetainedValue() as Error }
        if let status = Self.status(for: failure) { return ["status": status] }
        throw PresenceKeyException("sign: \(failure?.localizedDescription ?? "unknown")")
      }
      return ["status": "signed", "signature": Self.base64url(signature)]
    }

    AsyncFunction("deleteKey") { () in
      Self.deleteKey()
    }
  }

  static func findKey(context: LAContext?) throws -> SecKey? {
    var query: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrKeyClass as String: kSecAttrKeyClassPrivate,
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrApplicationTag as String: tag,
      kSecReturnRef as String: true,
    ]
    if let context { query[kSecUseAuthenticationContext as String] = context }
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let item else { throw PresenceKeyException("find: \(status)") }
    return (item as! SecKey)
  }

  static func deleteKey() {
    let query: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrApplicationTag as String: tag,
    ]
    SecItemDelete(query as CFDictionary)
  }

  /// The raw uncompressed point (0x04 || X || Y), which the server accepts beside SPKI.
  static func publicKey(of key: SecKey) throws -> String {
    var error: Unmanaged<CFError>?
    guard
      let pub = SecKeyCopyPublicKey(key),
      let raw = SecKeyCopyExternalRepresentation(pub, &error) as Data?
    else { throw PresenceKeyException("public key") }
    return base64url(raw)
  }

  static func base64url(_ data: Data) -> String {
    data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }

  /// A signing that stopped for a reason the person can act on, or nil for a real failure.
  static func status(for error: Error?) -> String? {
    guard let ns = error as NSError? else { return nil }
    if ns.domain == LAErrorDomain, let code = LAError.Code(rawValue: ns.code) {
      switch code {
      case .userCancel, .appCancel, .systemCancel, .userFallback: return "cancelled"
      case .biometryLockout: return "locked_out"
      case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet: return "unavailable"
      case .authenticationFailed: return "not_recognised"
      default: return nil
      }
    }
    if ns.domain == NSOSStatusErrorDomain {
      switch OSStatus(ns.code) {
      case errSecUserCanceled: return "cancelled"
      case errSecAuthFailed: return "not_recognised"
      case errSecItemNotFound: return "no_key"
      default: return nil
      }
    }
    return nil
  }
}

final class PresenceKeyException: GenericException<String> {
  override var reason: String { "Presence key failed (\(param))" }
}
