import json
import os
import shutil
import yaml
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
TOOL = ROOT / "tools/integrate-dev"


class Workflow(unittest.TestCase):
    def test_ports(self):
        compose = (ROOT / "docker-compose.yml.example").read_text()
        self.assertEqual([line.strip() for line in compose.splitlines() if "ports:" in line],
                         ['ports: ["0.0.0.0:8017:8000"]', 'ports: ["0.0.0.0:8018:8000"]'])
        services = compose.split("\nservices:\n", 1)[1]
        for name, port in (("lan", 8017), ("openwrt", 8018)):
            body = services.split(f"  ibookkeeping-{name}:\n", 1)[1].split("\n  ibookkeeping-", 1)[0]
            self.assertIn(f'ports: ["0.0.0.0:{port}:8000"]', body)
        self.assertNotIn("5432", compose)
        self.assertNotIn("network_mode:", compose)

        services = yaml.safe_load(compose)["services"]
        self.assertEqual(set(services), {"ibookkeeping-lan", "ibookkeeping-openwrt",
                                         "ibookkeeping-scheduler"})
        shared = {"IBOOK_HOSTS": "${IBOOK_HOSTS:?}", "IBOOK_SECRET": "${IBOOK_SECRET:?}",
                  "IBOOK_DB_PASSWORD": "${IBOOK_DB_PASSWORD:?}",
                  "IBOOK_DB_HOST": "/var/run/postgresql"}
        extra = {"lan": {"IBOOK_LAN_HTTP": "1", "IBOOK_HTTPS": "0"},
                 "openwrt": {"IBOOK_OPENWRT_PREFIX": "1", "IBOOK_HTTPS": "1"},
                 "scheduler": {"PGAPPNAME": "ibookkeeping-scheduler"}}
        for name, overrides in extra.items():
            service = services["ibookkeeping-" + name]
            self.assertEqual(service["environment"], shared | overrides)
            self.assertIs(service["read_only"], True)
            self.assertEqual(service["cap_drop"], ["ALL"])
            self.assertEqual(service["security_opt"], ["no-new-privileges:true"])
            self.assertEqual(service["tmpfs"], ["/tmp"])

    def test_integration(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            repo = root / "original"
            env = dict(os.environ, HOME=tmp, TMPDIR=tmp, XDG_CONFIG_HOME=tmp,
                       GIT_AUTHOR_NAME="Fixture", GIT_COMMITTER_NAME="Fixture",
                       GIT_AUTHOR_EMAIL="test@example.invalid",
                       GIT_COMMITTER_EMAIL="test@example.invalid")
            def git(*args, cwd=repo):
                return subprocess.check_output(["git", *args], cwd=cwd, env=env,
                                               stderr=subprocess.PIPE).decode().strip()

            git("init", "-q", "-b", "master", repo, cwd=root)
            workers = []
            # Seed the fixture in an independent repository. Master stays unborn.
            seed = root / "seed"
            git("init", "-q", "-b", "seed", seed, cwd=root)
            build = ("mkdir dist && cp ui/source dist/output && "
                     "if test -f ui/left && test -f ui/right; then echo merged >> dist/output; fi")
            (seed / "package.json").write_text(json.dumps(
                {"name": "fixture", "version": "1.0.0", "scripts": {"build": build}}))
            (seed / "package-lock.json").write_text(json.dumps({
                "name": "fixture", "version": "1.0.0", "lockfileVersion": 3,
                "packages": {"": {"name": "fixture", "version": "1.0.0"}}}))
            for name in ("ui/source", "dist/output"):
                path = seed / name
                path.parent.mkdir()
                path.write_text("fixture")
            (seed / ".gitignore").write_text("private-data\n")
            if not shutil.which("npm"):
                npm = root / "npm"
                npm.write_text("#!/bin/sh\ncase \"$*\" in\n"
                               "'ci --ignore-scripts --no-audit --no-fund --offline') exit 0;;\n"
                               f"'run build') {build};;\n*) exit 1;;\nesac\n")
                npm.chmod(0o755)
                env["PATH"] = str(root) + os.pathsep + env["PATH"]
            git("add", "--", "package.json", "package-lock.json", "ui/source", "dist/output", ".gitignore", cwd=seed)
            git("commit", "--allow-empty", "-qm", "baseline", cwd=seed)
            git("fetch", str(seed), "seed:refs/heads/dev")
            base = git("rev-parse", "dev")
            def worker(name, file, content):
                tree = root / name
                git("worktree", "add", "-qb", name, tree, base)
                (tree / file).parent.mkdir(exist_ok=True)
                (tree / file).write_text(content)
                git("add", file, cwd=tree)
                git("commit", "-qm", name, cwd=tree)
                (tree / "pending").write_text(name)
                git("add", "pending", cwd=tree)
                index = Path(git("rev-parse", "--absolute-git-dir", cwd=tree)) / "index"
                workers.append((index, index.read_bytes()))
                return git("rev-parse", "HEAD", cwd=tree)

            a = worker("a", "first", "a")
            b = worker("b", "tests/second", "b")
            conflict = worker("conflict", "first", "other")
            for name, action, message in (
                    ("private", "private-data", b"ignore audit"),
                    ("stale", "ui/source", b"dist content mismatch"),
                    ("manifest", "package.json", b"missing tracked package.json"),
                    ("link", "symlink", b"unexpected tree entry"),
                    ("gitlink", "module", b"unexpected tree entry")):
                tree = root / name
                git("worktree", "add", "-qb", name, tree, base)
                path = tree / action
                if name == "gitlink":
                    git("update-index", "--add", "--cacheinfo", f"160000,{base},{action}", cwd=tree)
                elif name == "manifest":
                    path.unlink()
                elif name == "link":
                    path.symlink_to("package.json")
                else:
                    path.write_text("changed")
                if name != "gitlink":
                    git("add", "-f", "--", action, cwd=tree)
                git("commit", "-qm", name, cwd=tree)
                git("revert", "--no-edit", "HEAD", cwd=tree)
                result = subprocess.run([TOOL, base, base, git("rev-parse", "HEAD", cwd=tree),
                                         "true"], cwd=repo, env=env, capture_output=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertEqual(git("rev-parse", "dev"), base)
            result = subprocess.run([TOOL, base, base, a, "true"], cwd=repo,
                                    env=env | {"GIT_INDEX_FILE": str(root / "index")},
                                    capture_output=True)
            self.assertIn(b"ordinary Git environment", result.stderr)
            signal = root / "running"
            release = root / "release"
            log = root / "tested"
            check = ("import pathlib,subprocess; "
                     f"open({str(log)!r},'a').write(subprocess.check_output("
                     "['git','rev-parse','HEAD']).decode())")
            def start(expected, candidate, script=check, feature_base=base):
                return subprocess.Popen([TOOL, expected, feature_base, candidate,
                                         sys.executable, "-c", script], cwd=repo, env=env,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

            hold = (check + f"\nimport time\npathlib.Path({str(signal)!r}).touch()"
                    f"\nwhile not pathlib.Path({str(release)!r}).exists(): time.sleep(.02)")
            first = start(base, a, hold)
            try:
                for _ in range(500):
                    if signal.exists() or first.poll() is not None:
                        break
                    time.sleep(.02)
                self.assertTrue(signal.exists())
                second = start(base, b)
            finally:
                release.touch()
            self.assertEqual(first.wait(15), 0)
            self.assertNotEqual(second.wait(15), 0)
            current = git("rev-parse", "dev")
            for script in ("raise SystemExit(1)", "open('dirty','w').close()"):
                self.assertNotEqual(start(current, b, script).wait(15), 0)
                self.assertEqual(git("rev-parse", "dev"), current)
            self.assertNotEqual(start(current, conflict).wait(15), 0)
            self.assertEqual(git("rev-parse", "dev"), current)
            self.assertNotEqual(start(current, b, feature_base=a).wait(15), 0)
            git("worktree", "add", "-q", root / "occupied", "dev")
            self.assertNotEqual(start(current, b).wait(15), 0)
            git("worktree", "remove", root / "occupied")
            self.assertEqual(start(current, b).wait(15), 0)
            tip = git("rev-parse", "dev")
            self.assertNotEqual(start(tip, b).wait(15), 0)
            self.assertEqual(log.read_text().splitlines().count(b), 1)
            self.assertIn(tip, log.read_text().splitlines())
            for sha, file, value in [(a, "first", "a"), (b, "tests/second", "b")]:
                git("merge-base", "--is-ancestor", sha, "dev")
                self.assertEqual(git("show", "dev:" + file), value)
            # Both parents build independently. Their combination changes the output.
            left = worker("left", "ui/left", "")
            right = worker("right", "ui/right", "")
            self.assertEqual(start(tip, left).wait(30), 0)
            current = git("rev-parse", "dev")
            result = subprocess.run([TOOL, current, base, right, "true"], cwd=repo,
                                    env=env, capture_output=True)
            self.assertIn(b"dist content mismatch", result.stderr)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(git("rev-parse", "dev"), current)
            for index, original in workers:
                self.assertEqual(index.read_bytes(), original)
            self.assertEqual(git("symbolic-ref", "HEAD"), "refs/heads/master")
            self.assertFalse((repo / ".git/index").exists())


if __name__ == "__main__":
    unittest.main()
