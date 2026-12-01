# Academorix file contract:
# Purpose: the iOS pod of the `DeskCardTerminal` Expo module: it compiles the off half (every call answers
#          module_unavailable, no vendor SDK) unless the config plugin turned Stripe Terminal on
#          (`academorix.cardTerminal.stripeTerminal` in Podfile.properties.json, the card terminal's dev build only);
#          then it compiles the Stripe half and links Stripe Terminal's iOS SDK at the pinned version, fetched from
#          CocoaPods at `pod install` under Stripe's terms.
# Boundary: build configuration only. No Stripe binary or source lives in this repository. The pin is exact
#           (StripeTerminal 4.7.1, CocoaPods trunk, MIT; provenance in the commit that added it); a bump is a reviewed
#           change. Not certified on a device.
# Runtime: ios
# Governing contract: ACA-2792 wave h5 (pinned native deps with provenance; production links no Stripe Terminal SDK);
#                     ADR 0052 (copied from Stackra native-card-terminal `ios/StackraCardTerminal.podspec`, see NOTICE).
require 'json'

properties_path = File.join(Pod::Config.instance.installation_root.to_s, 'Podfile.properties.json')
properties = File.exist?(properties_path) ? JSON.parse(File.read(properties_path)) : {}
stripe = properties['academorix.cardTerminal.stripeTerminal'] == 'true'

Pod::Spec.new do |s|
  s.name           = 'DeskCardTerminal'
  s.version        = '1.0.0'
  s.summary        = 'Stripe Terminal readers and Tap to Pay behind the desk card terminal port.'
  s.description    = 'The DeskCardTerminal Expo module of the Academorix app: a pass-through to Stripe Terminal when linked.'
  s.author         = 'Academorix'
  s.homepage       = 'https://academorix.app'
  s.license        = { :type => 'MIT', :file => '../NOTICE' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  if stripe
    s.dependency 'StripeTerminal', '4.7.1'
    s.source_files = 'Stripe/*.swift'
  else
    s.source_files = 'Off/*.swift'
  end

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
