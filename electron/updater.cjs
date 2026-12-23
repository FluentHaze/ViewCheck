const { app, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { autoUpdater } = require("electron-updater");
const {
  MacUpdateDownload,
  newerMacVersion,
  selectMacAsset,
} = require("./mac-update.cjs");
const { prepareMacInstall, macInstallTarget } = require("./mac-install.cjs");
const { fetchUpdate } = require("./update-fetch.cjs");
const releases = "https://github.com/FluentHaze/ViewCheck/releases/latest";
const MAX_SIZE = 2 * 1024 ** 3;
function validateWindows(info, arch, current) {
  if (
    arch !== "x64" ||
    !newerMacVersion(info?.version, current) ||
    info.tag !== "v" + info.version
  )
    throw Error("更新版本或架构不正确");
  const expected = "ViewCheck-Setup-" + info.version + "-x64.exe";
  const rows = info.files;
  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    rows[0]?.url !== expected ||
    info.path !== expected
  )
    throw Error("安装包清单不正确");
  const f = rows[0];
  if (
    !/^[A-Za-z0-9+/]{86}==$/.test(f.sha512 || "") ||
    f.sha512 !== info.sha512 ||
    !Number.isSafeInteger(f.size) ||
    f.size < 1 ||
    f.size > MAX_SIZE
  )
    throw Error("安装包校验信息不可用");
}
function createUpdater({ notify, canInstall }) {
  const current = app.getVersion(),
    isMac = process.platform === "darwin",
    isWin = process.platform === "win32";
  const supported =
    app.isPackaged &&
    (isMac || (isWin && !process.env.PORTABLE_EXECUTABLE_FILE));
  let state = {
    currentVersion: current,
    status: supported ? "idle" : "manual",
    platform: isMac ? "mac" : isWin ? "win" : "other",
  };
  let pendingInfo = null,
    busy = false;
  const publish = (patch) => {
    state = { ...state, ...patch };
    notify(state);
  };
  const mac =
    isMac && supported
      ? new MacUpdateDownload(
          path.join(app.getPath("userData"), "mac-update"),
          process.arch,
          current,
          fetchUpdate,
          (p) => publish({ status: "downloading", percent: p }),
        )
      : null;
  const fail = (e) =>
    publish({
      status: "error",
      error: String(e?.message || e || "更新失败").slice(0, 300),
      percent: undefined,
    });
  if (supported) {
    // Never permit update discovery against a user-supplied feed or an injected endpoint.
    autoUpdater.setFeedURL({
      provider: "github",
      owner: "FluentHaze",
      repo: "ViewCheck",
      releaseType: "release",
    });
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.on("error", (e) => {
      if (busy) fail(e);
    });
    if (isWin)
      autoUpdater.on("download-progress", (p) =>
        publish({
          status: "downloading",
          percent: Math.max(0, Math.min(100, p.percent)),
        }),
      );
    if (isWin)
      autoUpdater.on("update-downloaded", () => {
        if (pendingInfo) publish({ status: "downloaded", percent: 100 });
      });
  }
  const restored = mac
    ? mac.restore().then((version) => {
        if (version) publish({ status: "downloaded", version, percent: 100 });
      })
    : Promise.resolve();
  app.once("before-quit", () => mac?.cancel());
  const action = async (action) => {
    if (action === "manual") {
      await shell.openExternal(releases);
      return state;
    }
    await restored;
    if (!supported || busy) return state;
    if (action === "check" && state.status !== "downloaded") {
      busy = true;
      pendingInfo = null;
      publish({
        status: "checking",
        error: undefined,
        version: undefined,
        percent: undefined,
      });
      try {
        const checked = await autoUpdater.checkForUpdates();
        if (!checked?.isUpdateAvailable) {
          publish({ status: "latest" });
          return state;
        }
        const info = checked.updateInfo;
        if (mac) selectMacAsset(info, process.arch, current);
        else validateWindows(info, process.arch, current);
        pendingInfo = info;
        publish({ status: "available", version: info.version });
      } catch (e) {
        fail(e);
      } finally {
        busy = false;
      }
      return state;
    }
    if (action === "download" && state.status === "available" && pendingInfo) {
      busy = true;
      publish({ status: "downloading", percent: 0, error: undefined });
      try {
        if (mac) await mac.download(pendingInfo);
        else await autoUpdater.downloadUpdate();
        publish({ status: "downloaded", percent: 100 });
      } catch (e) {
        fail(e);
      } finally {
        busy = false;
      }
      return state;
    }
    if (action === "install" && state.status === "downloaded") {
      if (!canInstall())
        throw Error("请等待当前验收和保存任务结束，再安装更新。");
      busy = true;
      publish({ status: "installing", error: undefined });
      try {
        if (mac) {
          const prepared = await prepareMacInstall({
            dmg: await mac.installerPath(),
            destination: macInstallTarget(app.getPath("exe")),
            version: state.version,
            arch: process.arch,
            temp: await fs.realpath(app.getPath("temp")),
            userData: app.getPath("userData"),
            failureTitle: "ViewCheck 更新安装失败",
            failureMessage:
              "已尝试恢复旧版本。请访问官方下载页，或检查安装目录权限。",
          });
          if (!canInstall()) {
            await prepared.dispose();
            throw Error("验收任务尚未结束");
          }
          try {
            await prepared.start(process.pid);
          } catch (e) {
            await prepared.dispose();
            throw e;
          }
          app.quit();
        } else autoUpdater.quitAndInstall(true, true);
      } catch (e) {
        fail(e);
        busy = false;
      }
      return state;
    }
    return state;
  };
  return {
    state: async () => {
      await restored;
      return state;
    },
    action,
    isInstalling: () => state.status === "installing",
  };
}
// A restart receipt is allowed only in the helper's private, account-owned system-temp directory.
// A remotely inspected page cannot invoke CLI flags or reach this local file operation.
async function acknowledgeUpdate() {
  const arg = process.argv.find((x) =>
    x.startsWith("--viewcheck-update-ready="),
  );
  if (!arg) return;
  const root = arg.slice("--viewcheck-update-ready=".length);
  const systemTemp = await fs.realpath(app.getPath("temp"));
  const info = await fs.lstat(root);
  if (
    !path.isAbsolute(root) ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    path.dirname(await fs.realpath(root)) !== systemTemp ||
    !/^viewcheck-install-[A-Za-z0-9]+$/.test(path.basename(root))
  )
    throw Error("Invalid installation receipt path");
  if (!(await fs.lstat(path.join(root, "ready"))).isFile())
    throw Error("Missing installation receipt marker");
  await fs.writeFile(path.join(root, "launch-ok"), "", {
    flag: "wx",
    mode: 0o600,
  });
}
module.exports = { createUpdater, acknowledgeUpdate, validateWindows };
