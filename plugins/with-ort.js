// Build fixes for onnxruntime-react-native 1.24.3 (the @tilawa/core React Native peer), without touching node_modules.
// See docs/sdk-findings.md. Drop each part once upstream fixes it.
//
// iOS
// 1. download.onnxruntime.ai, where the onnxruntime-c pod downloads ONNX Runtime for iOS, serves 404 for every version
//    (checked 2026-11-30). onnxruntime-c.rb fetches the unmodified upstream 1.24.3 archive from the first of two
//    independent mirrors that serves the sha256 pinned in onnxruntime-c.podspec.json, and fails pod install loudly if
//    none does.
// 2. Its OnnxruntimeModule.mm doesn't compile on React Native 0.88 (RCTCxxBridge is gone), and it crashes on any
//    JS reload once the engine has loaded; ort-rn-compat.h, force-included into that file, fixes both.
//
// Android
// 3. Its build.gradle calls VersionNumber, which Gradle 9 removed from the default imports; this hands that project
//    Gradle's internal class under the old name.
// 4. It extracts onnxruntime-android at `latest.integration`; this pins it to 1.24.3, the version iOS ships.
// 5. Its unimodule.json makes Expo autolinking treat it as an Expo module, so its React Native package is never
//    registered and NativeModules.Onnxruntime is null; this adds OnnxruntimePackage to MainApplication.
// 6. On 32-bit ARM, opening the model crashes some phones; ort-rn-compat.h, force-included there too, avoids it.
const { withDangerousMod, withMainApplication, withProjectBuildGradle } = require("expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");
const fs = require("node:fs");
const path = require("node:path");

const ORT_VERSION = "1.24.3";

const withPackage = (config) =>
  withMainApplication(config, (config) => {
    config.modResults.contents = mergeContents({
      src: config.modResults.contents,
      newSrc: "          add(ai.onnxruntime.reactnative.OnnxruntimePackage())",
      tag: "onnxruntime-react-native-package",
      anchor: /PackageList\(this\)\.packages\.apply \{/,
      offset: 1,
      comment: "          //",
    }).contents;
    return config;
  });

const withAndroid = (config) =>
  withProjectBuildGradle(withPackage(config), (config) => {
    config.modResults.contents = mergeContents({
      src: config.modResults.contents,
      newSrc: [
        "subprojects { p ->",
        "  if (p.name == 'onnxruntime-react-native') {",
        "    p.ext.VersionNumber = org.gradle.util.internal.VersionNumber",
        `    p.configurations.configureEach { resolutionStrategy.force 'com.microsoft.onnxruntime:onnxruntime-android:${ORT_VERSION}' }`,
        "    p.plugins.withId('com.android.library') {",
        "      p.android.defaultConfig.externalNativeBuild.cmake.cppFlags \"-include ${rootProject.file('../plugins/ort-rn-compat.h')}\"",
        "    }",
        "  }",
        "}",
      ].join("\n"),
      tag: "onnxruntime-react-native-gradle9",
      anchor: /^allprojects\s*\{/m,
      offset: 0,
      comment: "//",
    }).contents;
    return config;
  });

module.exports = (config) =>
  withAndroid(withDangerousMod(config, [
    "ios",
    (config) => {
      const podfile = path.join(config.modRequest.platformProjectRoot, "Podfile");
      let src = fs.readFileSync(podfile, "utf8");
      src = mergeContents({
        src,
        newSrc: [
          "  require_relative '../plugins/onnxruntime-c'",
          "  pod 'onnxruntime-c', :podspec => OnnxruntimeC.podspec(File.join(__dir__, 'build'))",
        ].join("\n"),
        tag: "onnxruntime-c-mirror",
        anchor: /^target.+do$/,
        offset: 1,
        comment: "  #",
      }).contents;
      src = mergeContents({
        src,
        newSrc: [
          "    installer.pods_project.targets.select { |t| t.name == 'onnxruntime-react-native' }.each do |t|",
          "      t.build_configurations.each do |c|",
          "        c.build_settings['OTHER_CFLAGS'] = \"$(inherited) -include #{File.expand_path('../plugins/ort-rn-compat.h', __dir__)}\"",
          "      end",
          "    end",
        ].join("\n"),
        tag: "onnxruntime-rn-compat",
        anchor: /^\s*post_install do \|installer\|$/,
        offset: 1,
        comment: "    #",
      }).contents;
      fs.writeFileSync(podfile, src);
      return config;
    },
  ]));
