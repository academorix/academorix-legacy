// Academorix file contract:
// Purpose: DeskCardTerminalModule, the Expo module `DeskCardTerminal` on iOS in the card terminal's dev build: a
//          pass-through over Stripe Terminal's iOS SDK. It initialises the SDK with the token relay, discovers and
//          connects Bluetooth readers and this iPhone as a Tap to Pay reader, reports the connected reader and the
//          payment status, retrieves, collects and confirms a server-created intent, cancels a collect, disconnects.
// Boundary: asks for no permission: the TypeScript drivers ask the app's DevicePermissions first. Maps nothing but enum
//           names (SdkNames): every SDK call resolves with the SDK's answer or `{ error }` and never rejects; the
//           TypeScript drivers decide what an answer means. Never creates a payment intent, never enables offline mode,
//           holds no key. Card data never crosses to JavaScript: an intent is its id and status only. Compiled only when
//           the config plugin turns Stripe Terminal on (ios/DeskCardTerminal.podspec); not certified on a device.
// Runtime: ios
// Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal); ADR 0052 (copied from Stackra
//                     native-card-terminal `ios/StackraCardTerminalModule.swift`, renamed, ported to Expo 58, see
//                     NOTICE).
import ExpoModulesCore
import StripeTerminal

public class DeskCardTerminalModule: Module {
  private var relay: ConnectionTokenRelay?
  private let readerEvents = ReaderEvents()
  private var discovery: Cancelable?
  private var discovered: [Reader] = []
  private var collect: Cancelable?

  public func definition() -> ModuleDefinition {
    Name("DeskCardTerminal")

    Events("onConnectionTokenRequest")

    AsyncFunction("initialize") { () -> [String: Any] in
      if Terminal.hasTokenProvider() { return [:] }
      let relay = ConnectionTokenRelay { [weak self] requestId in
        self?.sendEvent("onConnectionTokenRequest", ["requestId": requestId])
      }
      self.relay = relay
      Terminal.setTokenProvider(relay)
      return [:]
    }

    Function("resolveConnectionToken") { (requestId: String, token: String) in
      self.relay?.resolve(requestId, token: token)
    }

    Function("rejectConnectionToken") { (requestId: String, message: String) in
      self.relay?.reject(requestId, message: message)
    }

    AsyncFunction("discoverBluetoothReaders") { (timeoutMs: Int, serialNumber: String, promise: Promise) in
      self.discovery?.cancel { _ in }
      self.discovered = []
      var settled = false
      let settle: ([String: Any]) -> Void = { answer in
        if settled { return }
        settled = true
        promise.resolve(answer)
      }
      let config: DiscoveryConfiguration
      do {
        config = try BluetoothScanDiscoveryConfigurationBuilder()
          .setTimeout(UInt(max(1, timeoutMs / 1000)))
          .build()
      } catch {
        settle(["error": SdkNames.error(error)])
        return
      }
      self.readerEvents.onDiscover = { [weak self] readers in
        self?.discovered = readers
        if readers.contains(where: { $0.serialNumber == serialNumber }) {
          settle(["readers": readers.map(SdkNames.reader)])
        }
      }
      self.discovery = Terminal.shared.discoverReaders(config, delegate: self.readerEvents) { error in
        if let error = error, (error as NSError).code != ErrorCode.Code.canceled.rawValue {
          settle(["error": SdkNames.error(error)])
        } else {
          settle(["readers": self.discovered.map(SdkNames.reader)])
        }
      }
    }

    AsyncFunction("connectBluetoothReader") { (serialNumber: String, locationId: String, promise: Promise) in
      guard let reader = self.discovered.first(where: { $0.serialNumber == serialNumber }) else {
        promise.resolve(["error": ["code": "readerNotDiscovered"]])
        return
      }
      let config: BluetoothConnectionConfiguration
      do {
        config = try BluetoothConnectionConfigurationBuilder(delegate: self.readerEvents, locationId: locationId)
          .build()
      } catch {
        promise.resolve(["error": SdkNames.error(error)])
        return
      }
      Terminal.shared.connectReader(reader, connectionConfig: config) { connected, error in
        self.discovery?.cancel { _ in }
        self.discovery = nil
        if let error = error {
          promise.resolve(["error": SdkNames.error(error)])
        } else if let connected = connected {
          promise.resolve(["reader": SdkNames.reader(connected)])
        } else {
          promise.resolve([:])
        }
      }
    }

    AsyncFunction("supportsTapToPay") { () -> [String: Any] in
      switch Terminal.shared.supportsReaders(of: .tapToPay, discoveryMethod: .tapToPay, simulated: false) {
      case .success: return ["supported": true]
      case .failure(let error): return ["supported": false, "error": SdkNames.error(error)]
      }
    }

    AsyncFunction("connectTapToPay") { (locationId: String, promise: Promise) in
      let discoveryConfig: DiscoveryConfiguration
      do {
        discoveryConfig = try TapToPayDiscoveryConfigurationBuilder().build()
      } catch {
        promise.resolve(["error": SdkNames.error(error)])
        return
      }
      var settled = false
      self.readerEvents.onDiscover = { [weak self] readers in
        guard let self = self, !settled, let reader = readers.first else { return }
        settled = true
        do {
          let config = try TapToPayConnectionConfigurationBuilder(
            delegate: self.readerEvents, locationId: locationId
          ).build()
          Terminal.shared.connectReader(reader, connectionConfig: config) { connected, error in
            if let error = error {
              promise.resolve(["error": SdkNames.error(error)])
            } else if let connected = connected {
              promise.resolve(["reader": SdkNames.reader(connected)])
            } else {
              promise.resolve([:])
            }
          }
        } catch {
          promise.resolve(["error": SdkNames.error(error)])
        }
      }
      self.discovery = Terminal.shared.discoverReaders(discoveryConfig, delegate: self.readerEvents) { error in
        if let error = error, !settled, (error as NSError).code != ErrorCode.Code.canceled.rawValue {
          settled = true
          promise.resolve(["error": SdkNames.error(error)])
        }
      }
    }

    AsyncFunction("connectedReader") { () -> [String: Any]? in
      Terminal.shared.connectedReader.map(SdkNames.reader)
    }

    AsyncFunction("paymentStatus") { () -> String in
      SdkNames.paymentStatus(Terminal.shared.paymentStatus)
    }

    AsyncFunction("collectAndConfirm") { (clientSecret: String, promise: Promise) in
      Terminal.shared.retrievePaymentIntent(clientSecret: clientSecret) { intent, error in
        guard let intent = intent else {
          promise.resolve(["error": error.map(SdkNames.error) ?? ["code": "intentNotRetrieved"]])
          return
        }
        self.collect = Terminal.shared.collectPaymentMethod(intent) { collected, error in
          self.collect = nil
          guard let collected = collected else {
            promise.resolve(["error": error.map(SdkNames.error) ?? ["code": "collectFailed"]])
            return
          }
          Terminal.shared.confirmPaymentIntent(collected) { confirmed, error in
            if let confirmed = confirmed {
              promise.resolve([
                "paymentIntent": [
                  "id": confirmed.stripeId ?? "",
                  "status": SdkNames.intentStatus(confirmed.status),
                ]
              ])
            } else {
              promise.resolve(["error": error.map(SdkNames.error) ?? ["code": "confirmFailed"]])
            }
          }
        }
      }
    }

    AsyncFunction("cancelCollect") { (promise: Promise) in
      guard let collect = self.collect else {
        promise.resolve(["error": ["code": "noCollectInProgress"]])
        return
      }
      collect.cancel { error in
        promise.resolve(error.map { ["error": SdkNames.error($0)] } ?? [:])
      }
    }

    AsyncFunction("disconnectReader") { (promise: Promise) in
      Terminal.shared.disconnectReader { error in
        promise.resolve(error.map { ["error": SdkNames.error($0)] } ?? [:])
      }
    }
  }
}
