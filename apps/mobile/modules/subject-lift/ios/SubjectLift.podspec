Pod::Spec.new do |s|
  s.name           = 'SubjectLift'
  s.version        = '1.0.0'
  s.summary        = 'On-device subject lifting (Vision foreground instance mask) for the player card photo.'
  s.description    = 'Lifts the person out of a photo on device with VNGenerateForegroundInstanceMaskRequest (iOS 17+). Nothing leaves the phone.'
  s.author         = 'Academorix'
  s.homepage       = 'https://academorix.app'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'CoreImage'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
