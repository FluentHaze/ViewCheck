// Mac-only unpublished release fixture: node tests/mac-update-smoke.cjs path/to/0.1.1.app path/to/0.1.2.dmg
const assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  net = require("node:net");
const { execFile, spawn } = require("node:child_process"),
  { promisify } = require("node:util");
const exec = promisify(execFile),
  delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(label, fn, ms = 60000) {
  const end = Date.now() + ms;
  let error;
  while (Date.now() < end) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      error = e;
    }
    await delay(250);
  }
  throw Error(label + " timed out" + (error ? ": " + error.message : ""));
}
const plist = async (app) =>
  (
    await exec("/usr/libexec/PlistBuddy", [
      "-c",
      "Print CFBundleShortVersionString",
      path.join(app, "Contents/Info.plist"),
    ])
  ).stdout.trim();
async function debuggerPort() {
  const s = net.createServer();
  await new Promise((r, e) => s.once("error", e).listen(0, "127.0.0.1", r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}
async function launch(app, profile) {
  const port = await debuggerPort();
  const child = spawn(
    path.join(app, "Contents/MacOS/ViewCheck"),
    ["--user-data-dir=" + profile, "--remote-debugging-port=" + port],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  child.stderr.on("data", (d) => process.stderr.write(d));
  const target = await until(
    "actual packaged UI",
    async () => {
      const rows = await (
        await fetch("http://127.0.0.1:" + port + "/json/list")
      ).json();
      return rows.find(
        (t) => t.url.startsWith("file:") && t.url.includes("index.html"),
      );
    },
    20000,
  );
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, e) => {
    ws.onopen = r;
    ws.onerror = e;
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const data = JSON.parse(e.data);
    if (!pending.has(data.id)) return;
    const { r, j } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error || data.result?.exceptionDetails)
      j(Error(JSON.stringify(data.error || data.result.exceptionDetails)));
    else r(data.result?.result?.value);
  };
  const evaluate = (expression) =>
    new Promise((r, j) => {
      const id = ++seq;
      pending.set(id, { r, j });
      ws.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
      setTimeout(() => {
        if (pending.delete(id)) j(Error("CDP timeout"));
      }, 25000).unref();
    });
  await until("ViewCheck bridge", () =>
    evaluate("!!window.viewcheck&&!!document.querySelector('h1')"),
  );
  return { child, ws, evaluate };
}
async function stop(proc) {
  if (!proc) return;
  proc.ws.close();
  if (proc.child.exitCode === null) {
    proc.child.kill("SIGTERM");
    await new Promise((r) => {
      if (proc.child.exitCode !== null) r();
      else {
        proc.child.once("exit", r);
        setTimeout(r, 5000).unref();
      }
    });
  }
}
async function runningAt(app, profile) {
  const output = (await exec("/bin/ps", ["-ax", "-o", "pid=,command="])).stdout;
  return output
    .split("\n")
    .map((s) => s.trim().match(/^(\d+)\s+(.*)$/))
    .filter(Boolean)
    .filter(
      (m) =>
        m[2].startsWith(path.join(app, "Contents/MacOS/ViewCheck") + " ") &&
        m[2].includes("--user-data-dir=" + profile),
    )
    .map((m) => Number(m[1]));
}
async function main() {
  const [old, candidate, oldVersion = "0.1.1", newVersion = "0.1.2", arch = "arm64"] = process.argv.slice(2);
  assert.equal(process.platform, "darwin");
  assert.equal(process.arch, arch);
  assert(path.isAbsolute(old) && path.isAbsolute(candidate));
  assert.equal(await plist(old), oldVersion);
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "viewcheck-update-qa-"))),
    app = path.join(root, "ViewCheck.app"),
    profile = path.join(root, "profile");
  let proc = null;
  let succeeded = false;
  try {
    await fs.mkdir(profile);
    await exec("/usr/bin/ditto", [old, app]);
    await exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
    proc = await launch(app, profile);
    await until("first launch guide", () =>
      proc.evaluate("!!document.querySelector('dialog[open] #guide-title')"),
    );
    await proc.evaluate(
      "Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='跳过引导').click()",
    );
    const saved = await proc.evaluate(
      "window.viewcheck.saveProject(" +
        JSON.stringify({
          name: "Keep after update",
          url: "http://127.0.0.1:3333",
          viewports: [{ label: "手机", width: 390, height: 844 }],
        }) +
        ")",
    );
    assert(saved);
    await until(
      "guide persistence",
      async () =>
        JSON.parse(
          await fs.readFile(
            path.join(profile, "viewcheck-data/state.json"),
            "utf8",
          ),
        ).guideDismissed,
    );
    await stop(proc);
    proc = null;
    const dir = path.join(profile, "mac-update");
    await fs.mkdir(dir);
    const dmg = path.join(dir, "update.dmg");
    await fs.copyFile(candidate, dmg);
    const content = await fs.readFile(dmg);
    const metadata = {
      version: newVersion,
      tag: "v" + newVersion,
      files: [
        {
          url: `ViewCheck-${newVersion}-mac-${arch}.dmg`,
          sha512: crypto.createHash("sha512").update(content).digest("base64"),
          size: content.length,
        },
      ],
    };
    await fs.writeFile(path.join(dir, "ready.json"), JSON.stringify(metadata));
    proc = await launch(app, profile);
    assert.equal(
      (await proc.evaluate("window.viewcheck.updateState()")).status,
      "downloaded",
    );
    await proc.evaluate("document.querySelector('.version-action').click()");
    await until("downloaded update UI", () =>
      proc.evaluate(
        "!!Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='安装并重启'&&!b.disabled)",
      ),
    );
    // Real installed renderer invokes exact production updater. No live feed is contacted.
    await proc.evaluate(
      "Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='安装并重启').click()",
    );
    await until("old app exited", () => proc.child.exitCode !== null, 45000);
    proc.ws.close();
    proc = null;
    await until(
      "native bundle replaced",
      async () => (await plist(app)) === newVersion,
      45000,
    );
    const newPid = await until(
      "native restart in isolated profile",
      async () => {
        const ids = await runningAt(app, profile);
        return ids[0];
      },
      45000,
    );
    await until(
      "verified launch committed backup removal",
      async () =>
        !(await fs.readdir(root)).some((x) =>
          x.startsWith(".viewcheck-update."),
        ),
      60000,
    );
    await exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
    await delay(1500);
    assert(
      (await runningAt(app, profile)).includes(newPid),
      "new app exited unexpectedly",
    );
    process.kill(newPid, "SIGTERM");
    await until(
      "restart stopped",
      async () => !(await runningAt(app, profile)).length,
      15000,
    );
    proc = await launch(app, profile);
    const state = await proc.evaluate("window.viewcheck.state()");
    assert(state.guideDismissed);
    assert(
      state.projects.some(
        (p) => p.id === saved && p.name === "Keep after update",
      ),
    );
    assert.equal(
      (await proc.evaluate("window.viewcheck.updateState()")).currentVersion,
      newVersion,
    );
    assert(
      !(await proc.evaluate(
        "!!document.querySelector('dialog[open] #guide-title')",
      )),
    );
    succeeded = true;
    console.log(
      `PASS: ${arch} ${oldVersion} signed packaged UI restored verified fixture DMG, installed ${newVersion} via native helper, restart receipt committed replacement, settings/project/guide persisted`,
    );
  } finally {
    await stop(proc).catch(() => {});
    // Only kill the exact private test app executable and profile, never the user's app.
    for (const pid of await runningAt(app, profile).catch(() => []))
      try {
        process.kill(pid, "SIGTERM");
      } catch {}
    if (succeeded) await fs.rm(root, { recursive: true, force: true });
    else console.log("Failed fixture retained for diagnosis:", root);
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
