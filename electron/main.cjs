const {
  app,
  BrowserWindow,
  session,
  ipcMain,
  dialog,
  nativeImage,
  shell,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const {
  Store,
  project,
  key,
  match,
  difference,
  baselineEligible,
  reportMarkdown,
  url,
} = require("./core.cjs");
const { inspectScript } = require("./inspect.cjs");
const { createUpdater, acknowledgeUpdate } = require("./updater.cjs");
const uiPath = path.join(__dirname, "../dist/index.html");
const smoke = process.argv.includes("--smoke-test");
let main,
  store,
  active = null,
  loadError = null,
  updater = null,
  pendingWrites = 0;
if (smoke) {
  const os = require("node:os");
  const temp = require("node:fs").mkdtempSync(
    path.join(os.tmpdir(), "viewcheck-smoke-"),
  );
  app.setPath("userData", temp);
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.on("second-instance", () => {
  if (main && !main.isDestroyed()) {
    if (main.isMinimized()) main.restore();
    main.focus();
  }
});
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanError = (e) => String(e?.message || e).slice(0, 1000);
function progress(run) {
  if (main && !main.isDestroyed())
    main.webContents.send("vc:progress", {
      runId: run.id,
      done: run.results.length,
      total: run.viewports.length,
      viewport: run.viewports[run.results.length]
        ? key(run.viewports[run.results.length])
        : null,
      status: run.status,
    });
}
function ensureAvailable() {
  if (loadError) throw Error(loadError);
  if (!store) throw Error("本地数据尚未就绪");
}
function allowRemote(address) {
  try {
    url(address);
    return true;
  } catch {
    return false;
  }
}
function secureRemote(s) {
  s.setPermissionRequestHandler((_w, _permission, callback) => callback(false));
  s.setPermissionCheckHandler(() => false);
  s.on("will-download", (e) => e.preventDefault());
  s.webRequest.onBeforeRequest((details, callback) => {
    try {
      const protocol = new URL(details.url).protocol;
      callback({
        cancel: ![
          "http:",
          "https:",
          "ws:",
          "wss:",
          "data:",
          "blob:",
          "about:",
        ].includes(protocol),
      });
    } catch {
      callback({ cancel: true });
    }
  });
}
async function capture(run, view, controller) {
  const base = {
    url: run.url,
    viewport: view,
    issues: [],
    status: "failed",
    createdAt: new Date().toISOString(),
  };
  const s = session.fromPartition("viewcheck-" + randomUUID(), {
    cache: false,
  });
  secureRemote(s);
  const win = new BrowserWindow({
    show: false,
    useContentSize: true,
    frame: false,
    enableLargerThanScreen: true,
    width: view.width,
    height: view.height,
    minWidth: view.width,
    minHeight: view.height,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      session: s,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
      offscreen: true,
      webviewTag: false,
      enableWebSQL: false,
    },
  });
  controller.window = win;
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-attach-webview", (e) => e.preventDefault());
  const block = (e, legacy) => {
    if (!allowRemote(e.url || legacy)) e.preventDefault();
  };
  wc.on("will-navigate", block);
  wc.on("will-redirect", block);
  wc.on("will-frame-navigate", block);
  let httpStatus = null;
  const consoleIssues = [];
  s.webRequest.onCompleted((d) => {
    if (d.resourceType === "mainFrame") httpStatus = d.statusCode;
  });
  wc.on("console-message", (details, legacyLevel, message, line, sourceId) => {
    const level = details.level ?? legacyLevel;
    if ((level === "error" || level === 3) && consoleIssues.length < 30) {
      const text = String(details.message ?? message ?? "").slice(0, 500);
      const target = String(details.sourceId ?? sourceId ?? "").slice(0, 200);
      if (!consoleIssues.some((x) => x.message === text && x.target === target))
        consoleIssues.push({ kind: "console", message: text, target });
    }
  });
  let timeout;
  let phase = "初始化页面";
  try {
    const result = await Promise.race([
      (async () => {
        // Initial window creation may clamp bounds to the display (e.g. a
        // 720px-height Windows work area). Explicit content sizing after
        // construction preserves the requested viewport on a hidden OSR window.
        win.setMinimumSize(view.width, view.height);
        win.setContentSize(view.width, view.height);
        phase = "加载目标页面";
        await win.loadURL(run.url);
        if (controller.cancelled) throw Error("已取消");
        await delay(700);
        if (win.isDestroyed()) throw Error("窗口已关闭");
        phase = "检查页面布局";
        const data = await wc.executeJavaScriptInIsolatedWorld(999, [
          { code: inspectScript },
        ]);
        if (data.width !== view.width || data.height !== view.height)
          throw Error(
            "渲染视口与指定尺寸不一致：" + data.width + "x" + data.height,
          );
        phase = "获取原始截图";
        const image = await wc.capturePage();
        if (image.isEmpty()) throw Error("Chromium 未生成截图");
        let png = image.toPNG();
        let pixels = nativeImage.createFromBuffer(png);
        let size = pixels.getSize();
        if (size.width !== view.width || size.height !== view.height) {
          // Only downsample full screenshots rasterized at the reported DPR.
          // A monitor-clipped image or incorrect proportions must never be stretched.
          const dpr = data.dpr;
          if (!Number.isFinite(dpr) || dpr <= 1 ||
              Math.abs(size.width - view.width * dpr) > 1 ||
              Math.abs(size.height - view.height * dpr) > 1)
            throw Error("截图与指定尺寸不一致：" + size.width + "x" + size.height);
          png = pixels.resize({width:view.width,height:view.height,quality:"best"}).toPNG();
          size = nativeImage.createFromBuffer(png).getSize();
          if (size.width !== view.width || size.height !== view.height)
            throw Error("截图归一化尺寸不一致：" + size.width + "x" + size.height);
        }
        if (controller.cancelled) throw Error("已取消");
        const success = {
          ...base,
          status: "success",
          finalUrl: wc.getURL(),
          httpStatus,
          title: data.title,
          issues: [
            ...(Array.isArray(data.issues) ? data.issues : []),
            ...consoleIssues,
          ],
        };
        if (httpStatus >= 400)
          success.issues.unshift({
            kind: "http",
            message: "主文档返回 HTTP " + httpStatus,
          });
        const filename = store.imagePath(run.id, success);
        await fs.mkdir(path.dirname(filename), { recursive: true });
        await fs.writeFile(filename, png);
        return success;
      })(),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(Error(phase + "超时（20 秒）")),
          20000,
        );
      }),
    ]);
    return result;
  } catch (e) {
    return {
      ...base,
      error: controller.cancelled ? "已取消" : cleanError(e),
      status: controller.cancelled ? "cancelled" : "failed",
      httpStatus,
      issues: [...consoleIssues],
    };
  } finally {
    clearTimeout(timeout);
    if (!win.isDestroyed()) win.destroy();
    controller.window = null;
    void s.clearStorageData().catch(() => {});
    void s.closeAllConnections().catch(() => {});
  }
}
async function runProject(id) {
  ensureAvailable();
  if (active) throw Error("已有验收任务正在运行");
  const p = store.pickProject(id);
  const run = {
    id: randomUUID(),
    projectId: p.id,
    url: p.url,
    createdAt: new Date().toISOString(),
    status: "running",
    viewports: p.viewports.map((v) => ({ ...v })),
    results: [],
  };
  active = { cancelled: false, window: null };
  const controller = active;
  store.state.runs.unshift(run);
  try {
    await store.save();
    progress(run);
    for (const v of run.viewports) {
      if (controller.cancelled) break;
      run.results.push(await capture(run, v, controller));
      await store.save();
      progress(run);
    }
    run.status = controller.cancelled
      ? "cancelled"
      : run.results.every((x) => x.status === "success")
        ? "complete"
        : run.results.some((x) => x.status === "success")
          ? "partial"
          : "failed";
    await store.save();
    progress(run);
    return run.id;
  } finally {
    active = null;
  }
}
function result(run, view) {
  const r = run.results.find((x) => key(x.viewport) === view);
  if (!r) throw Error("视口记录不存在");
  return r;
}
async function comparison(runId, baseId, view, includeImage = true) {
  if (!baseId || runId === baseId) return null;
  const run = store.pickRun(runId),
    baseline = store.pickRun(baseId);
  if (run.projectId !== baseline.projectId) return null;
  const a = run.results.find((r) => key(r.viewport) === view),
    b = baseline.results.find((r) => key(r.viewport) === view);
  if (!match(a, b)) return null;
  const ia = nativeImage.createFromBuffer(
      await fs.readFile(store.imagePath(runId, a)),
    ),
    ib = nativeImage.createFromBuffer(
      await fs.readFile(store.imagePath(baseId, b)),
    );
  const sa = ia.getSize(),
    sb = ib.getSize();
  if (sa.width !== sb.width || sa.height !== sb.height) return null;
  const diff = difference(ib.toBitmap(), ia.toBitmap(), sa.width, sa.height);
  return {
    percent: diff.percent,
    pixels: diff.pixels,
    total: diff.total,
    ...(includeImage
      ? {
          image: nativeImage
            .createFromBitmap(diff.bitmap, {
              width: sa.width,
              height: sa.height,
            })
            .toDataURL(),
        }
      : {}),
  };
}
async function exportRun(runId, baseId, chosenPath) {
  const run = store.pickRun(runId),
    p = store.pickProject(run.projectId);
  const base = baseId
    ? store.state.runs.find((x) => x.id === baseId && x.projectId === p.id)
    : null;
  let parent = chosenPath;
  if (!parent) {
    const reply = await dialog.showOpenDialog(main, {
      title: "选择验收报告保存目录",
      properties: ["openDirectory", "createDirectory"],
    });
    if (reply.canceled) return null;
    parent = reply.filePaths[0];
  }
  const folder = await fs.mkdtemp(path.join(parent, "ViewCheck-report-"));
  const metrics = {};
  for (const r of run.results.filter((x) => x.status === "success")) {
    await fs.copyFile(
      store.imagePath(run.id, r),
      path.join(folder, "current-" + key(r.viewport) + ".png"),
    );
    const prev = base?.results.find((x) => match(x, r));
    if (prev) {
      await fs.copyFile(
        store.imagePath(base.id, prev),
        path.join(folder, "baseline-" + key(r.viewport) + ".png"),
      );
      const diff = await comparison(run.id, base.id, key(r.viewport));
      if (diff) {
        metrics[key(r.viewport)] = diff;
        await fs.writeFile(
          path.join(folder, "diff-" + key(r.viewport) + ".png"),
          Buffer.from(diff.image.split(",")[1], "base64"),
        );
      }
    }
  }
  await fs.writeFile(
    path.join(folder, "report.md"),
    reportMarkdown(p, run, base, metrics),
  );
  return folder;
}
function register() {
  const handlers = {
    "update-state": () => updater.state(),
    "update-action": (action) => updater.action(action),
    "guide-complete": async () => {
      ensureAvailable();
      if (!store.state.guideDismissed) {
        store.state.guideDismissed = true;
        await store.save();
      }
      return true;
    },
    state: () => {
      ensureAvailable();
      return store.state;
    },
    "save-project": async (raw) => {
      ensureAvailable();
      if (active) throw Error("请先结束验收任务");
      const old = raw?.id ? store.pickProject(raw.id) : null;
      const p = project(raw, old);
      if (old) {
        Object.assign(old, p);
      } else store.state.projects.push(p);
      await store.save();
      return p.id;
    },
    run: runProject,
    cancel: () => {
      if (active) {
        active.cancelled = true;
        if (active.window && !active.window.isDestroyed())
          active.window.destroy();
      }
      return true;
    },
    baseline: async (pId, rId) => {
      ensureAvailable();
      if (active) throw Error("请先结束验收任务");
      const p = store.pickProject(pId),
        r = store.pickRun(rId);
      if (r.projectId !== pId || !baselineEligible(r))
        throw Error("请选择本项目截图全部成功且无 HTTP 4xx/5xx 的运行作为基准");
      p.baselineId = r.id;
      await store.save();
      return true;
    },
    image: async (rId, v) => {
      ensureAvailable();
      const r = store.pickRun(rId);
      return (
        "data:image/png;base64," +
        (await fs.readFile(store.imagePath(r.id, result(r, v)))).toString(
          "base64",
        )
      );
    },
    compare: (r, b, v) => {
      ensureAvailable();
      return comparison(r, b, v);
    },
    export: (r, b) => {
      ensureAvailable();
      return exportRun(r, b);
    },
  };
  for (const [name, fn] of Object.entries(handlers))
    ipcMain.handle("vc:" + name, (event, ...args) => {
      if (
        !main ||
        event.sender !== main.webContents ||
        event.senderFrame !== main.webContents.mainFrame
      )
        throw Error("拒绝外部调用");
      if (
        updater?.isInstalling() &&
        [
          "save-project",
          "run",
          "baseline",
          "guide-complete",
          "export",
        ].includes(name)
      )
        throw Error("正在安装更新，请稍候。");
      if (
        ["save-project", "baseline", "guide-complete", "export"].includes(name)
      ) {
        pendingWrites++;
        return Promise.resolve()
          .then(() => fn(...args))
          .finally(() => pendingWrites--);
      }
      return fn(...args);
    });
}
function createMain() {
  main = new BrowserWindow({
    width: 1400,
    height: 950,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: "#f4f6f8",
    title: "ViewCheck",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  const wc = main.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e) => e.preventDefault());
  wc.on("will-redirect", (e) => e.preventDefault());
  wc.session.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  wc.session.setPermissionCheckHandler(() => false);
  main
    .loadFile(uiPath)
    .then(async () => {
      if (
        !process.argv.some((x) => x.startsWith("--viewcheck-update-ready=")) ||
        loadError
      )
        return;
      for (let i = 0; i < 40; i++) {
        if (
          !wc.isDestroyed() &&
          (await wc.executeJavaScript(
            "!!window.viewcheck && !!document.querySelector('h1')",
          ))
        ) {
          await acknowledgeUpdate();
          return;
        }
        await delay(100);
      }
    })
    .catch(console.error);
  main.on("closed", () => {
    main = null;
    if (active) {
      active.cancelled = true;
      if (active.window && !active.window.isDestroyed())
        active.window.destroy();
    }
  });
}
app.whenReady().then(async () => {
  store = new Store(path.join(app.getPath("userData"), "viewcheck-data"));
  try {
    await store.init();
  } catch (e) {
    loadError = cleanError(e);
  }
  updater = createUpdater({
    notify: (state) => {
      if (main && !main.isDestroyed())
        main.webContents.send("vc:update", state);
    },
    canInstall: () => !active && pendingWrites === 0 && !loadError,
  });
  register();
  createMain();
  if (smoke) {
    require("./smoke.cjs")
      .smoke({
        app,
        main,
        store,
        runProject,
        comparison,
        exportRun,
        cancel: () => {
          if (active) {
            active.cancelled = true;
            active.window?.destroy();
          }
        },
      })
      .then(() => app.exit(0))
      .catch((e) => {
        console.error(e);
        app.exit(1);
      });
  }
});
app.on("activate", () => {
  if (!main && !smoke) createMain();
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin" || smoke) app.quit();
});
