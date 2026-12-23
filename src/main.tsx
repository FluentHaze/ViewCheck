import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type {
  State,
  Project,
  Draft,
  Run,
  Progress,
  Diff,
  Viewport,
  UpdateState,
} from "./types";
import { Guide } from "./Guide";
import { UpdatePanel } from "./UpdatePanel";
import "./style.css";
const presets: Viewport[] = [
  { label: "桌面", width: 1440, height: 900 },
  { label: "平板", width: 1024, height: 768 },
  { label: "手机", width: 390, height: 844 },
];
const key = (v: Viewport) => v.width + "×" + v.height;
const apiKey = (v: Viewport) => v.width + "x" + v.height;
const blank = (): Draft => ({
  name: "",
  url: "http://localhost:3000",
  viewports: [...presets],
});
const date = (value: string) =>
  new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const states = {
  running: "验收中",
  complete: "已完成",
  partial: "部分失败",
  failed: "检测失败",
  cancelled: "已取消",
};
const labels: Record<string, string> = {
  overflow: "横向溢出",
  clipping: "可能裁切",
  console: "控制台错误",
  http: "HTTP 错误",
  anchor: "锚点未找到",
};
const errorText = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': Error: /,
    "",
  );
function App() {
  const [data, setData] = useState<State>({
    version: 1,
    projects: [],
    runs: [],
  });
  const [draft, setDraft] = useState<Draft>(blank);
  const [pid, setPid] = useState<string | null>(null);
  const [rid, setRid] = useState<string | null>(null);
  const [view, setView] = useState<string>("");
  const [images, setImages] = useState<{
    current: string | null;
    base: string | null;
    diff: Diff | null;
  }>({ current: null, base: null, diff: null });
  const [mode, setMode] = useState<"current" | "compare" | "diff">("current");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [customWidth, setCustomWidth] = useState("1280"),
    [customHeight, setCustomHeight] = useState("800");
  const [cfg, setCfg] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [update, setUpdate] = useState<UpdateState>({
    currentVersion: "0.1.2",
    status: "idle",
    platform: "mac",
  });
  const [imageLoading, setImageLoading] = useState(false);
  const selected = data.projects.find((p) => p.id === pid);
  const history = useMemo(
    () => data.runs.filter((r) => r.projectId === pid),
    [data, pid],
  );
  const run = history.find((r) => r.id === rid);
  const baseline = history.find((r) => r.id === selected?.baselineId);
  const result = run?.results.find((r) => apiKey(r.viewport) === view);
  const issues = run?.results.reduce((sum, r) => sum + r.issues.length, 0) ?? 0;
  const failed = run?.results.filter((r) => r.status !== "success").length ?? 0;
  const dirty =
    !selected || JSON.stringify(draft) !== JSON.stringify(toDraft(selected));
  const baselineMatch = !!(
    baseline &&
    run &&
    run.id !== baseline.id &&
    run.url === baseline.url &&
    result?.status === "success" &&
    baseline.results.some(
      (r) =>
        r.status === "success" &&
        apiKey(r.viewport) === view &&
        (r.finalUrl || r.url) === (result.finalUrl || result.url),
    )
  );
  function toDraft(p: Project): Draft {
    return { id: p.id, name: p.name, url: p.url, viewports: p.viewports };
  }
  async function read() {
    const value = await window.viewcheck.state();
    setData(value);
    return value;
  }
  function loadProject(p: Project, value = data) {
    setPid(p.id);
    setDraft(toDraft(p));
    const latest = value.runs.find((r) => r.projectId === p.id);
    selectRun(latest ?? null);
    setCfg(!latest);
    setError("");
    setNotice("");
  }
  function selectRun(r: Run | null) {
    setRid(r?.id ?? null);
    setView(r?.results[0] ? apiKey(r.results[0].viewport) : "");
    setMode("current");
  }
  useEffect(() => {
    let alive = true;
    window.viewcheck
      .state()
      .then((value) => {
        if (!alive) return;
        setData(value);
        if (!value.guideDismissed) setGuideOpen(true);
        const p = value.projects[0];
        if (p) loadProject(p, value);
      })
      .catch((e) => setError(errorText(e)));
    const off = window.viewcheck.onProgress((p) => setProgress(p));
    const offUpdate = window.viewcheck.onUpdate((value) => {
      if (alive) setUpdate(value);
    });
    window.viewcheck
      .updateState()
      .then((value) => {
        if (alive) setUpdate(value);
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
      off();
      offUpdate();
    };
  }, []);
  useEffect(() => {
    let alive = true;
    setImages({ current: null, base: null, diff: null });
    if (!run || !result || result.status !== "success") return;
    setImageLoading(true);
    (async () => {
      const current = await window.viewcheck.image(run.id, view);
      let base: string | null = null,
        diff: Diff | null = null;
      if (baselineMatch && baseline) {
        [base, diff] = await Promise.all([
          window.viewcheck.image(baseline.id, view),
          window.viewcheck.compare(run.id, baseline.id, view),
        ]);
      }
      if (alive) setImages({ current, base, diff });
    })()
      .catch((e) => {
        if (alive) setError(errorText(e));
      })
      .finally(() => {
        if (alive) setImageLoading(false);
      });
    return () => {
      alive = false;
      setImageLoading(false);
    };
  }, [rid, view, baseline?.id, baselineMatch]);
  function addProject() {
    if (busy) return;
    setPid(null);
    selectRun(null);
    setDraft(blank());
    setCfg(true);
    setNotice("");
    setError("");
  }
  function edit<T extends keyof Draft>(k: T, v: Draft[T]) {
    setDraft((prev) => ({ ...prev, [k]: v }));
  }
  function toggle(v: Viewport) {
    const exists = draft.viewports.some((x) => apiKey(x) === apiKey(v));
    if (exists)
      edit(
        "viewports",
        draft.viewports.filter((x) => apiKey(x) !== apiKey(v)),
      );
    else if (draft.viewports.length < 6)
      edit("viewports", [...draft.viewports, v]);
    else setError("最多选择 6 个视口");
  }
  function addCustom() {
    const width = Number(customWidth),
      height = Number(customHeight);
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 280 ||
      width > 2400 ||
      height < 300 ||
      height > 1800
    ) {
      setError("自定义尺寸：宽度 280–2400，高度 300–1800，均为整数");
      return;
    }
    if (draft.viewports.some((v) => v.width === width && v.height === height)) {
      setError("该尺寸已经存在");
      return;
    }
    if (draft.viewports.length >= 6) {
      setError("最多选择 6 个视口");
      return;
    }
    edit("viewports", [...draft.viewports, { label: "自定义", width, height }]);
    setError("");
  }
  async function saveOnly() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const id = await window.viewcheck.saveProject(draft);
      const state = await read();
      const p = state.projects.find((p) => p.id === id)!;
      setPid(id);
      setDraft(toDraft(p));
      setNotice("项目已保存");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const id = await window.viewcheck.saveProject(draft);
      const state = await read();
      const p = state.projects.find((p) => p.id === id)!;
      setPid(id);
      setDraft(toDraft(p));
      setProgress({
        runId: "",
        done: 0,
        total: p.viewports.length,
        viewport: apiKey(p.viewports[0]),
        status: "running",
      });
      const newRun = await window.viewcheck.run(id);
      const next = await read();
      selectRun(next.runs.find((x) => x.id === newRun) ?? null);
      setCfg(false);
      setNotice("验收记录已保存");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }
  async function markBaseline() {
    if (!pid || !run) return;
    setBusy(true);
    setError("");
    try {
      await window.viewcheck.baseline(pid, run.id);
      await read();
      setMode("current");
      setNotice("已设置基准。修改网页后重新验收，即可对比。");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function exportReport() {
    if (!run) return;
    setBusy(true);
    setError("");
    try {
      const folder = await window.viewcheck.export(
        run.id,
        baseline?.id ?? null,
      );
      if (folder) setNotice("报告已导出至 " + folder);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none">
              <rect width="64" height="64" rx="17" fill="#263fba" />
              <path
                d="M15 18a4 4 0 0 1 4-4h8M49 18a4 4 0 0 0-4-4h-8M15 45a4 4 0 0 0 4 4h8M49 45a4 4 0 0 1-4 4h-8"
                stroke="#fff"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M20 30.5 28.5 39 44 23.5"
                stroke="white"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div>
            <strong>ViewCheck</strong>
            <small>前端验收工具</small>
          </div>
        </div>
        <div className="sidebar-label">
          <span>工作空间</span>
          <span className="count">{data.projects.length}</span>
        </div>
        <button className="new-project" disabled={busy} onClick={addProject}>
          <span>＋</span> 新建项目
        </button>
        <div className="projects">
          {data.projects.map((p) => (
            <button
              key={p.id}
              className={"project-item " + (pid === p.id ? "active" : "")}
              onClick={() => loadProject(p)}
              disabled={busy}
            >
              <span className="project-avatar">
                {p.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="project-text">
                <b>{p.name}</b>
                <small>{p.url}</small>
              </span>
              {pid === p.id && <span className="selected-dot" />}
            </button>
          ))}
        </div>
        <div className="sidebar-footer">
          <div className="privacy">
            <span className="green-dot" /> 本地模式
          </div>
          <small>截图、报告和历史记录仅保存在本机</small>
          <button
            className="footer-action"
            disabled={busy}
            onClick={() => setGuideOpen(true)}
          >
            <span>ⓘ 使用引导</span>
            <span>›</span>
          </button>
          <button
            className="footer-action version-action"
            onClick={() => setUpdateOpen(true)}
          >
            <span>ViewCheck · v{update.currentVersion}</span>
            {["available", "downloaded"].includes(update.status) ? (
              <b className="update-badge">新版本</b>
            ) : (
              <span>↻ 检查更新</span>
            )}
          </button>
        </div>
      </aside>
      <main>
        <header className="header">
          <div className="breadcrumb">
            工作台 <span>/</span> {selected?.name || "新项目"}
          </div>
          <div className="local-badge">
            <span className="green-dot" /> 本地 Chromium
          </div>
        </header>
        <section className="workspace">
          <div className="page-heading">
            <div>
              <p className="eyebrow">VISUAL QUALITY ASSURANCE</p>
              <h1>{selected?.name || "创建验收项目"}</h1>
              <p className="subtitle">
                {selected?.url || "从真实渲染出发，验证 AI 修改的每一步。"}{" "}
              </p>
            </div>
            {selected && (
              <div className="heading-actions">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => setCfg(!cfg)}
                >
                  {cfg ? "收起设置" : "项目设置"}
                </button>
                <button
                  className="primary"
                  disabled={busy || !draft.viewports.length}
                  onClick={start}
                >
                  ▶ 重新验收
                </button>
              </div>
            )}
          </div>
          {error && (
            <div className="alert error" role="alert">
              <span>!</span>
              <div>{error}</div>
              <button aria-label="关闭错误" onClick={() => setError("")}>
                ×
              </button>
            </div>
          )}
          {notice && (
            <div className="alert success" role="status">
              <span>✓</span>
              <div>{notice}</div>
              <button aria-label="关闭提示" onClick={() => setNotice("")}>
                ×
              </button>
            </div>
          )}
          {(cfg || !selected) && (
            <section className="card settings">
              <div className="section-head">
                <div>
                  <h2>项目设置</h2>
                  <p>定义验收地址及要验证的屏幕尺寸。</p>
                </div>
                {selected && dirty && (
                  <span className="muted-badge">未保存</span>
                )}
              </div>
              <div className="form-grid">
                <label>
                  项目名称
                  <input
                    value={draft.name}
                    placeholder="例如：开源门户"
                    onChange={(e) => edit("name", e.target.value)}
                    disabled={busy}
                  />
                </label>
                <label>
                  网页地址
                  <input
                    value={draft.url}
                    placeholder="https:// / http://localhost:3000"
                    onChange={(e) => edit("url", e.target.value)}
                    disabled={busy}
                  />
                </label>
              </div>
              <div className="label-row">
                <b>验收视口</b>
                <small>已选 {draft.viewports.length} / 6</small>
              </div>
              <div className="presets">
                {presets.map((v, i) => (
                  <button
                    disabled={busy}
                    aria-pressed={draft.viewports.some(
                      (x) => apiKey(x) === apiKey(v),
                    )}
                    key={key(v)}
                    className={
                      "preset " +
                      (draft.viewports.some((x) => apiKey(x) === apiKey(v))
                        ? "chosen"
                        : "")
                    }
                    onClick={() => toggle(v)}
                  >
                    <span className={"device d" + i} />
                    <span>
                      <b>{v.label}</b>
                      <small>{key(v)} px</small>
                    </span>
                    <span className="checkmark">
                      {draft.viewports.some((x) => apiKey(x) === apiKey(v))
                        ? "✓"
                        : "＋"}
                    </span>
                  </button>
                ))}
              </div>
              {draft.viewports.some(
                (v) => !presets.some((p) => apiKey(p) === apiKey(v)),
              ) && (
                <div className="custom-tags">
                  {draft.viewports
                    .filter(
                      (v) => !presets.some((p) => apiKey(p) === apiKey(v)),
                    )
                    .map((v) => (
                      <button
                        disabled={busy}
                        className="chip"
                        key={apiKey(v)}
                        onClick={() => toggle(v)}
                      >
                        {key(v)} · 自定义 ×
                      </button>
                    ))}
                </div>
              )}
              <div className="custom-row">
                <span>自定义尺寸</span>
                <input
                  type="number"
                  aria-label="自定义宽度"
                  value={customWidth}
                  onChange={(e) => setCustomWidth(e.target.value)}
                  disabled={busy}
                />
                <span>×</span>
                <input
                  type="number"
                  aria-label="自定义高度"
                  value={customHeight}
                  onChange={(e) => setCustomHeight(e.target.value)}
                  disabled={busy}
                />
                <span>px</span>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={addCustom}
                >
                  ＋ 添加
                </button>
              </div>
              <div className="form-actions">
                <small>
                  每个视口独立加载，最长 20 秒；检测首屏和当前 DOM。
                </small>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={saveOnly}
                >
                  保存项目
                </button>
                <button
                  className="primary"
                  disabled={busy || !draft.viewports.length}
                  onClick={start}
                >
                  ▶ 开始验收
                </button>
              </div>
            </section>
          )}
          {progress && (
            <section className="card progress-card" aria-live="polite">
              <div>
                <h2>正在验收网页</h2>
                <p>
                  {progress.done}/{progress.total} ·{" "}
                  {progress.viewport ? progress.viewport + " 像素" : "保存结果"}
                </p>
              </div>
              <progress value={progress.done} max={progress.total} />
              <button
                className="secondary"
                onClick={() => void window.viewcheck.cancel()}
              >
                取消
              </button>
            </section>
          )}
          {run && (
            <>
              <section className="summary">
                <div className="metric">
                  <small>运行结果</small>
                  <strong className={"state-" + run.status}>
                    {states[run.status]}
                  </strong>
                  <span>{date(run.createdAt)}</span>
                </div>
                <div className="metric">
                  <small>发现问题</small>
                  <strong>
                    {issues}
                    <em> 项</em>
                  </strong>
                  <span>含潜在裁切和锚点提示</span>
                </div>
                <div className="metric">
                  <small>捕获成功</small>
                  <strong>
                    {run.results.filter((r) => r.status === "success").length}
                    <em> / {run.viewports.length}</em>
                  </strong>
                  <span>
                    {failed ? failed + " 个未成功" : "视口截图已保存"}
                  </span>
                </div>
                <div className="metric">
                  <small>当前基准</small>
                  <strong>
                    {baseline ? date(baseline.createdAt) : "未设置"}
                  </strong>
                  <span>
                    {baseline?.id === run.id
                      ? "当前运行即基准"
                      : "用于后续截图对照"}
                  </span>
                </div>
              </section>
              <section className="card result-card">
                <div className="section-head">
                  <div>
                    <h2>验收结果</h2>
                    <p>检查 URL：{run.url}</p>
                  </div>
                  <div className="result-actions">
                    <button
                      disabled={
                        busy ||
                        run.status !== "complete" ||
                        run.results.some((r) => (r.httpStatus ?? 0) >= 400) ||
                        baseline?.id === run.id
                      }
                      className="secondary"
                      title="所有视口截图成功且无 HTTP 4xx / 5xx 才可设为基准"
                      onClick={markBaseline}
                    >
                      {baseline?.id === run.id ? "✓ 当前基准" : "设为基准"}
                    </button>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={exportReport}
                    >
                      ↓ 导出报告
                    </button>
                  </div>
                </div>
                <div
                  className="view-tabs"
                  role="group"
                  aria-label="选择验收视口"
                >
                  {run.results.map((r) => (
                    <button
                      key={apiKey(r.viewport)}
                      onClick={() => {
                        setView(apiKey(r.viewport));
                        setMode("current");
                      }}
                      aria-pressed={view === apiKey(r.viewport)}
                      className={
                        view === apiKey(r.viewport) ? "tab active" : "tab"
                      }
                    >
                      <span
                        className={
                          r.status === "success"
                            ? "status-icon ok"
                            : "status-icon bad"
                        }
                      >
                        {r.status === "success" ? "✓" : "!"}
                      </span>
                      {r.viewport.label} <small>{key(r.viewport)}</small>
                      {r.issues.length > 0 && (
                        <b className="issue-count">{r.issues.length}</b>
                      )}
                    </button>
                  ))}
                </div>
                {result ? (
                  <div className="result-grid">
                    <div className="preview">
                      <div className="preview-top">
                        <div>
                          <b>真实页面截图</b>
                          <small>
                            {key(result.viewport)} px ·{" "}
                            {result.httpStatus
                              ? "HTTP " + result.httpStatus
                              : "HTTP 未知"}
                          </small>
                        </div>
                        <div
                          className="segmented"
                          role="group"
                          aria-label="截图显示模式"
                        >
                          <button
                            aria-pressed={mode === "current"}
                            onClick={() => setMode("current")}
                          >
                            当前
                          </button>
                          <button
                            aria-pressed={mode === "compare"}
                            disabled={!baselineMatch || !images.base}
                            onClick={() => setMode("compare")}
                          >
                            对照
                          </button>
                          <button
                            aria-pressed={mode === "diff"}
                            disabled={!images.diff}
                            onClick={() => setMode("diff")}
                          >
                            差异
                          </button>
                        </div>
                      </div>
                      {!baseline && (
                        <p className="hint">
                          设置一次完整运行作为基准，下一次可以直接进行像素对比。
                        </p>
                      )}
                      {baseline && baseline.id !== run.id && !baselineMatch && (
                        <p className="hint">
                          当前
                          URL、最终页面地址或视口与基准不一致，或截图未成功，无法对比。
                        </p>
                      )}
                      {images.diff && (
                        <p className="diff-hint">
                          变化像素{" "}
                          <strong>{images.diff.percent.toFixed(2)}%</strong> ·{" "}
                          {images.diff.pixels.toLocaleString()} /{" "}
                          {images.diff.total.toLocaleString()}（阈值 12）
                        </p>
                      )}
                      {imageLoading ? (
                        <div className="preview-placeholder">正在读取截图…</div>
                      ) : result.status !== "success" ? (
                        <div className="preview-placeholder">
                          截图未成功
                          <br />
                          <small>{result.error}</small>
                        </div>
                      ) : images.current ? (
                        <div
                          className={
                            "image-grid " + (mode === "compare" ? "two" : "")
                          }
                        >
                          {mode === "compare" && images.base && (
                            <figure>
                              <figcaption>
                                基准 · {baseline && date(baseline.createdAt)}
                              </figcaption>
                              <img src={images.base} alt="基准网页截图" />
                            </figure>
                          )}
                          <figure>
                            <figcaption>
                              {mode === "diff"
                                ? "红色区域为变化像素"
                                : "当前 · " + date(run.createdAt)}
                            </figcaption>
                            <img
                              src={
                                mode === "diff" && images.diff
                                  ? images.diff.image
                                  : images.current
                              }
                              alt={
                                mode === "diff" ? "像素差异图" : "当前网页截图"
                              }
                            />
                          </figure>
                        </div>
                      ) : (
                        <div className="preview-placeholder">没有可用截图</div>
                      )}
                    </div>
                    <aside className="issue-panel">
                      <div className="issue-header">
                        <h3>问题清单</h3>
                        <span>{result.issues.length} 项</span>
                      </div>
                      {result.error && (
                        <div className="issue-row">
                          <span className="flag danger">失败</span>
                          <p>{result.error}</p>
                        </div>
                      )}
                      {!result.issues.length && !result.error ? (
                        <div className="no-issues">
                          <span>✓</span>
                          <b>未发现检查范围内的问题</b>
                          <small>不代表已验证所有交互与设计。</small>
                        </div>
                      ) : (
                        result.issues.map((issue, i) => (
                          <div className="issue-row" key={i}>
                            <span
                              className={
                                "flag " +
                                (["console", "http", "overflow"].includes(
                                  issue.kind,
                                )
                                  ? "danger"
                                  : "")
                              }
                            >
                              {labels[issue.kind] || issue.kind}
                            </span>
                            <p>{issue.message}</p>
                            {issue.target && <code>{issue.target}</code>}
                          </div>
                        ))
                      )}
                      <p className="panel-note">
                        检测是客观证据，不等于设计评价；请结合页面实际需求确认。
                      </p>
                    </aside>
                  </div>
                ) : (
                  <div className="empty-mini">此次运行没有已完成视口。</div>
                )}
              </section>
            </>
          )}
          {selected && !run && !progress && (
            <section className="card empty">
              <div className="empty-icon">▣</div>
              <h2>还没有验收记录</h2>
              <p>
                选择视口并开始验收，ViewCheck 会保存真实首屏截图及问题清单。
              </p>
              <button className="primary" disabled={busy} onClick={start}>
                开始第一次验收
              </button>
            </section>
          )}
          {history.length > 0 && (
            <section className="card history">
              <div className="section-head">
                <div>
                  <h2>历史验收</h2>
                  <p>选择以前的运行，查看当时截图与问题。</p>
                </div>
                <span className="muted-badge">{history.length} 次</span>
              </div>
              {history.map((r) => (
                <button
                  className={"history-row " + (rid === r.id ? "current" : "")}
                  key={r.id}
                  onClick={() => selectRun(r)}
                  disabled={busy}
                >
                  <span className={"history-dot " + r.status} />
                  <span>
                    <b>{date(r.createdAt)}</b>
                    <small>{r.url}</small>
                  </span>
                  <span className="history-meta">
                    {r.results.length} 个视口 · {states[r.status]}
                  </span>
                  {baseline?.id === r.id && (
                    <span className="baseline-tag">基准</span>
                  )}
                  <span className="chevron">›</span>
                </button>
              ))}
            </section>
          )}
          {!selected && !run && (
            <section className="workflow">
              <div>
                <span>01</span>
                <b>捕获</b>
                <p>在不同屏幕尺寸下加载真实网页。</p>
              </div>
              <div>
                <span>02</span>
                <b>诊断</b>
                <p>定位布局异常、控制台错误与可疑裁切。</p>
              </div>
              <div>
                <span>03</span>
                <b>对照</b>
                <p>保存基准，比较修改后像素变化。</p>
              </div>
              <div>
                <span>04</span>
                <b>交付</b>
                <p>导出证据报告，让 Codex 继续修复。</p>
              </div>
            </section>
          )}
        </section>
      </main>
      {guideOpen && (
        <Guide
          close={() => {
            setGuideOpen(false);
            void window.viewcheck
              .guideComplete()
              .catch((e) => setError(errorText(e)));
          }}
        />
      )}
      {updateOpen && (
        <UpdatePanel
          state={update}
          busy={busy}
          close={() => setUpdateOpen(false)}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
