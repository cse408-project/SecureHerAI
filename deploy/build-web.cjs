// Keep credentials and deployment-specific settings out of the public build.
const { execFileSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const root = resolve(__dirname, "../secureherai-app");
const env = { ...process.env, EXPO_NO_DOTENV: "1", EXPO_PUBLIC_DHAKA_DEMO: "0" };
for (const field of [
  "FIREBASE_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_PROJECT_ID",
  "FIREBASE_STORAGE_BUCKET", "FIREBASE_MESSAGING_SENDER_ID", "FIREBASE_APP_ID",
  "FIREBASE_MEASUREMENT_ID", "GOOGLE_WEB_CLIENT_ID",
]) {
  env["EXPO_PUBLIC_" + field] = "SECUREHER_CONFIG_" + field + "__";
}
env.EXPO_PUBLIC_API_BASE_URL = "https://secureher-pilot.invalid";
env.EXPO_PUBLIC_EMERGENCY_NUMBER = "999";
execFileSync(process.execPath, [
  resolve(root, "node_modules/expo/bin/cli"), "export", "--platform", "web", "--max-workers", "2",
], { env, cwd: root, stdio: "inherit" });
for (const file of ["index.html", "sos.html", "reports/details.html", "secureher-push.js"]) {
  if (!existsSync(resolve(root, "dist", file))) throw Error("Missing web export: " + file);
}
