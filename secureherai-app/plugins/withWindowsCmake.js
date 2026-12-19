const { withProjectBuildGradle } = require("expo/config-plugins");

// Ninja on Windows can fail while creating object directories in deep checkouts.
const marker = "// SecureHerAI Windows CMake";
const settings = `${marker}
if (System.getProperty("os.name").startsWith("Windows")) {
  subprojects { module ->
    ["com.android.application", "com.android.library"].each { id ->
      module.pluginManager.withPlugin(id) {
        module.androidComponents.finalizeDsl { dsl ->
          // React Native sets the app CMake path in a later finalizeDsl callback.
          if (id == "com.android.application" || dsl.externalNativeBuild.cmake.path != null) {
            def key = Integer.toHexString(module.projectDir.absolutePath.hashCode())
            dsl.externalNativeBuild.cmake.buildStagingDirectory(new File(gradle.gradleUserHomeDir, "shai-cxx/" + key))
            dsl.defaultConfig.externalNativeBuild.cmake.arguments.addAll([
              "-DCMAKE_OBJECT_PATH_MAX=250",
              "-DCMAKE_JOB_POOLS=compile=2",
              "-DCMAKE_JOB_POOL_COMPILE=compile"
            ])
          }
        }
      }
    }
  }
}
`;

module.exports = function withWindowsCmake(config) {
  return withProjectBuildGradle(config, (mod) => {
    const gradle = mod.modResults;
    // Register callbacks before the root plugins evaluate the application.
    if (!gradle.contents.includes(marker)) {
      const index = gradle.contents.search(/^apply plugin:/m);
      if (index < 0) throw new Error("Android root plugin declaration missing");
      gradle.contents = gradle.contents.slice(0, index) + settings + "\n" + gradle.contents.slice(index);
    }
    return mod;
  });
};
