import { nationalSeed } from "./nationwide.mjs";
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:http";
import { once } from "node:events";

const here = path.dirname(fileURLToPath(import.meta.url));
const api = path.resolve(here, "../secureherai-api");
const app = path.resolve(here, "../secureherai-app");
const root = path.join(here, ".runtime");
const site = path.join(root, "site");
const windows = process.platform === "win32";
const testing = process.argv.includes("--test");
const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|home|userprofile|username|systemroot|windir|temp|tmp|appdata|localappdata|java_home|comspec|pathext|programfiles|lang|os|homedrive|homepath)$/i.test(key)));
const secret = () => randomBytes(32).toString("hex");
fs.mkdirSync(root, {recursive:true});

async function build(command, args, cwd, extra = {}) {
  const proc = spawn(command, args, {cwd, env: {...clean, ...extra}, stdio:"inherit"});
  if (await once(proc, "exit").then(([code]) => code) !== 0) throw Error("Build failed for " + command);
}

async function compile() {
  if (!process.argv.includes("--reuse")) {
    const args = ["-q","compile","dependency:build-classpath","-Dmdep.outputFile=target/demo.cp","-DincludeScope=runtime"];
    await build(windows ? "cmd.exe" : "./mvnw", windows ? ["/d","/c","mvnw.cmd",...args] : args, api);
    if (!testing) await build(process.execPath, ["node_modules/expo/bin/cli","export","--platform","web",
      "--output-dir",site,"--max-workers","1"], app, {EXPO_NO_DOTENV:"1", EXPO_PUBLIC_DHAKA_DEMO:"1"});
  }
  const cp = [root, path.join(api,"target/classes"), fs.readFileSync(path.join(api,"target/demo.cp"),"utf8").trim()];
  fs.writeFileSync(path.join(root,"classpath.args"),'-cp\n"'+cp.join(path.delimiter).replaceAll("\\","/")+'"');
  await build("javac",["-encoding","UTF-8","-proc:none","@classpath.args","-d",".",path.join(here,"DhakaDemo.java")],root);
}

const types = {".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",
  ".png":"image/png",".jpg":"image/jpeg",".svg":"image/svg+xml",".ttf":"font/ttf",".json":"application/json"};
const server = createServer((req,res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (req.headers.host !== "127.0.0.1:8181") return res.writeHead(403).end();
  const file = path.resolve(site, "." + url.pathname);
  const match = [file, file+".html", path.join(file,"index.html")].find(p =>
    p.startsWith(site+path.sep) && fs.statSync(p,{throwIfNoEntry:false})?.isFile());
  if (!match) return res.writeHead(404).end();
  res.setHeader("Content-Type",types[path.extname(match)] || "application/octet-stream");
  res.setHeader("Cache-Control","no-store");
  fs.createReadStream(match).pipe(res);
});

await compile();
if (process.argv.includes("--build")) process.exit(0);
if(fs.existsSync(path.join(root,"stop"))) fs.unlinkSync(path.join(root,"stop"));
const run = fs.mkdtempSync(path.join(root,"run-"));
fs.writeFileSync(path.join(run,"national.json"),JSON.stringify(nationalSeed()));
const password = secret();
const {default:EmbeddedPostgres}=await import("embedded-postgres");
const pg = new EmbeddedPostgres({databaseDir:path.join(run,"db"), user:"demo", password, port:55439,
  authMethod:"scram-sha-256", initdbFlags:["--encoding=UTF8","--locale=C"], persistent:true,
  postgresFlags:["-h","127.0.0.1","-c","shared_buffers=16MB","-c","max_connections=18"],
  onLog:()=>{}, onError:console.error});
let spring, closed;
const stop = async () => {
  if (closed) return;
  closed = true;
  server.close();
  if (spring && spring.exitCode === null && !spring.signalCode) {
    const exit = once(spring,"exit");
    spring.kill();
    await exit;
  }
  await pg.stop();
  if (path.dirname(run)!==root || !path.basename(run).startsWith("run-")) throw Error("Unexpected output path");
  fs.rmSync(run,{recursive:true,force:true,maxRetries:5,retryDelay:300});
};
try {
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("secureher_demo");
  const settings=spawnSync("java",["-XshowSettings:properties","-version"],{encoding:"utf8"}).stderr;
  const javaHome=settings.match(/java\.home = (.+)/)[1].trim();
  spring = spawn(path.join(javaHome,"bin",windows?"java.exe":"java"),["-Xmx320m","-Duser.timezone=Asia/Dhaka","@../classpath.args","DhakaDemo"],{
    cwd:run,stdio:"inherit",env:{...clean,NEARBY_NOTICES_ENABLED:"true",LOCAL_OCR_DIRECTORY:path.join(api,"ocr"),DEMO_PASSWORD:password,JWT_SECRET:secret(),
      EMERGENCY_NID_KEY:randomBytes(32).toString("base64")}});
  const done = once(spring,"exit");
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,()=>spring.kill());
  let ready = false;
  for(let i=0;i<360 && spring.exitCode===null && !spring.signalCode;i++){
    await wait(1000);
    ready = await fetch("http://127.0.0.1:8180/api/demo/ready").then(r=>r.ok).catch(()=>false);
    if (ready) break;
  }
  if(!ready) throw Error("Bangladesh demo did not start");
  if(testing) {
    await import("./verify.mjs");
    fs.copyFileSync(path.join(run,"snapshot.json"),path.join(root,"verified.json"));
  }
  else {
    server.listen(8181,"127.0.0.1");
    await once(server,"listening");
    console.log("Bangladesh demo ready at http://127.0.0.1:8181  |  Ctrl+C to end this simulation");
    const stopFile=path.join(root,"stop");
    const timer=setInterval(()=>{ if(fs.existsSync(stopFile)) {fs.unlinkSync(stopFile); spring.kill();} },1000);
    await done;
    clearInterval(timer);
  }
} finally {
  await stop();
}
if (testing && process.argv.includes("--upload")) {
  await build("java",["@../demo/.runtime/classpath.args","../demo/Publish.java","--publish"],api);
  await build("java",["@../demo/.runtime/classpath.args","../demo/Publish.java"],api);
}
