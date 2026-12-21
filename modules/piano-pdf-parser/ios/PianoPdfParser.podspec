Pod::Spec.new do |s|
  s.name           = 'PianoPdfParser'
  s.version        = '1.0.0'
  s.summary        = 'Rescore on-device PDF slicing module'
  s.description    = 'Rasterizes PDF pages and slices piano systems into PNG strips.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # CocoaPods ignores files outside the pod folder, so RasterUnit.cpp and
  # SlicerUnit.cpp #include the same ../cpp sources Android's CMakeLists.txt builds.
  s.source_files = '*.{h,m,mm,cpp,swift}'
  # Framework targets can't use a bridging header; Swift sees public headers
  # through the module instead. Keep the C++ headers out of that module.
  s.public_header_files = 'SlicerBridge.h'

  s.frameworks = 'PDFKit', 'UIKit', 'CoreGraphics', 'ImageIO'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17'
  }
end
