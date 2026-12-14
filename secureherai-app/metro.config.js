const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const config = getDefaultConfig(__dirname);

if (process.platform === "win32") {
  config.maxWorkers = Math.min(config.maxWorkers, 2);
  // Metro reads the disk cache before taking a transform worker slot.
  const limit = require("p-limit")(32);
  for (const store of config.cacheStores) {
    for (const method of ["get", "set"]) {
      const operation = store[method].bind(store);
      store[method] = (...args) => limit(operation, ...args);
    }
  }
}

config.resolver.blockList.push(
  /^(?:dist(?:-[\w-]+)?|web-build|(?:modules[\\/][^\\/]+[\\/])?android[\\/](?:app[\\/])?(?:build|\.gradle|\.kotlin|\.cxx))(?:[\\/]|$)/,
);

if (process.env.EXPO_PUBLIC_DHAKA_DEMO === "1") {
  config.resolver.resolveRequest = (context, name, platform) => {
    if (name === "expo-location" && platform === "web") {
      return { type: "sourceFile", filePath: require.resolve("./services/demoLocation.ts") };
    }
    return context.resolveRequest(context, name, platform);
  };
}

module.exports = withNativeWind(config, { input: "./app/global.css" });
