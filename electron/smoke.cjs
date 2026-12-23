const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { nativeImage } = require("electron");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(label, fn, ms = 30000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (e) {
      last = e;
    }
    await sleep(150);
  }
  throw Error("Timeout " + label + (last ? " " + last.message : ""));
}
exports.smoke = async function ({
  app,
  main,
  store,
  runProject,
  comparison,
  exportRun,
  cancel,
}) {
  let revision = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/slow") {
      res.writeHead(200, { "content-type": "text/html" });
      res.write("<body>slow");
      return;
    }
    if (req.url === "/fail") {
      res.writeHead(500, { "content-type": "text/html" });
      res.end("<h1>Fixture 500</h1>");
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(
      `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ViewCheck fixture</title><style>body{margin:0;background:${revision ? "#c4eedf" : "#e4ebfb"}}h1{font:28px sans-serif}.wide{width:${revision ? "200" : "700"}px;background:#d36;height:80px}.clip{overflow:hidden;width:60px;white-space:nowrap}.bottom-marker{position:fixed;left:20px;bottom:24px;width:26px;height:12px;background:#ed1c24;z-index:100}</style><h1>Fixture revision ${revision}</h1><div class="wide"></div><p class="clip">This content is visibly clipped by design</p><a href="#missing">missing</a><div class="bottom-marker"></div><script>console.error('fixture error');</script></html>`,
    );
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const evaluate = (code) => main.webContents.executeJavaScript(code);
  try {
    await until("renderer loaded", () =>
      evaluate("!!window.viewcheck && !!document.querySelector('h1')"),
    );
    await until("first-run guide", () =>
      evaluate("!!document.querySelector('dialog[open] #guide-title')"),
    );
    // Walk through all four guide steps and ensure completion persists.
    for (let i = 0; i < 3; i++)
      await evaluate(
        "Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent.includes('下一步')).click()",
      );
    await evaluate(
      "Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='开始使用').click()",
    );
    await until(
      "guide dismissal persisted",
      () => store.state.guideDismissed === true,
    );
    await evaluate("document.querySelector('.footer-action').click()");
    await until("guide reopened", () =>
      evaluate("!!document.querySelector('dialog[open] #guide-title')"),
    );
    await evaluate(
      "Array.from(document.querySelectorAll('dialog button')).find(b=>b.textContent==='跳过引导').click()",
    );
    await evaluate("document.querySelector('.version-action').click()");
    await until("development update UI", () =>
      evaluate(
        "!!document.querySelector('dialog[open] #update-title') && document.querySelector('dialog').innerText.includes('手动下载')",
      ),
    );
    await evaluate(
      "document.querySelector('dialog button[aria-label=关闭更新]').click()",
    );
    const payload = {
      name: "Smoke fixture",
      url: base,
      viewports: [
        { label: "手机", width: 390, height: 844 },
        { label: "桌面", width: 1440, height: 900 },
      ],
    };
    const pid = await evaluate(
      "window.viewcheck.saveProject(" + JSON.stringify(payload) + ")",
    );
    const first = await evaluate(
      "window.viewcheck.run(" + JSON.stringify(pid) + ")",
    );
    const firstRun = store.pickRun(first);
    assert.equal(firstRun.status, "complete", JSON.stringify(firstRun));
    assert.equal(firstRun.results.length, 2);
    const mobile = firstRun.results.find((r) => r.viewport.width === 390);
    console.log("Initial mobile issues", JSON.stringify(mobile.issues));
    assert(
      mobile.issues.some((i) => i.kind === "overflow"),
      "overflow not diagnosed",
    );
    assert(
      mobile.issues.some((i) => i.kind === "clipping"),
      "clipping not diagnosed",
    );
    assert(
      mobile.issues.some((i) => i.kind === "console"),
      "console error not diagnosed",
    );
    assert(
      mobile.issues.some((i) => i.kind === "anchor"),
      "anchor not diagnosed",
    );
    const image = nativeImage.createFromDataURL(
      await evaluate(
        "window.viewcheck.image(" + JSON.stringify(first) + ",'390x844')",
      ),
    );
    assert.deepEqual(image.getSize(), { width: 390, height: 844 });
    const bottomMarker = (img, width, height) => {
      const pixels = img.toBitmap();
      // The overflow fixture intentionally creates a native horizontal scrollbar.
      // On Windows it can reserve up to 20px. Check the 12px marker in the expected
      // band (always below the runner's 720px display boundary), not the scrollbar.
      const isRed = offset => pixels[offset + 2] > 220 && pixels[offset + 1] < 60 && pixels[offset] < 80;
      let rows = 0;
      for (let y = height - 60; y < height - 24; y++) {
        const offset = (y * width + 30) * 4;
        if (isRed(offset) && isRed((y * width + 35) * 4)) rows++;
      }
      assert(rows >= 10, "bottom marker missing or distorted: "+rows+" matching rows");
    };
    bottomMarker(image, 390, 844);
    const desktop = nativeImage.createFromDataURL(
      await evaluate("window.viewcheck.image(" + JSON.stringify(first) + ",'1440x900')")
    );
    assert.deepEqual(desktop.getSize(), { width: 1440, height: 900 });
    bottomMarker(desktop, 1440, 900);
    console.log("PASS: true 390x844 and 1440x900 PNG dimensions, bottom-edge markers preserved");
    await main.loadFile(path.join(__dirname, "../dist/index.html"));
    await until("real renderer screenshot result", () =>
      evaluate(
        "document.body.innerText.includes('Smoke fixture') && document.body.innerText.includes('验收结果') && !!document.querySelector('.image-grid img')",
      ),
    );
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='设为基准').click()",
    );
    await until(
      "baseline saved",
      () => store.pickProject(pid).baselineId === first,
    );
    revision = 1;
    await until("rerun enabled", () =>
      evaluate(
        "!!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('重新验收')&&!b.disabled)",
      ),
    );
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('重新验收')).click()",
    );
    await until(
      "second capture finished",
      () =>
        store.state.runs[0].id !== first &&
        store.state.runs[0].status === "complete",
    );
    const second = store.state.runs[0];
    assert(
      !second.results[0].issues.some((i) => i.kind === "overflow"),
      "resolved overflow persists",
    );
    const diff = await comparison(second.id, first, "390x844");
    assert(diff && diff.percent > 1, "pixel comparison missing");
    console.log("UI before/after real screenshot", diff.percent);
    await until("comparison UI", () =>
      evaluate(
        "!!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='对照'&&!b.disabled)",
      ),
    );
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='对照').click()",
    );
    await until("two actual images", () =>
      evaluate("document.querySelectorAll('.image-grid img').length===2"),
    );
    const screenshot = await main.webContents.capturePage();
    const uiPath = path.join(app.getPath("userData"), "ui-smoke.png");
    await fs.writeFile(uiPath, screenshot.toPNG());
    console.log("UI screenshot:", uiPath);
    assert(
      await evaluate("document.documentElement.scrollWidth <= innerWidth"),
      "app layout overflow",
    );
    const folder = await exportRun(second.id, first, app.getPath("userData"));
    const contents = await fs.readdir(folder);
    assert(contents.includes("report.md"));
    assert(contents.includes("current-390x844.png"));
    assert(contents.includes("baseline-390x844.png"));
    assert(contents.includes("diff-390x844.png"));
    assert.match(
      await fs.readFile(path.join(folder, "report.md"), "utf8"),
      /变化像素/,
    );
    const failId = await evaluate(
      "window.viewcheck.saveProject(" +
        JSON.stringify({
          ...payload,
          name: "HTTP fixture",
          url: base + "/fail",
          viewports: [payload.viewports[0]],
        }) +
        ")",
    );
    const failed = store.pickRun(await runProject(failId));
    assert.equal(failed.results[0].httpStatus, 500);
    assert(failed.results[0].issues.some((x) => x.kind === "http"));
    await assert.rejects(() =>
      evaluate(
        "window.viewcheck.baseline(" +
          JSON.stringify(failId) +
          "," +
          JSON.stringify(failed.id) +
          ")",
      ),
    );
    const cancelId = await evaluate(
      "window.viewcheck.saveProject(" +
        JSON.stringify({
          ...payload,
          name: "Cancel fixture",
          url: base + "/slow",
          viewports: [payload.viewports[0]],
        }) +
        ")",
    );
    const pending = runProject(cancelId);
    await sleep(300);
    cancel();
    assert.equal(store.pickRun(await pending).status, "cancelled");
    await assert.rejects(() =>
      evaluate(
        "window.viewcheck.saveProject(" +
          JSON.stringify({ ...payload, url: "file:///tmp" }) +
          ")",
      ),
    );
    console.log(
      "PASS: native renderer, 2 real Chromium captures, overflow fix, actual screenshot/diff, UI baseline/compare, local export, HTTP 500, cancellation and protocol validation",
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
};
