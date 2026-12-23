// Adapted for ViewCheck from FluentHaze Codex Pulse update implementation.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.macInstallTarget = macInstallTarget;
exports.macReplacementScript = macReplacementScript;
exports.prepareMacInstall = prepareMacInstall;
exports.macInstallHelperScript = macInstallHelperScript;
/** Prepare a verified bundle before quitting; a separate process replaces it after exit. */
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const promises_1 = require("node:fs/promises");
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const promises_2 = require("node:timers/promises");
const exec = (0, node_util_1.promisify)(node_child_process_1.execFile);
const bundleId = "io.github.fluenthaze.viewcheck";
const quote = (value) => `'${value.replace(/'/g, `'\\''`)}'`;
function macInstallTarget(executable) {
  const bundle = (0, node_path_1.dirname)(
    (0, node_path_1.dirname)((0, node_path_1.dirname)(executable)),
  );
  if (
    !bundle.endsWith(".app") ||
    (0, node_path_1.basename)((0, node_path_1.dirname)(executable)) !== "MacOS"
  )
    throw new Error("Invalid application location");
  // A mounted installer or App Translocation is never an installation destination.
  if (bundle.startsWith("/Volumes/") || bundle.includes("/AppTranslocation/"))
    throw new Error("请先将 ViewCheck 拖入应用程序，再检查更新。");
  return bundle;
}
async function validateBundle(path, version, arch) {
  if (!(await (0, promises_1.lstat)(path)).isDirectory())
    throw new Error("Invalid app bundle");
  const plist = (0, node_path_1.join)(path, "Contents", "Info.plist");
  const field = async (key) =>
    (
      await exec("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist])
    ).stdout.trim();
  if ((await field("CFBundleIdentifier")) !== bundleId)
    throw new Error("Unexpected app identity");
  if (version && (await field("CFBundleShortVersionString")) !== version)
    throw new Error("Unexpected app version");
  if (arch) {
    const executable = await field("CFBundleExecutable");
    if (executable !== "ViewCheck") throw new Error("Invalid app executable");
    // file ships with macOS; lipo is an Xcode/Command Line Tools shim.
    const result = await exec("/usr/bin/file", [
      "-b",
      (0, node_path_1.join)(path, "Contents", "MacOS", executable),
    ]);
    const cpu = arch === "x64" ? "x86_64" : "arm64";
    if (
      !result.stdout.includes("Mach-O") ||
      !new RegExp(`\\b${cpu}\\b`).test(result.stdout)
    )
      throw new Error("Unexpected app architecture");
  }
  await exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", path]);
}
/** Copy beside the destination, then rename with a rollback guard on the same filesystem. */
function macReplacementScript(payload, destination, signals) {
  return `#!/bin/sh
set -eu
payload=${quote(payload)}
destination=${quote(destination)}
parent=${quote((0, node_path_1.dirname)(destination))}
committed=0
stage=
backup=
cleanup() {
  if [ "$committed" -eq 0 ] && [ -n "$backup" ] && [ -d "$backup" ]; then
    # A failed rename must leave the previous app recoverable, even if rollback fails.
    if [ -e "$destination" ]; then /bin/rm -rf "$destination" || return; fi
    /bin/mv "$backup" "$destination" || return
  fi
  if [ -n "$stage" ]; then /bin/rm -rf "$stage"; fi
  ${signals ? `: > ${quote((0, node_path_1.join)(signals, "replacement-done"))}` : ""}
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
${signals ? `: > ${quote((0, node_path_1.join)(signals, "replacement-started"))}` : ""}
[ ! -L "$destination" ] || exit 1
if [ -e "$destination" ]; then
  [ -d "$destination" ] || exit 1
  [ "$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$destination/Contents/Info.plist")" = ${quote(bundleId)} ] || exit 1
fi
stage=$(/usr/bin/mktemp -d "$parent/.viewcheck-update.XXXXXX")
next="$stage/next.app"
backup="$stage/previous.app"
/usr/bin/ditto "$payload" "$next"
/usr/bin/codesign --verify --deep --strict "$next"
[ ! -L "$destination" ] || exit 1
if [ -e "$destination" ]; then /bin/mv "$destination" "$backup"; fi
/bin/mv "$next" "$destination"
${
  signals
    ? `: > ${quote((0, node_path_1.join)(signals, "installed"))}
count=0
while [ ! -f ${quote((0, node_path_1.join)(signals, "launch-ok"))} ]; do
  [ ! -f ${quote((0, node_path_1.join)(signals, "launch-failed"))} ] || exit 1
  count=$((count + 1))
  [ "$count" -le 60 ] || exit 1
  /bin/sleep 1
done`
    : ""
}
committed=1
`;
}
async function prepareMacInstall(options) {
  const { destination } = options;
  if (
    !["arm64", "x64"].includes(options.arch) ||
    !/^\d+\.\d+\.\d+$/.test(options.version)
  )
    throw new Error("Invalid update metadata");
  if (
    !(0, node_path_1.resolve)(destination).endsWith(".app") ||
    destination !== (0, node_path_1.resolve)(destination)
  )
    throw new Error("Invalid installation target");
  // Resolve parents once and reject symlink destinations rather than overwriting their referents.
  if (
    (await (0, promises_1.realpath)((0, node_path_1.dirname)(destination))) !==
    (0, node_path_1.dirname)(destination)
  )
    throw new Error("Installation parent is a symlink");
  const existing = await (0, promises_1.lstat)(destination).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (existing) await validateBundle(destination);
  const root = await (0, promises_1.mkdtemp)(
    (0, node_path_1.join)(options.temp, "viewcheck-install-"),
  );
  await (0, promises_1.chmod)(root, 0o700);
  const mount = (0, node_path_1.join)(root, "volume");
  const payload = (0, node_path_1.join)(root, "payload.app");
  let mounted = false;
  try {
    await (0, promises_1.mkdir)(mount);
    await exec(
      "/usr/bin/hdiutil",
      ["attach", "-readonly", "-nobrowse", "-mountpoint", mount, options.dmg],
      { timeout: 60_000 },
    );
    mounted = true;
    await exec(
      "/usr/bin/ditto",
      [(0, node_path_1.join)(mount, "ViewCheck.app"), payload],
      { timeout: 120_000 },
    );
    await validateBundle(payload, options.version, options.arch);
    await exec("/usr/bin/hdiutil", ["detach", mount], { timeout: 30_000 });
    mounted = false;
    const replace = (0, node_path_1.join)(root, "replace.sh");
    await (0, promises_1.writeFile)(
      replace,
      macReplacementScript(payload, destination, root),
      { mode: 0o600 },
    );
    await (0, promises_1.writeFile)(
      (0, node_path_1.join)(root, "error.scpt"),
      "on run argv\n  display alert (item 1 of argv) message (item 2 of argv)\nend run\n",
      { mode: 0o600 },
    );
    await (0, promises_1.access)(
      (0, node_path_1.dirname)(destination),
      node_fs_1.constants.W_OK,
    ).catch(() => {
      throw new Error("安装目录不可写，请手动下载替换应用。");
    });
    return {
      dispose: () => (0, promises_1.rm)(root, { recursive: true, force: true }),
      async start(parentPid) {
        if (!Number.isSafeInteger(parentPid) || parentPid <= 1)
          throw new Error("Invalid parent PID");
        const helper = (0, node_path_1.join)(root, "install.sh");
        const ready = (0, node_path_1.join)(root, "ready");
        await (0, promises_1.writeFile)(
          helper,
          macInstallHelperScript({
            root,
            destination,
            parentPid,
            failureTitle: options.failureTitle,
            failureMessage: options.failureMessage,
            userData: options.userData,
          }),
          { mode: 0o600 },
        );
        const child = (0, node_child_process_1.spawn)("/bin/sh", [helper], {
          detached: true,
          stdio: "ignore",
        });
        let failed = false;
        child.on("error", () => {
          failed = true;
        });
        child.on("exit", () => {
          failed = true;
        });
        child.unref();
        for (let attempt = 0; attempt < 50; attempt++) {
          if (failed) throw new Error("Installer helper failed to start");
          try {
            await (0, promises_1.readFile)(ready);
            return;
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
          }
          await (0, promises_2.setTimeout)(100);
        }
        child.kill();
        throw new Error("Installer helper did not become ready");
      },
    };
  } catch (error) {
    if (mounted) {
      await exec("/usr/bin/hdiutil", ["detach", mount], { timeout: 30_000 })
        .then(() => {
          mounted = false;
        })
        .catch(() => {});
    }
    // Never recursively clean a volume that could not be unmounted.
    if (!mounted)
      await (0, promises_1.rm)(root, { recursive: true, force: true });
    throw error;
  }
}
/** The replacement process retains its backup until this ordinary-user helper opens the new app. */
function macInstallHelperScript(options) {
  const { root, destination, parentPid } = options;
  const replace = (0, node_path_1.join)(root, "replace.sh");
  return `#!/bin/sh
set -eu
job=
cleanup() {
  if [ -n "$job" ]; then
    : > ${quote((0, node_path_1.join)(root, "launch-failed"))}
    count=0
    # The replacement subprocess may still be finishing; retain recovery files until it finishes.
    while /bin/kill -0 "$job" 2>/dev/null || { [ -f ${quote((0, node_path_1.join)(root, "replacement-started"))} ] && [ ! -f ${quote((0, node_path_1.join)(root, "replacement-done"))} ]; }; do
      count=$((count + 1))
      [ "$count" -le 75 ] || return
      /bin/sleep 1
    done
    wait "$job" 2>/dev/null || true
  fi
  /bin/rm -rf ${quote(root)}
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
fail() {
  /usr/bin/open -n ${quote(destination)} --args ${quote("--user-data-dir=" + options.userData)} >/dev/null 2>&1 || true
  /usr/bin/osascript ${quote((0, node_path_1.join)(root, "error.scpt"))} ${quote(options.failureTitle)} ${quote(options.failureMessage)} || true
  exit 1
}
: > ${quote((0, node_path_1.join)(root, "ready"))}
count=0
while /bin/kill -0 ${parentPid} 2>/dev/null; do
  count=$((count + 1))
  [ "$count" -le 120 ] || fail
  /bin/sleep 1
done
/bin/sh ${quote(replace)} &
job=$!
count=0
while [ ! -f ${quote((0, node_path_1.join)(root, "installed"))} ]; do
  if ! /bin/kill -0 "$job" 2>/dev/null; then wait "$job" || true; fail; fi
  count=$((count + 1))
  if [ "$count" -gt 180 ]; then /bin/kill "$job" 2>/dev/null || true; wait "$job" || true; fail; fi
  /bin/sleep 1
done
/usr/bin/nohup ${quote((0, node_path_1.join)(destination, "Contents", "MacOS", "ViewCheck"))} ${quote("--user-data-dir=" + options.userData)} ${quote("--viewcheck-update-ready=" + root)} >/dev/null 2>&1 &
restart=$!
count=0
while [ ! -f ${quote((0, node_path_1.join)(root, "launch-ok"))} ]; do
  count=$((count + 1))
  if ! /bin/kill -0 "$restart" 2>/dev/null || [ "$count" -gt 50 ]; then
    /bin/kill "$restart" 2>/dev/null || true
    /bin/sleep 1
    /bin/kill -9 "$restart" 2>/dev/null || true
    : > ${quote((0, node_path_1.join)(root, "launch-failed"))}
    break
  fi
  /bin/sleep 1
done
# The replacement process commits or rolls back before cleanup and recovery launch.
wait "$job" || fail
`;
}
