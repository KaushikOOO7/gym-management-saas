const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);

// Expo Router 4 consumes query-string 7, whose decoder import predates ESM.
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === "decode-uri-component" && /[/\\]query-string[/\\]index\.js$/.test(context.originModulePath)) {
    return { type: "sourceFile", filePath: require.resolve("./src/lib/decode.cjs") };
  }
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
