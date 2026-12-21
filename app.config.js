const isRelease = process.env.RESCORE_VARIANT === "release";

/** @type {import('expo/config').ExpoConfig} */
const config = {
  name: "Rescore",
  slug: "piano-pdf-parser",
  scheme: "piano-pdf-parser",
  version: "1.0.0",
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  // The launch screen is dark either way, so opening the app never flashes bright.
  splash: {
    image: "./assets/splash-icon-dark.png",
    resizeMode: "contain",
    backgroundColor: "#000000",
  },
  ios: {
    supportsTablet: true,
    bundleIdentifier: "com.pianopdfparser.app",
  },
  android: {
    adaptiveIcon: {
      backgroundColor: "#141413",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    package: "com.pianopdfparser.app",
    predictiveBackGestureEnabled: false,
  },
  web: {
    bundler: "metro",
    favicon: "./assets/favicon.png",
  },
  plugins: [
    "expo-router",
    ...(isRelease ? [] : ["expo-dev-client"]),
    "expo-font",
    "expo-image",
    "./plugins/withShareTarget",
    [
      "expo-image-picker",
      {
        photosPermission:
          "Allow Rescore to access your photos to import sheet music.",
      },
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#000000",
        image: "./assets/splash-icon-dark.png",
        imageWidth: 180,
      },
    ],
    [
      "expo-build-properties",
      {
        // Apps built with the iOS 27 SDK fail at launch without the scene lifecycle.
        ios: { enableSceneSupport: true },
        android: {
          // Shrink and optimise release code (R8). Native code finds these classes by name.
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          extraProguardRules: [
            "-keep class expo.modules.pianopdfparser.** { *; }",
            "-keep class com.google.mediapipe.** { *; }",
            "-keep class com.google.protobuf.** { *; }",
            "-dontwarn com.google.mediapipe.**",
            "-dontwarn com.google.protobuf.**",
          ].join("\n"),
        },
      },
    ],
  ],
};

module.exports = { expo: config };
