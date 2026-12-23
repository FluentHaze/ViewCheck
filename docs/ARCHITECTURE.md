# ViewCheck · 技术架构

- **Electron / Chromium**：主进程按视口创建隔离的隐藏 BrowserWindow；不依赖用户 Chrome 或额外浏览器安装，支持本机开发服务。
- **React + TypeScript + Vite**：固定应用窗口，应用状态、输入、运行记录和结果面板。
- **IPC**：sandbox + contextIsolation 的本地 renderer 通过显式 preload 白名单调用主进程；不向页面暴露 Node 或任意文件接口。
- **受检页面**：另外创建非持久化 session，无预载脚本，禁止弹窗、下载、权限和非 HTTP(S) 导航。导航限时；固定脚本只读取当前 DOM 的布局信息，控制台由 Chromium 事件采集。页面资源依旧受 Chromium 同源策略约束。
- **数据**：应用 userData 下保存版本化 JSON 和按运行/视口分隔的 PNG，JSON 原子写入。所有路径由主进程生成并校验，UI 不能传任意文件路径。取消时销毁捕获窗口；已完成视口照常保存。
- **比较**：同 URL、最终地址及同视口且两个截图尺寸相同才比较。像素 RGBA 通道最大差值大于阈值则标记，输出差异图；不使用 AI 幻觉评分。
- **导出**：系统目录选择器，独立报告目录，PNG 引用相对路径，记录网址、视口、检查项、基准/当前统计，Markdown 不自动上传。

首版不承诺网络请求的全面可用性、真机兼容性或设计质量。截图只覆盖首屏，页面还在加载或动画时结果可能不同。

## 安装引导与更新

内置 GitHub 官方稳定发布源；检查、下载、安装三步独立。MAC 下载仅允许本项目对应版本/架构 DMG 清单中的准确文件名、SHA-512、文件大小，且各跳转必须为 GitHub 可信 HTTPS 主机。准备安装时验证 DMG 内 Bundle identifier、版本、Mach-O 架构及深度签名；仅允许可写安装目录，拒绝挂载卷与 translocation 路径，不申请管理员权限。独立助手等待旧进程退出，同卷复制与备份、原子替换，等待新进程 UI 已加载的本地 receipt，失败恢复原 bundle。更新失败不修改项目数据。Windows 使用 electron-updater 的 NSIS 更新器，检查安装包清单；未实测前仅源码支持。
