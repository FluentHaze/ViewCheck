import { useEffect, useRef, useState } from "react";
const steps = [
  {
    number: "01",
    title: "创建第一个验收项目",
    description:
      "输入网页地址（包括 localhost），选择桌面、平板、手机或自定义视口。ViewCheck 不读取 IDE 工程文件。",
    visual: ["项目名称", "http://localhost:3000", "1440 × 900　390 × 844"],
    tip: "从自己正在写的网页开始。",
  },
  {
    number: "02",
    title: "捕获真实渲染与检查结果",
    description:
      "开始验收后，内置 Chromium 分别加载每个尺寸，保存页面首屏的真实截图、横向溢出、可疑裁切、控制台异常及 HTTP 错误。",
    visual: ["桌面　✓ 已捕获", "手机　✓ 已捕获", "问题：横向溢出"],
    tip: "客观证据不是设计质量评分。",
  },
  {
    number: "03",
    title: "设定基准，验证修改效果",
    description:
      "确认一次成功运行后点击「设为基准」，改变页面并重新验收。查看相同 URL 和视口的前后截图及像素差异。",
    visual: ["基准版本　→　当前版本", "并排对照", "像素差异"],
    tip: "有意的布局变化也会产生差异。",
  },
  {
    number: "04",
    title: "导出报告，交给 Codex",
    description:
      "导出 Markdown 和当前、基准、差异 PNG 图片。把验收目录交给 Codex，按报告中的地址和视口复现问题。",
    visual: ["report.md", "current-390x844.png", "diff-390x844.png"],
    tip: "不上传截图、不调用付费 AI 接口。",
  },
];
export function Guide({ close }: { close: () => void }) {
  const [step, setStep] = useState(0),
    ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const current = steps[step];
  return (
    <dialog
      ref={ref}
      className="walkthrough modal"
      aria-labelledby="guide-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modal-top">
        <span className="modal-kicker">VIEWCHECK　/　使用引导</span>
        <button
          className="icon-button"
          aria-label="关闭使用引导"
          onClick={close}
        >
          ×
        </button>
      </div>
      <div className="guide-track" aria-label={"步骤 " + (step + 1) + " / 4"}>
        {steps.map((s, i) => (
          <button
            key={s.number}
            title={s.title}
            aria-label={s.title}
            aria-current={step === i ? "step" : undefined}
            className={i <= step ? "filled" : ""}
            onClick={() => setStep(i)}
          >
            <span>{s.number}</span>
          </button>
        ))}
      </div>
      <div className="guide-body">
        <div className="guide-copy">
          <span className="eyebrow">STEP {current.number} / 04</span>
          <h2 id="guide-title">{current.title}</h2>
          <p>{current.description}</p>
          <div className="guide-tip">✓　{current.tip}</div>
        </div>
        <div className="guide-visual" aria-hidden="true">
          <div className="mock-toolbar">
            <i />
            <i />
            <i />
          </div>
          {current.visual.map((v, i) => (
            <div className={i === 2 ? "mock-action" : "mock-line"} key={v}>
              {v}
            </div>
          ))}
        </div>
      </div>
      <div className="modal-actions">
        <button className="text-button" onClick={close}>
          跳过引导
        </button>
        <span className="modal-space" />
        {step > 0 && (
          <button className="secondary" onClick={() => setStep(step - 1)}>
            上一步
          </button>
        )}
        <button
          className="primary"
          onClick={() => (step === 3 ? close() : setStep(step + 1))}
        >
          {step === 3 ? "开始使用" : "下一步 →"}
        </button>
      </div>
    </dialog>
  );
}
