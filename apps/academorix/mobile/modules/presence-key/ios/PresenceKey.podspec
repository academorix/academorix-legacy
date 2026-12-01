Pod::Spec.new do |s|
  s.name           = 'PresenceKey'
  s.version        = '1.0.0'
  s.summary        = 'A Secure Enclave key that signs a server challenge after Face ID (presence proof).'
  s.description    = 'P-256 key in the Secure Enclave, usable only after the current biometric set passes; only signatures leave the phone.'
  s.author         = 'Academorix'
  s.homepage       = 'https://academorix.app'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'LocalAuthentication', 'Security', 'CryptoKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
