"""Install a verified main build on the single Ubuntu pilot VM."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import time
from urllib.request import Request, urlopen

REPO = "cse408-project/SecureHerAI"
API = "https://api.github.com/repos/" + REPO
ROOT = Path("/opt/secureher")
CURRENT = ROOT / "current"
PUBLIC = Path("/etc/secureher/web.json")
REQUIRED = ("FIREBASE_API_KEY", "FIREBASE_APP_ID", "FIREBASE_PROJECT_ID", "FIREBASE_AUTH_DOMAIN")


def fetch(path):
    with urlopen(Request(API + path, headers={"User-Agent": "SecureHerAI-pilot"}), timeout=25) as response:
        return json.load(response)


def candidate():
    runs = fetch("/actions/workflows/test.yml/runs?branch=main&status=success&per_page=10")
    for run in runs["workflow_runs"]:
        if (run["head_branch"] == "main" and run["event"] in {"push", "workflow_dispatch"}
                and run["head_repository"] and run["head_repository"]["full_name"] == REPO
                and run["path"] == ".github/workflows/test.yml" and run["conclusion"] == "success"
                and re.fullmatch("[0-9a-f]{40}", run["head_sha"])):
            return run
    return None


def receipt(run):
    jobs = fetch("/actions/runs/{}/attempts/{}/jobs".format(int(run["id"]), int(run["run_attempt"])))
    hashes = [job["name"].removeprefix("pilot-sha256-") for job in jobs["jobs"]
              if job["conclusion"] == "success" and job["head_sha"] == run["head_sha"]
              and re.fullmatch("pilot-sha256-[a-f0-9]{64}", job["name"])]
    if len(hashes) != 1:
        raise ValueError("No unique successful release receipt")
    return hashes[0]


def download(tag, digest, destination):
    url = f"https://github.com/{REPO}/releases/download/{tag}/pilot.tar.gz"
    with tempfile.TemporaryFile(dir=ROOT) as archive:
        with urlopen(url, timeout=90) as response:
            while chunk := response.read(1024 * 1024):
                archive.write(chunk)
                if archive.tell() > 512 * 1024**2:
                    raise ValueError("Unexpected release size")
        archive.seek(0)
        if hashlib.file_digest(archive, "sha256").hexdigest() != digest:
            raise ValueError("Release checksum mismatch")
        archive.seek(0)
        with tarfile.open(fileobj=archive, mode="r:gz") as package:
            for member in package:
                if not (member.isfile() or member.isdir()):
                    raise ValueError("Unexpected archive entry")
                package.extract(member, destination, filter="data")


def configure_web(web, settings):
    if any(not settings.get(key) for key in REQUIRED):
        raise ValueError("Incomplete public Firebase configuration")
    origin = settings["ORIGIN"]
    if not re.fullmatch(r"https://[a-z0-9.-]+", origin):
        raise ValueError("Invalid HTTPS origin")
    fields = re.compile(rb"SECUREHER_CONFIG_([A-Z0-9_]+?)__")
    seen = set()

    def replace(match):
        key = match[1].decode()
        if not (key.startswith("FIREBASE_") or key == "GOOGLE_WEB_CLIENT_ID"):
            raise ValueError("Unknown public setting")
        value = settings[key]
        if not re.fullmatch(r"[A-Za-z0-9_.:-]*", value):
            raise ValueError("Unexpected characters in public configuration")
        seen.add(key)
        return value.encode()

    for file in web.rglob("*"):
        if file.suffix in {".js", ".html", ".json"}:
            original = file.read_bytes()
            result = fields.sub(replace, original.replace(b"https://secureher-pilot.invalid", origin.encode()))
            if result != original:
                file.write_bytes(result)
    if not set(REQUIRED).issubset(seen):
        raise ValueError("Web build is missing Firebase placeholders")


def healthy():
    for _ in range(60):
        try:
            with urlopen("http://127.0.0.1:8080/api/isOk", timeout=3) as response:
                if json.load(response).get("status") == "healthy":
                    return True
        except (OSError, ValueError):
            pass
        time.sleep(3)
    return False


def database_unavailable():
    result = subprocess.check_output(
        ["systemctl", "show", "secureher.service", "--property=Result", "--value"], text=True
    )
    return result.strip() == "exec-condition"


def switch(target, initial=False):
    link = ROOT / ".next"
    link.unlink(missing_ok=True)
    link.symlink_to(target, target_is_directory=True)
    os.replace(link, CURRENT)
    subprocess.run(["systemctl", "restart", "secureher.service"], check=True)
    if initial and database_unavailable():
        (ROOT / "waiting-for-database").touch()
        print("Website published. First API startup deferred until the database is reachable.")
        return
    if not healthy():
        raise RuntimeError("API did not become healthy")


def deploy():
    pending = ROOT / "waiting-for-database"
    if CURRENT.is_symlink() and (pending.exists() or database_unavailable()):
        subprocess.run(["systemctl", "start", "secureher.service"], check=True)
        if database_unavailable():
            pending.touch()
            print("Database connection not ready. Retrying in five minutes.")
        else:
            if not healthy():
                raise RuntimeError("API start did not become healthy")
            pending.unlink(missing_ok=True)
    run = candidate()
    if not run:
        print("No successful main release yet")
        return
    tag = "pilot-{}-{}".format(int(run["id"]), int(run["run_attempt"]))
    releases = ROOT / "releases"
    releases.mkdir(exist_ok=True)
    target = releases / tag
    previous = CURRENT.resolve() if CURRENT.is_symlink() else None
    if previous == target:
        return
    if target.exists():
        raise RuntimeError("Release was previously attempted. Check logs before retrying.")
    digest = receipt(run)
    with tempfile.TemporaryDirectory(dir=ROOT) as staging:
        path = Path(staging)
        download(tag, digest, path)
        for name in ("api.jar", "ocr/read.cjs", "web/index.html", "web/sos.html",
                     "web/reports/details.html", "web/secureher-push.js"):
            if not (path / name).is_file():
                raise ValueError("Incomplete release")
        configure_web(path / "web", json.loads(PUBLIC.read_text()))
        (path / "web/version.json").write_text(json.dumps({"revision": run["head_sha"]}))
        path.chmod(0o755)
        path.rename(target)
    try:
        switch(target, initial=previous is None or pending.exists())
    except Exception:
        if previous:
            switch(previous)
        else:
            subprocess.run(["systemctl", "stop", "secureher.service"], check=True)
            CURRENT.unlink(missing_ok=True)
        raise
    print("Deployed", run["head_sha"])
    for old in releases.glob("pilot-*"):
        if old not in (previous, target) and old.is_dir() and not old.is_symlink():
            shutil.rmtree(old)


if __name__ == "__main__":
    deploy()
