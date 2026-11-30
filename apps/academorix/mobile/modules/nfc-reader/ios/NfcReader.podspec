Pod::Spec.new do |s|
  s.name           = 'NfcReader'
  s.version        = '1.0.0'
  s.summary        = 'Reads the UID of an NFC band or card at a gate (Core NFC).'
  s.description    = 'NFCTagReaderSession for MIFARE / ISO 14443 / ISO 15693 / FeliCa tags; only the identifier is read.'
  s.author         = 'Academorix'
  s.homepage       = 'https://academorix.app'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreNFC'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
