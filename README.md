# ViewCheck

本地网页界面验收工具，为 AI 辅助前端开发提供可重复的截图、诊断和修改前后对照。

输入本地开发地址或公开网页，选择多个视口，逐个捕获实际 Chromium 渲染结果，建立验收基准。再次运行后可查看并排截图、像素差异与可复现问题，导出 Markdown 报告及 PNG 图片，直接交给 Codex 修复。

- 支持 HTTP / HTTPS 与 localhost，不依赖付费 AI API。
- 内置桌面、平板与手机尺寸，可自定义测试尺寸。
- 检查页面横向溢出、可能被裁切的文本、浏览器控制台错误及 HTTP / 导航失败。
- 保存本机项目、运行历史、PNG 快照和基准；不上传网页、截图或报告。
- 仅比较同 URL、最终地址与同视口的两次成功捕获；像素变化不等于缺陷。
- 导出带相对路径截图的 Markdown 验收目录。

## 开发

需要 Node.js 24、npm；macOS / Windows 桌面源码，发布包以实际验证平台为准。

```sh
npm ci
npm test
npm run dev
```

`npm run build` 检查 TypeScript 并打包界面。`npm run test:desktop` 在独立临时目录启动真实 Chromium 和本地测试页，验证捕获、报告及对比；不读取现有用户历史。

macOS Apple Silicon 可运行 `npm run package:mac` 构建 DMG / ZIP，未经过 Apple 公证。Windows 源码可用 `npm run package:win` 构建，未实测的安装包请勿视为已验证发布。

## 使用流程

1. 新增项目，填写名称和网页 URL，选择预设/自定义视口。
2. 点击开始验收，逐个视口生成截图与检查结果；失败的视口单独保留原因。
3. 查看指定视口的问题及截图，确认当前版本后设为基准。
4. Codex 修改页面后重新验收，对照基准查看像素变化。响应式视口并不等同于真实移动设备。
5. 导出报告目录，将 `report.md` 和同目录 PNG 提交给 Codex；报告不自动修改源码。

[交互流程与范围](docs/PRODUCT.md) · [技术架构](docs/ARCHITECTURE.md)

## 边界

不执行登录、点击或填写表单，不代替完整端到端测试，也不自动评估设计好坏。首版只检查单个 URL 的静态首屏和当前 DOM；不验证外链 HTTP 状态，不访问 iframe 内部。动画、时间、网络和字体可能造成像素变化。受限或异步加载页面可能需要手动重跑。受测页面的 HTTP(S) 网络请求由页面自身发出，仍请只检测你信任、有权访问的网址。

MIT © FluentHaze
