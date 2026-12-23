import { useEffect, useRef, useState } from "react";
import type { UpdateState } from "./types";
type Action = "check" | "download" | "install" | "manual";
const descriptions: Record<UpdateState["status"], string> = {
  idle: "检查 GitHub 官方发布，获取适用于当前系统的版本。",
  manual: "此运行环境不支持应用内安装。请前往官方发布页手动下载。",
  checking: "正在查询官方发布版本及安装清单…",
  latest: "当前已是最新稳定版本。",
  available: "检测到新版本。可先下载并验证安装包，再决定何时重启。",
  downloading: "正在下载并校验安装包，请保持网络连接。",
  downloaded: "安装包已校验。安装后会自动重新启动，项目和截图保留在本机。",
  installing: "正在准备安全替换，请勿强制退出应用。",
  error: "更新未完成。当前版本仍可使用，请重试或从官方发布页手动下载。",
};
export function UpdatePanel({
  state,
  close,
  busy,
}: {
  state: UpdateState;
  close: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function act(action: Action) {
    setPending(true);
    setMessage("");
    try {
      await window.viewcheck.updateAction(action);
    } catch (e) {
      setMessage(
        String(e).replace(/^Error invoking remote method '[^']+': Error: /, ""),
      );
    } finally {
      setPending(false);
    }
  }
  const active = ["checking", "downloading", "installing"].includes(
    state.status,
  );
  const action =
    state.status === "available"
      ? "download"
      : state.status === "downloaded"
        ? "install"
        : "check";
  const button =
    action === "download"
      ? "下载更新"
      : action === "install"
        ? "安装并重启"
        : "检查更新";
  return (
    <dialog
      ref={ref}
      className="modal update-modal"
      aria-labelledby="update-title"
      onCancel={(e) => {
        e.preventDefault();
        if (state.status !== "installing") close();
      }}
    >
      <div className="modal-top">
        <span className="modal-kicker">VIEWCHECK　/　应用更新</span>
        <button
          disabled={state.status === "installing"}
          className="icon-button"
          aria-label="关闭更新"
          onClick={close}
        >
          ×
        </button>
      </div>
      <div className="update-hero">
        <span
          className={
            "update-symbol " +
            (state.status === "downloaded" || state.status === "latest"
              ? "done"
              : "")
          }
        >
          {state.status === "latest" || state.status === "downloaded"
            ? "✓"
            : "↻"}
        </span>
        <div>
          <h2 id="update-title">ViewCheck v{state.currentVersion}</h2>
          <p>
            {state.version ? "发现版本 v" + state.version : "本地开发者工具"}
          </p>
        </div>
      </div>
      <div className="update-status" role="status">
        <b>
          {
            {
              idle: "更新检查",
              manual: "手动下载",
              checking: "检查中",
              latest: "已是最新版",
              available: "新版本可用",
              downloading: "下载进行中",
              downloaded: "等待安装",
              installing: "准备安装",
              error: "更新失败",
            }[state.status]
          }
        </b>
        <p>{descriptions[state.status]}</p>
        {state.status === "downloading" && (
          <div className="update-progress">
            <progress max={100} value={state.percent ?? 0} />
            <span>{Math.floor(state.percent ?? 0)}%</span>
          </div>
        )}
        {(message || state.error) && (
          <p className="update-error">{message || state.error}</p>
        )}
      </div>
      <div className="modal-actions">
        <button
          className="text-button"
          onClick={() => void act("manual")}
          disabled={state.status === "installing"}
        >
          官方发布页 ↗
        </button>
        <span className="modal-space" />
        {state.status === "manual" ? (
          <button className="primary" onClick={close}>
            完成
          </button>
        ) : (
          <button
            className="primary"
            disabled={pending || active || (action === "install" && busy)}
            onClick={() => void act(action)}
          >
            {button}
          </button>
        )}
      </div>
      <p className="update-note">
        仅从 FluentHaze/ViewCheck
        稳定发布检查更新；不会自动安装，也不会上传你的验收数据。
      </p>
    </dialog>
  );
}
