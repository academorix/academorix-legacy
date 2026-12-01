# Academorix file contract:
# Purpose: the iOS pod of the `DeskReceiptPrinter` Expo module: it compiles the module and only the vendor families the
#          config plugin links (`academorix.receiptPrinter.vendors` in Podfile.properties.json), each with its vendor
#          framework.
# Boundary: build configuration only. No vendor binary or source lives in this repository: Epson's
#           libepos2.xcframework comes from Epson's portal (under Epson's terms, an owner step) and Star's
#           StarIO10.xcframework from Star's own distribution (StarIO10 is not on CocoaPods trunk); the plugin options
#           `ios.epsonFramework` and `ios.starFramework` name where the build put them. A linked family without its
#           framework fails `pod install` loudly. No family linked (every build but the desk printer profile) compiles
#           the module alone, and every call rejects.
# Runtime: ios
# Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer
#                     `ios/StackraReceiptPrinter.podspec`, see NOTICE).
require 'json'
require 'pathname'

properties_path = File.join(Pod::Config.instance.installation_root.to_s, 'Podfile.properties.json')
properties = File.exist?(properties_path) ? JSON.parse(File.read(properties_path)) : {}
vendors = (properties['academorix.receiptPrinter.vendors'] || '').split(',').map(&:strip).reject(&:empty?)

Pod::Spec.new do |s|
  s.name           = 'DeskReceiptPrinter'
  s.version        = '1.0.0'
  s.summary        = 'Prints desk receipts on Epson and Star network printers (text and 1-bit images).'
  s.description    = 'The DeskReceiptPrinter Expo module of the Academorix app: a pass-through to the linked vendor SDKs.'
  s.author         = 'Academorix'
  s.homepage       = 'https://academorix.app'
  s.license        = { :type => 'MIT', :file => '../NOTICE' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  sources = ['DeskReceiptPrinterModule.swift', 'VendorPrinter.swift', 'RasterImage.swift']
  frameworks = []
  conditions = []

  {
    'epson' => ['academorix.receiptPrinter.epsonFramework', 'Epson/*.swift', 'ACADEMORIX_EPSON'],
    'star' => ['academorix.receiptPrinter.starFramework', 'Star/*.swift', 'ACADEMORIX_STAR'],
  }.each do |vendor, (key, files, condition)|
    next unless vendors.include?(vendor)
    framework = properties[key]
    raise "DeskReceiptPrinter: set ios.#{vendor}Framework in the plugin options to link #{vendor}" if framework.nil?
    frameworks << Pathname.new(framework).relative_path_from(Pathname.new(__dir__)).to_s
    sources << files
    conditions << condition
  end

  s.vendored_frameworks = frameworks unless frameworks.empty?
  s.source_files = sources
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => (['$(inherited)'] + conditions).join(' ')
  }
end
