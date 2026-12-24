// Mac-only real signed fixture rollback. Args are old and new .app paths; neither is modified.
const assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
const { execFile, spawn } = require("node:child_process"),
  { promisify } = require("node:util");
const { macReplacementScript } = require("../electron/mac-install.cjs");
const exec = promisify(execFile),
  delay = (ms) => new Promise((r) => setTimeout(r, ms));
const version = async (app) =>
  (
    await exec("/usr/libexec/PlistBuddy", [
      "-c",
      "Print CFBundleShortVersionString",
      path.join(app, "Contents/Info.plist"),
    ])
  ).stdout.trim();
async function main() {
  const [old, next, oldVersion = "0.1.1", newVersion = "0.1.2"] = process.argv.slice(2);
  assert(path.isAbsolute(old) && path.isAbsolute(next));
  assert.equal(await version(old), oldVersion);
  assert.equal(await version(next), newVersion);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "viewcheck-rollback-")),
    dest = path.join(root, "QA's ViewCheck.app"),
    signals = path.join(root, "signals");
  try {
    await fs.mkdir(signals);
    await exec("/usr/bin/ditto", [old, dest]);
    await fs.writeFile(
      path.join(root, "replace.sh"),
      macReplacementScript(next, dest, signals),
      { mode: 0o600 },
    );
    const child = spawn("/bin/sh", [path.join(root, "replace.sh")], {
      stdio: "inherit",
    });
    const exited = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    let completed = false;
    for (let i = 0; i < 180; i++) {
      if (
        await fs.stat(path.join(signals, "installed")).then(
          () => true,
          () => false,
        )
      ) {
        completed = true;
        break;
      }
      if (child.exitCode !== null) break;
      await delay(500);
    }
    assert(completed, "signed replacement did not reach installation stage");
    assert.equal(await version(dest), newVersion);
    await fs.writeFile(path.join(signals, "launch-failed"), "");
    assert.notEqual(await exited, 0, "failed launch must roll back");
    assert.equal(await version(dest), oldVersion);
    await exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", dest]);
    assert(
      !(await fs.readdir(root)).some((n) => n.startsWith(".viewcheck-update.")),
      "temporary stage remains",
    );
    console.log(
      "PASS: genuine signed candidate replaced in isolated path, failed startup receipt restored exact previous signed bundle, stage cleaned",
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
