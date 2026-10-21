import CoreNFC
import ExpoModulesCore

/// Reads the UID of one NFC band / card with Core NFC (`NFCTagReaderSession`).
///
/// Polls ISO 14443 (MIFARE / NTAG wristbands) and ISO 15693. FeliCa and ISO 7816 smart cards
/// would need their system codes / AIDs listed in Info.plist, so they are not polled.
/// Only the identifier is read; the tag is never written.
public class NfcReaderModule: Module {
  private var reader: TagReader?

  public func definition() -> ModuleDefinition {
    Name("NfcReader")

    Function("isAvailable") { () -> Bool in
      NFCTagReaderSession.readingAvailable
    }

    AsyncFunction("readTagUid") { (prompt: String, promise: Promise) in
      guard NFCTagReaderSession.readingAvailable else {
        promise.reject("ERR_NFC_UNAVAILABLE", "This iPhone can't read NFC tags")
        return
      }
      // One read at a time: a new request ends the previous one as cancelled.
      self.reader?.finish(nil)
      let reader = TagReader(prompt: prompt) { [weak self] result in
        self?.reader = nil
        switch result {
        case .success(let uid): promise.resolve(uid)
        case .failure(let error): promise.reject("ERR_NFC_READ", error.localizedDescription)
        }
      }
      self.reader = reader
      reader.begin()
    }.runOnQueue(.main)

    AsyncFunction("cancel") { () in
      self.reader?.finish(nil)
    }.runOnQueue(.main)
  }
}

/// One `NFCTagReaderSession`: resolves the first tag's identifier as upper-case hex, or nil
/// when the person cancels / the session times out.
final class TagReader: NSObject, NFCTagReaderSessionDelegate {
  private let prompt: String
  private var completion: ((Result<String?, Error>) -> Void)?
  private var session: NFCTagReaderSession?

  init(prompt: String, completion: @escaping (Result<String?, Error>) -> Void) {
    self.prompt = prompt
    self.completion = completion
  }

  func begin() {
    guard let session = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693], delegate: self, queue: nil)
    else {
      complete(.success(nil))
      return
    }
    session.alertMessage = prompt
    self.session = session
    session.begin()
  }

  /// Ends the session; `uid` nil = cancelled.
  func finish(_ uid: String?) {
    if uid == nil { session?.invalidate() }
    complete(.success(uid))
  }

  private func complete(_ result: Result<String?, Error>) {
    guard let done = completion else { return }
    completion = nil
    done(result)
  }

  func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

  func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
    // Cancelled, timed out or closed by us after a read: not an error for the caller.
    if let e = error as? NFCReaderError,
      e.code == .readerSessionInvalidationErrorUserCanceled
        || e.code == .readerSessionInvalidationErrorSessionTimeout
        || e.code == .readerSessionInvalidationErrorFirstNDEFTagRead
    {
      complete(.success(nil))
    } else {
      complete(.failure(error))
    }
    self.session = nil
  }

  func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
    guard let tag = tags.first else { return }
    if tags.count > 1 {
      session.alertMessage = prompt
      session.restartPolling()
      return
    }
    session.connect(to: tag) { [weak self] error in
      guard let self else { return }
      if let error {
        session.invalidate(errorMessage: error.localizedDescription)
        self.complete(.failure(error))
        return
      }
      let id: Data?
      switch tag {
      case .miFare(let t): id = t.identifier
      case .iso15693(let t): id = t.identifier
      case .iso7816(let t): id = t.identifier
      case .feliCa(let t): id = t.currentIDm
      @unknown default: id = nil
      }
      guard let id, !id.isEmpty else {
        session.invalidate(errorMessage: "Unsupported tag")
        self.complete(.success(nil))
        return
      }
      let uid = id.map { String(format: "%02X", $0) }.joined()
      session.invalidate()
      self.complete(.success(uid))
    }
  }
}
