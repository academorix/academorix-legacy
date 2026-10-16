import CoreImage
import ExpoModulesCore
import UIKit
import Vision

/// Lifts the subject (the person) out of a photo on device, like "Copy Subject" in Photos.
///
/// `VNGenerateForegroundInstanceMaskRequest` (iOS 17+) returns an instance mask; the masked
/// image is written as a transparent PNG next to the source and its file URL returned.
/// Everything runs on the phone — no photo is uploaded for background removal.
public class SubjectLiftModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SubjectLift")

    /// True when this OS can lift subjects (iOS 17+, not the Simulator's missing ANE path —
    /// the request still runs there on the CPU, so the Simulator reports true).
    Function("isAvailable") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    /// Returns a `file://` URL to a PNG of the subject on a transparent background, or null
    /// when no subject was found. Throws when the image can't be read.
    AsyncFunction("liftSubject") { (uri: String) -> String? in
      guard #available(iOS 17.0, *) else { return nil }
      guard let url = URL(string: uri), let data = try? Data(contentsOf: url),
        let image = UIImage(data: data), let cg = image.cgImage
      else {
        throw SubjectLiftError.unreadable
      }
      let orientation = CGImagePropertyOrientation(image.imageOrientation)
      let handler = VNImageRequestHandler(cgImage: cg, orientation: orientation, options: [:])
      let request = VNGenerateForegroundInstanceMaskRequest()
      try handler.perform([request])
      guard let result = request.results?.first, !result.allInstances.isEmpty else { return nil }
      let buffer = try result.generateMaskedImage(
        ofInstances: result.allInstances,
        from: handler,
        croppedToInstancesExtent: true
      )
      let ci = CIImage(cvPixelBuffer: buffer)
      let context = CIContext()
      guard let space = CGColorSpace(name: CGColorSpace.sRGB),
        let png = context.pngRepresentation(of: ci, format: .RGBA8, colorSpace: space)
      else { return nil }
      let out = url.deletingPathExtension().appendingPathExtension("cutout.png")
      try png.write(to: out, options: .atomic)
      return out.absoluteString
    }
  }
}

enum SubjectLiftError: Error, CustomStringConvertible {
  case unreadable
  var description: String { "The photo couldn't be read" }
}

extension CGImagePropertyOrientation {
  init(_ o: UIImage.Orientation) {
    switch o {
    case .up: self = .up
    case .down: self = .down
    case .left: self = .left
    case .right: self = .right
    case .upMirrored: self = .upMirrored
    case .downMirrored: self = .downMirrored
    case .leftMirrored: self = .leftMirrored
    case .rightMirrored: self = .rightMirrored
    @unknown default: self = .up
    }
  }
}
