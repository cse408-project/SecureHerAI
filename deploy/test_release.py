import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release


class PilotTests(unittest.TestCase):
    def test_selects_main_only(self):
        main = dict(head_branch="main", event="push", head_repository={"full_name": release.REPO},
                    path=".github/workflows/test.yml", conclusion="success", head_sha="b" * 40)
        for diff in (dict(event="pull_request"), dict(head_branch="dev"), dict(head_repository=None),
                     dict(conclusion="failure"), dict(path="other.yml")):
            with patch.object(release, "fetch", return_value={"workflow_runs": [main | diff, main]}):
                self.assertEqual(release.candidate(), main)

    def test_checksum_bound_to_commit(self):
        run = dict(id=4, run_attempt=1, head_sha="b" * 40)
        job = dict(name="pilot-sha256-" + "c" * 64, head_sha=run["head_sha"], conclusion="success")
        with patch.object(release, "fetch", return_value={"jobs": [job]}):
            self.assertEqual(release.receipt(run), "c" * 64)
            job["head_sha"] = "d" * 40
            with self.assertRaises(ValueError):
                release.receipt(run)

    def test_web_settings(self):
        with tempfile.TemporaryDirectory() as folder:
            site = Path(folder)
            file = site / "app.js"
            cfg = {k: "client-public" for k in release.REQUIRED}
            cfg["ORIGIN"] = "https://pilot.example.org"
            file.write_text(json.dumps(["SECUREHER_CONFIG_" + k + "__" for k in release.REQUIRED]
                                       + ["https://secureher-pilot.invalid"]))
            release.configure_web(site, cfg)
            self.assertEqual(json.loads(file.read_text()), list(cfg.values()))
            file.write_text("SECUREHER_CONFIG_JWT_SECRET__")
            with self.assertRaises(ValueError):
                release.configure_web(site, cfg)

    def test_resume_after_database_restore(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            current = root / "current"
            release_dir = root / "releases" / "pilot-1-1"
            release_dir.mkdir(parents=True)
            current.symlink_to(release_dir, target_is_directory=True)
            pending = root / "waiting-for-database"
            with (patch.multiple(release, ROOT=root, CURRENT=current),
                  patch.object(release, "candidate", return_value={"id": 1, "run_attempt": 1}),
                  patch.object(release, "database_unavailable", side_effect=[True, True, False]),
                  patch.object(release.subprocess, "run"),
                  patch.object(release, "healthy", return_value=True)):
                release.deploy()
                self.assertTrue(pending.exists())
                release.deploy()
                self.assertFalse(pending.exists())

    def test_failed_update_restores_prior_release(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            cfg = root / "web.json"
            cfg.write_text("{}")
            old = root / "releases" / "pilot-1-1"
            old.mkdir(parents=True)
            current = root / "current"
            current.symlink_to(old, target_is_directory=True)

            def stage(tag, digest, dest):
                for name in ("api.jar", "ocr/read.cjs", "web/index.html", "web/sos.html",
                             "web/reports/details.html", "web/secureher-push.js"):
                    (dest / name).parent.mkdir(exist_ok=True, parents=True)
                    (dest / name).touch()

            run = dict(id=2, run_attempt=1, head_sha="e" * 40)
            with (patch.multiple(release, ROOT=root, CURRENT=current, PUBLIC=cfg),
                  patch.object(release, "candidate", return_value=run),
                  patch.object(release, "database_unavailable", return_value=False),
                  patch.object(release, "receipt", return_value="digest"),
                  patch.object(release, "download", side_effect=stage),
                  patch.object(release, "configure_web"),
                  patch.object(release.subprocess, "run"),
                  patch.object(release, "healthy", side_effect=[False, True])):
                with self.assertRaises(RuntimeError):
                    release.deploy()
                self.assertEqual(current.resolve(), old)


if __name__ == "__main__":
    unittest.main()
