# EasyCut 1.6.2

[简体中文](#简体中文) · [English](#english)

## 简体中文

导入素材，写一句剪辑要求，或留空直接生成。EasyCut 先写故事框架、分镜、文案、转场和声音安排，然后用实际素材核对来源与时间。系统最多自动检查三轮分镜。遇到无法补足的素材缺口时，点「查看素材核对」可了解原因，并选择是否按替代方案重试。

分镜通过校验后，系统才向模型请求剪辑操作，并检查时间线是否兑现主要镜头。生成后点顶部「剪辑方案」可查看分镜、修订原因和版式来源。用户可试听、继续修改、采用或放弃草稿。

## 打开新版

需要 Node.js 22 或以上，推荐 Chrome 或 Edge。macOS 可双击「启动新版.command」。也可以在终端进入项目目录并运行：

```sh
PORT=8794 npm run subscription
```

浏览器打开 [EasyCut](http://127.0.0.1:8794/)。保持启动窗口运行。已有 8794 页面可直接刷新。保存过的旧版 JSON 可以直接用「打开工程」导入。

## 工作区

左侧素材库可点击导入或接收拖入的文件。中央预览和底部时间线支持原有的播放、分割和裁剪。点击时间线片段后，在右侧检查器修改参数。顶部两个面板按钮可以显示或隐藏素材库和检查器。

素材库和时间线支持 Shift 连选，⌘ 或 Ctrl 可逐项增减选区。选中素材后可批量加入时间线，双击素材可快速加入单项。删除已用于时间线的素材时会提示受影响的片段数，确认后素材和引用片段可以一次撤销恢复，电脑上的源文件保留。有初剪草稿时，先采用或放弃草稿，再删除素材。

## 选择模型

在素材列表下方填写剪辑要求，点击「生成初剪」。展开「剪辑设置」，在「助手」选择 ChatGPT · Codex，然后选「模型」和「推理强度」。可用「质量优先」选出目录推荐模型及其最高非委派推理档。模型目录来自本机 Codex 客户端，实际额度和权限以剪辑请求为准。重度推理可能耗时数分钟。通过 `codex login` 使用 ChatGPT 登录，无需 API Key。 [Codex App Server](https://learn.chatgpt.com/docs/app-server)

WorkBuddy 可使用该客户端的默认模型，也可以在 `.env` 的 `FRAMEDESK_WORKBUDDY_MODELS` 中配置逗号分隔的实际模型 ID。EasyCut 不猜测 WorkBuddy 的账户权限。

测试用本机模拟模式不联网：`FRAMEDESK_MODE=mock PORT=8794 npm start`。

## AI 工程往返

顶部「AI 工程往返」可以填写修改要求并点击「导出给 AI」。把下载的 `.ai-handoff.json` 和可选的 JPG 参考图发给 AI。交接文件包含工程时间线、素材 ID、源时间码、缩略图和改稿格式。原始素材可用「保存完整工程」单独导出。

把 AI 返回的 `changes.json` 或整个工程 JSON 拖进编辑器或通过「选取 AI 改稿」打开。EasyCut 校验后会列出改动。点击「预览改稿」在时间线上查看，然后采用、放弃或撤销。剪辑改动文件须保留 `baseRevision`。遇到版本冲突，可另开当时保存的完整工程再导入，或重新导出当前版本给 AI。完整工程仍使用兼容的 version 1 JSON。

## 区间 AI 修改

按住 Shift 在时间尺上拖选，再点「区间 AI 修改」。也可以移动播放头后打开此功能，手动输入起止秒数，或取用已选片段的时间。填写这段的修改要求后生成草稿，试听后可采用、放弃或撤销。跨区间边界的片段只有区间内部分参与修改。

有选区时，点击时间线旁的「去掉此区间」，可一次剪掉所有轨道中的这一段并接上后面的内容。当前草稿也支持这项操作，剪除后可撤销。

## 成片风格

「产品发布」和「白场画廊」使用 OpenDesign Apple 设计系统的本地视频适配，包括中性底色、标题对比和克制的强调色。可在服务端 `.env` 配置 `FRAMEDESK_OPENDESIGN_SKILL`，把已安装 Skill 的 `SKILL.md` 提供给编导模型作为参考。剪辑和版式仍由当前 EasyCut 渲染器执行。 [源设计系统](https://github.com/nexu-io/open-design/tree/main/plugins/_official/design-systems/apple)

- **白场画廊**：浅色展墙、深色标题、中轴构图，适合主体轮廓清楚的产品近景。
- **撞色海报**：浅青柠底和左右错位的图文，适合需要更强节奏的短片。
- **产品发布 / 杂志纪实 / 演示精剪**：保留石墨、暖纸和完整界面三套方案。
- **仅剪辑**：保持剪法和原素材位置，可作为套版对照。

生成后可以在未手动编辑的草稿中切换风格。切换只重建版式，片段和切点不变，也不用再调用模型。已手动编辑的草稿不会被新风格覆盖。可点击应用内的「打开示例」查看可编辑示例。

## 文字规则

可编辑的标题、字幕和场景文字，预览与导出使用同一套对比规则。文字原色清晰时保留，浅底会使用深字，深底会使用浅字，明暗复杂的背景使用局部底板。此功能不改变早已烧进视频素材的原字幕。参考 [WCAG 最低对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 与 [Color.js](https://github.com/color-js/color.js) 的颜色对比思路。

订阅模式把剪辑要求、素材信息和参考画面发送给所选助手，原始文件留在本机。精确的对白剪辑仍建议提供 SRT。成片格式由浏览器可用编码器决定。

运行 `npm test` 验证剪辑、模型选项、版式与文字规则。

## 许可证

[MIT](LICENSE)

## English

**Drop in your footage. Describe your edit. Get an editable first cut.**

EasyCut is an open-source AI video editor that runs locally and opens in your browser. Import video, images, or audio, then describe what you want in one sentence. EasyCut checks its storyboard against the available media and builds a timeline you can play, trim, and refine.

### What you can do

- **Generate a first cut.** EasyCut plans the sequence, on-screen text, transitions, and sound before assembling an editable draft. Preview it before applying it to your project.
- **Revise a specific moment.** Select a time range and tell the AI what to change, such as “speed up the opening” or “revise the title from 3 to 5 seconds.” Preview the result before accepting it.
- **Work with an external AI.** Export a project handoff with timeline data and optional reference images. Import the returned edit instructions or project JSON and keep refining it in EasyCut.
- **Finish the edit yourself.** Trim and split clips, adjust text and keyframes, and export the video in a format supported by your browser.

### Getting started

Install Node.js 22 or later. Chrome or Edge is recommended. From the project directory, start the editor in local demo mode:

```sh
FRAMEDESK_MODE=mock PORT=8794 npm start
```

Open [EasyCut locally](http://127.0.0.1:8794/). Demo mode lets you try the workflow without sending media to a model provider.

For AI-powered edits, start EasyCut in subscription mode and sign in to a supported local client, such as Codex with `codex login` or WorkBuddy. You can also configure an OpenAI-compatible endpoint with [the environment template](.env.example).

```sh
PORT=8794 npm run subscription
```

In subscription mode, your prompts, media information, and reference frames are sent to your selected assistant. Original media stays on your device. Run `npm test` to check your setup.

EasyCut is released under the [MIT License](LICENSE).
