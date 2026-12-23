// Prints the text of a picture (macOS Vision). Used by the mask mod when `tesseract` is not installed.
import Foundation
import Vision
import ImageIO

guard CommandLine.arguments.count > 1,
      let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { exit(1) }

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
if #available(macOS 13.0, *) { request.automaticallyDetectsLanguage = true }
do {
  try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
} catch {
  exit(1)
}
for observation in request.results ?? [] {
  if let line = observation.topCandidates(1).first?.string { print(line) }
}
