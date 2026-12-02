Pod::Spec.new do |s|
  s.name = 'TokriQrVerification'
  s.version = '1.0.0'
  s.summary = 'Tokriii app acquisition verification'
  s.license = { :type => 'Private' }
  s.author = 'Tokriii'
  s.homepage = 'https://tokriii.com'
  s.platform = :ios, '16.4'
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
