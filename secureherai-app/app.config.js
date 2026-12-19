/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const app = require("./app.json").expo;

const localGoogleServices = path.join(__dirname, "google-services.json");
const servicesOverride = process.env.ANDROID_GOOGLE_SERVICES_FILE?.trim().replace(/\\/g, "/");
const googleServicesFile = servicesOverride
  ? path.resolve(__dirname, servicesOverride.replace(/^(?:\.\/)?secureherai-app\//, ""))
  : (fs.existsSync(localGoogleServices) ? localGoogleServices : undefined);

const androidMapsKey = process.env.EXPO_PUBLIC_ANDROID_MAPS_API_KEY;
const webMapsKey = process.env.EXPO_PUBLIC_WEB_MAPS_API_KEY;
const directSms = process.env.ANDROID_DIRECT_SMS_ENABLED === "true";
const smsPermission = "android.permission.SEND_SMS";

module.exports = ({ config }) => ({
  ...config,
  ...app,
  extra: {
    ...config.extra,
    ...app.extra,
    ...(webMapsKey ? { googleMapsWebApiKey: webMapsKey } : {}),
  },
  plugins: [...app.plugins, "@react-native-google-signin/google-signin", "./plugins/withEmergencyShortcut", "./plugins/withWindowsCmake"],
  android: {
    ...app.android,
    ...(directSms ? { permissions: [...(app.android.permissions ?? []), smsPermission] } : {
      blockedPermissions: [...(app.android.blockedPermissions ?? []), smsPermission],
    }),
    ...(androidMapsKey ? {
      config: { ...app.android.config, googleMaps: { apiKey: androidMapsKey } },
    } : {}),
    ...(googleServicesFile ? { googleServicesFile } : {}),
  },
});
