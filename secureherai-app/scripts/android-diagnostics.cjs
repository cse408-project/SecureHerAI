const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");

const sdk = process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk");
const binary = path.join(sdk, "platform-tools", "adb.exe");
function adb(...args) {
  const result = spawnSync(existsSync(binary) ? binary : "adb", args, {
    encoding: "utf8", timeout: 15000, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error?.code === "ENOENT") {
    console.error("Install Android SDK Platform Tools or set ANDROID_HOME.");
    process.exit(1);
  }
  if (result.error) {
    console.error("ADB " + args[0] + " could not finish (" + result.error.code + "). Reconnect the USB cable and restart ADB.");
    process.exit(1);
  }
  return result.status === 0 ? result.stdout.trim() : "";
}

if (adb("get-state") !== "device") {
  console.error("Connect one device, enable USB debugging and accept the authorization prompt.");
  process.exit(1);
}
console.log("USB debugging connected.");
const routes = adb("reverse", "--list");
const listeners = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8", timeout: 5000 }).stdout;
for (const [port, name, endpoint] of [[8080, "API", "/api/isOk"], [8081, "Metro", "/status"]]) {
  if (listeners && !new RegExp(":" + port + "\\s+\\S+\\s+LISTENING").test(listeners)) {
    console.log(name, port, "not running on the laptop");
    continue;
  }
  const forwarded = routes.includes("tcp:" + port + " tcp:" + port);
  const request = "GET " + endpoint + " HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n";
  const reply = forwarded && adb("shell", "(printf '" + request + "'; sleep 1) | toybox nc -w 5 127.0.0.1 " + port);
  const status = reply && reply.match(/^HTTP\/[\d.]+ (\d{3})/)?.[1];
  console.log(name, port, !forwarded ? "USB forwarding missing" : status ? "HTTP " + status : "no HTTP response");
}

// Logcat is shared across apps. Only output specific diagnostic fields.
const logs = adb("logcat", "-d", "-t", "10000", "-v", "time", "*:W");
console.log("Recent device logs (may include earlier attempts)");
const findings = new Set();
for (const line of logs.split("\n")) {
  const time = line.slice(0, 14).match(/^\d\d-\d\d \d\d:\d\d:\d\d/)?.[0] || "";
  const rejected = line.match(/Invalid key value:\s*([\w+/=-]+):com\.cse408project\.secureheraiapp\b/);
  if (rejected) {
    const digest = Buffer.from(rejected[1], "base64");
    if (digest.length === 20) {
      findings.add(time + " Google rejected com.cse408project.secureheraiapp SHA-1 " +
        digest.toString("hex").toUpperCase().match(/../g).join(":"));
    }
  }
  const code = line.match(/\[SecureHerAI\] ((?:Google|Firebase) sign-in code: [\w/-]{1,56})/);
  if (code) findings.add(time + " " + code[1]);
}
if (!findings.size) console.log("No matching sign-in error found. Retry sign-in and run this command immediately.");
for (const finding of [...findings].slice(-8)) console.log(finding);
