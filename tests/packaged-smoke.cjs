// Run on macOS after packaging: node tests/packaged-smoke.cjs /absolute/path/to/ViewCheck
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  http = require("node:http"),
  net = require("node:net");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bind = (s) =>
  new Promise((resolve, reject) => {
    s.once("error", reject);
    s.listen(0, "127.0.0.1", resolve);
  });
async function main() {
  const executable = process.argv[2];
  if (!executable || !path.isAbsolute(executable))
    throw Error("Specify the absolute packaged executable path");
  const profile = await fs.mkdtemp(
    path.join(os.tmpdir(), "viewcheck-package-smoke-"),
  );
  const fixture = http.createServer((_q, r) => {
    r.writeHead(200, { "content-type": "text/html" });
    r.end(
      "<!doctype html><meta name=viewport content='width=device-width'><body style='background:#dbf1ff'><div style='width:700px;height:30px;background:#1354b1'>packaged smoke</div></body>",
    );
  });
  const probe = net.createServer();
  await bind(fixture);
  await bind(probe);
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const child = spawn(
    executable,
    ["--user-data-dir=" + profile, "--remote-debugging-port=" + port],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  child.stderr.on("data", (d) => process.stderr.write(d));
  let ws;
  try {
    let target;
    for (let i = 0; i < 450; i++) {
      try {
        const list = await (
          await fetch("http://127.0.0.1:" + port + "/json/list")
        ).json();
        target = list.find(
          (x) => x.url.startsWith("file:") && x.url.includes("index.html"),
        );
        if (target) break;
      } catch {}
      await wait(200);
    }
    assert(target, "no packaged renderer");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    const pending = new Map();
    let seq = 0;
    ws.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (pending.has(d.id)) {
        const { resolve, reject } = pending.get(d.id);
        pending.delete(d.id);
        if (d.error || d.result?.exceptionDetails)
          reject(Error(JSON.stringify(d.error || d.result.exceptionDetails)));
        else resolve(d.result?.result?.value);
      }
    };
    const evaluate = (expression) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(
          JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: { expression, awaitPromise: true, returnByValue: true },
          }),
        );
        setTimeout(() => {
          if (pending.delete(id)) reject(Error("CDP timeout"));
        }, 25000).unref();
      });
    for (let i = 0; i < 450; i++) {
      if (
        await evaluate(
          "!!window.viewcheck&&!!document.body&&document.body.innerText.includes('ViewCheck')",
        )
      )
        break;
      await wait(100);
    }
    const name = await evaluate("document.title");
    assert.equal(name, "ViewCheck");
    const before = await evaluate("window.viewcheck.state()");
    const version=process.argv[3];
    if(version){
      const update=await evaluate("window.viewcheck.updateState()");
      assert.equal(update.currentVersion, version);
      assert.equal(update.status, executable.endsWith("-win-x64.exe")?"manual":"idle");
    }
    assert.equal(before.projects.length, 0, "test profile is not empty");
    const id = await evaluate(
      "window.viewcheck.saveProject(" +
        JSON.stringify({
          name: "Packaged QA",
          url: "http://127.0.0.1:" + fixture.address().port,
          viewports: [{ label: "手机", width: 390, height: 844 }],
        }) +
        ")",
    );
    const run = await evaluate(
      "window.viewcheck.run(" + JSON.stringify(id) + ")",
    );
    const state = await evaluate("window.viewcheck.state()");
    const record = state.runs.find((r) => r.id === run);
    assert.equal(record.status, "complete", JSON.stringify(record));
    assert(record.results[0].issues.some((i) => i.kind === "overflow"));
    const image = await evaluate(
      "window.viewcheck.image(" + JSON.stringify(run) + ",'390x844')",
    );
    assert(image.startsWith("data:image/png;base64,"));
    const png=Buffer.from(image.split(",")[1],"base64");
    assert.equal(png.toString("hex",0,8),"89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16),390);
    assert.equal(png.readUInt32BE(20),844);
    assert(
      (await fs.readdir(profile)).includes("viewcheck-data"),
      "app used unexpected profile",
    );
    console.log(
      "PASS: packaged native renderer and preload inspected disposable local page, image data/overflow verified, isolated profile",
    );
    // Give the actual browser process (including a portable launcher child) a
    // chance to exit normally before process-tree cleanup on the Windows runner.
    ws?.send(JSON.stringify({id:++seq,method:"Browser.close",params:{}}));
    await wait(500);
  } finally {
    ws?.close();
    if(process.platform==="win32"){
      try{require("node:child_process").execFileSync("taskkill.exe",["/PID",String(child.pid),"/T","/F"],{stdio:"ignore"});}catch{}
      if(executable.endsWith("-win-x64.exe"))try{require("node:child_process").execFileSync("taskkill.exe",["/IM","ViewCheck.exe","/T","/F"],{stdio:"ignore"});}catch{}
    }
    child.kill("SIGTERM");
    fixture.closeAllConnections();
    fixture.close();
    await new Promise((r) => {
      if (child.exitCode !== null) r();
      else {
        child.once("exit", r);
        setTimeout(r, 5000).unref();
      }
    });
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
