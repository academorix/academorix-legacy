# Academorix file contract:
# Purpose: the iOS pod of the `DeskCashDrawer` Expo module, so the module registers on iOS and every call there rejects
#          (the driver refuses) instead of the module being missing.
# Boundary: build configuration only. iOS has no drawer port family (Sunmi and PAX are Android terminals); a drawer on
#           an Epson or Star printer opens through the receipt printer (`printer_kick`). No vendor SDK.
# Runtime: ios
# Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-cash-drawer `ios/StackraCashDrawer.podspec`,
#                     see NOTICE).
Pod::Spec.new do |s|
  s.name           = 'DeskCashDrawer'
  s.version        = '1.0.0'
  s.summary        = 'Opens the built-in cash drawer of a Sunmi or PAX terminal (Android only; iOS rejects).'
  s.description    = 'The DeskCashDrawer Expo module of the Academorix app: a pass-through to the linked drawer port SDKs.'
  s.author         = 'Academorix'
  s.homepage       = 'https://academorix.app'
  s.license        = { :type => 'MIT', :file => '../NOTICE' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = 'DeskCashDrawerModule.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
