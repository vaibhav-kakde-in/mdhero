<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.png">
  <img alt="MDHero" src=".github/assets/banner-light.png" width="100%">
</picture>
<br>
一款美观的原生 Markdown 阅读器与轻量编辑器，支持 macOS、Windows 和 Linux。约 8MB。免费。开源。
<br><br>

[English](README.md) · **简体中文**

<br><br>

[![GitHub Stars](https://img.shields.io/github/stars/vaibhav-kakde-in/mdhero?style=flat-square)](https://github.com/vaibhav-kakde-in/mdhero/stargazers)
[![Downloads](https://img.shields.io/github/downloads/vaibhav-kakde-in/mdhero/total?style=flat-square)](https://github.com/vaibhav-kakde-in/mdhero/releases/latest)
[![License](https://img.shields.io/github/license/vaibhav-kakde-in/mdhero?style=flat-square)](LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-blue?style=flat-square&logo=apple)
![Windows](https://img.shields.io/badge/Windows-supported-blue?style=flat-square&logo=windows)
![Linux](https://img.shields.io/badge/Linux-supported-blue?style=flat-square&logo=linux)
[![Built with Tauri](https://img.shields.io/badge/Built_with_Tauri-FFC131?style=flat-square&logo=tauri)](https://tauri.app)

[下载](https://github.com/vaibhav-kakde-in/mdhero/releases/latest) · [官网](https://mdhero.app) · [讨论区](https://github.com/vaibhav-kakde-in/mdhero/discussions)

</div>

<table>
<tr>
<td><img src=".github/assets/hero-light.png" alt="MDHero Light Mode"></td>
<td><img src=".github/assets/hero-dark.png" alt="MDHero Dark Mode"></td>
</tr>
<tr>
<td align="center"><em>浅色模式</em></td>
<td align="center"><em>深色模式</em></td>
</tr>
</table>

打开本地 `.md` 文件，粘贴 AI 生成的 Markdown，或从任意公开 URL 获取内容 —— 然后以它本该呈现的方式阅读或编辑。

---

## 为什么选择 MDHero

Markdown 是当今开发者、作者和 AI 的主场 —— README、Claude Code 计划、LLM 聊天记录、笔记、文档。但在代码编辑器中打开 `.md` 文件，看到的只是难看的等宽文本；用网页版查看器又意味着要上传文件；GitHub 虽然渲染得漂亮，但前提是文件得在仓库里。

**MDHero 是一款为这些场景而生的原生应用。** 文件始终留在本地，渲染即时完成，需要时可直接就地编辑，离线也能使用，外观就像属于你的电脑。

---

## 功能特性

### 阅读
- **精美渲染** —— 苹果风格排版，支持浅色与深色主题
- **语法高亮** —— 通过 highlight.js 支持 25+ 种语言
- **数学公式与图表** —— KaTeX 渲染公式，Mermaid 绘制流程图
- **阅读控制** —— 调整字体、字号、行高、宽度
- **禅模式** —— 无干扰全屏阅读
- **打印 / 导出 PDF** —— 文件 › 打印 或 Cmd/Ctrl+P 打开系统打印对话框（可打印到纸张或 PDF），配有简洁的打印样式

### 编辑（v0.2.0）
- **轻量内置编辑器** —— 按 `Cmd+E` 可将任意本地文件切换为编辑模式
- **Markdown 高亮** —— 输入时标题、强调、链接、列表、引用和代码自动着色，浅色与深色主题均支持（可在 设置 › 编辑器 中关闭）
- **用 `Cmd+S` 保存** —— 写回磁盘；文件监听器会识别这是你本人的保存，跳过重新加载
- **格式快捷键** —— `Cmd+B` 加粗、`Cmd+I` 斜体、`Cmd+Shift+X` 删除线、`Cmd+K` 链接会包裹选中文本；再次按加粗、斜体或删除线即可取消
- **撤销与重做** —— `Cmd+Z` / `Shift+Cmd+Z`（Windows 和 Linux 上还支持 `Ctrl+Y`），按词撤销；每个标签页拥有独立历史记录，切换标签页、切换编辑模式和保存后仍然保留
- **保持阅读位置** —— 源码行滚动同步，在预览 ↔ 源码 ↔ 编辑之间切换时保持位置
- **未保存标记** —— 有未保存修改时，标签页标题和工具栏显示 `•`
- **每个标签页独立编辑状态** —— 来回切换标签页，编辑内容仍原样保留

### 导航
- **多标签页** —— 可同时打开多个文件，拖动排序，`Cmd+1–9` 切换
- **侧边标签栏** —— 可将标签页移至左侧可调整宽度的面板；当另一个已打开文件同名时，文件名下方显示其所在文件夹
- **目录** —— 自动生成侧边栏并跟踪当前标题
- **搜索（`Cmd+F`）** —— 高亮匹配项
- **Vim 按键** —— `j`/`k`/`gg`/`G`/`d`/`u`/`[`/`]` 实现纯键盘导航
- **图片灯箱** —— 点击放大，方向键切换上一张 / 下一张

### 打开文件
- **本地文件** —— 拖放、`Cmd+O`，或在访达中使用"打开方式"
- **固定文件夹** —— 快速访问常用目录中的 Markdown 文件
- **Claude Code 计划** —— 自动发现 `~/.claude/plans/`
- **打开 URL** —— 获取 GitHub、Gist、GitLab、Bitbucket 或任意公开 URL 的内容
- **粘贴模式（`Cmd+Shift+V`）** —— 即时渲染 LLM 输出，自动反转义 `\n`
- **最近文件** —— 从上次停下的地方继续，按文件记录阅读进度

### 实时同步
- **文件监听** —— 在 VS Code 中编辑，MDHero 即时显示更新
- **自动重载** —— 兼容原子保存（VS Code、vim 等）

### 分享
- **复制为富文本** —— 可直接粘贴到 Google Docs、Notion
- **复制为 Markdown** —— 原始源码
- **打印 / 导出 PDF** —— 文件 › 打印、`Cmd/Ctrl+P` 或工具栏按钮；输出适合打印

---

## 界面截图

### 语法高亮

支持 25+ 种语言的自动检测、复制按钮和整洁排版。

<img src=".github/assets/syntax-highlighting.png" alt="Syntax Highlighting" width="800">

### 数学公式渲染（KaTeX）

即时渲染 LaTeX 公式 —— 从行内公式到整块公式与矩阵。

<img src=".github/assets/math-katex.png" alt="KaTeX Math Rendering" width="800">

### Mermaid 图表

流程图、时序图、类图等 —— 原生渲染。

<img src=".github/assets/mermaid-flowchart.png" alt="Mermaid Diagrams" width="800">

### 禅模式

无干扰全屏阅读，只有你和文档。

<img src=".github/assets/mermaid-zen.png" alt="Zen Mode" width="800">

---

## 安装

**macOS**（Apple Silicon）：从 [发布页 →](https://github.com/vaibhav-kakde-in/mdhero/releases/latest) 下载 `.dmg`

**Windows**（x64 或 ARM64）：从 [发布页 →](https://github.com/vaibhav-kakde-in/mdhero/releases/latest) 下载 `.msi` 或 `-setup.exe` —— 根据你的机器选择 `x64` 或 `arm64` 文件

**Linux**（x64 或 arm64）：从 [发布页 →](https://github.com/vaibhav-kakde-in/mdhero/releases/latest) 下载 `.deb`（Debian/Ubuntu）、`.rpm`（Fedora/openSUSE）或 `.AppImage`（任意发行版）—— `amd64`/`x86_64` 或 `arm64`/`aarch64`

或从源码构建（见下文）。

---

## 键盘快捷键

| 快捷键 | 操作 |
|---|---|
| `Cmd+O` | 浏览文件 |
| `Cmd+Shift+V` | 粘贴 Markdown |
| `Cmd+T` | 新建标签页（主页） |
| `Cmd+W` | 关闭标签页（有未保存修改时会确认） |
| `Cmd+1..9` | 切换到第 N 个标签页 |
| `Cmd+F` | 在文档中查找 |
| `Cmd+E` | 切换编辑模式 |
| `Cmd+S` | 将修改保存到磁盘 |
| `Cmd+Z` / `Shift+Cmd+Z` | 撤销 / 重做编辑 |
| `Cmd+B` / `Cmd+I` / `Cmd+Shift+X` | 加粗 / 斜体 / 删除线选中文本（编辑模式） |
| `Cmd+K` | 将选中文本转为链接（编辑模式） |
| `Cmd+U` | 切换原始 Markdown 视图 |
| `Cmd+Shift+F` | 禅模式 |
| `Cmd+=` / `Cmd+-` | 放大 / 缩小 |
| `Ctrl` + 鼠标滚轮 | 放大 / 缩小（所有平台均为 `Ctrl`） |
| `Cmd+0` | 重置缩放 |
| `j` / `k` | 向下 / 向上滚动 |
| `gg` / `G` | 跳到顶部 / 底部 |
| `[` / `]` | 上一个 / 下一个标题 |
| `/` | 打开搜索 |

Windows / Linux 上的 `Cmd` 对应 `Ctrl`。

---

## 开发

```bash
pnpm install
pnpm tauri dev          # 启动开发环境，支持热重载
pnpm tauri build        # 生产构建（输出 DMG/MSI）
pnpm check              # TypeScript 类型检查
```

**环境要求：** Node 22+、Rust 稳定版、pnpm 10+。

开发使用 1420 端口。可用 `lsof -ti:1420 | xargs kill -9` 结束残留进程。

### 技术栈

- [Tauri v2](https://tauri.app) —— Rust 后端，二进制体积约 11MB
- [SvelteKit](https://kit.svelte.dev) —— 前端，使用 Svelte 5 runes
- [markdown-it](https://github.com/markdown-it/markdown-it) —— 渲染管线
- [highlight.js](https://highlightjs.org) —— 语法高亮
- [KaTeX](https://katex.org) —— 数学公式渲染
- [Mermaid](https://mermaid.js.org) —— 图表渲染
- [Tailwind CSS v4](https://tailwindcss.com) —— 样式

---

## 隐私

MDHero 完全在你的电脑上运行。

- **无遥测。** 无统计分析，无追踪。
- **无需账号。** 匿名使用即可。
- **你的文件永远不会离开你的电脑。** 渲染在本地完成。
- **网络访问**仅限于：向 GitHub 查询是否有新版本（每 24 小时一次，不发送任何与你有关的信息；可在设置中关闭），以及获取你主动粘贴到「打开 URL」功能中的 URL。关于每个请求具体包含什么，请参阅 [SECURITY.md](SECURITY.md#scope)。

---

## 路线图

**即将推出：**
- 快速切换器（`Cmd+P` 模糊查找）
- 文件夹监听（自动刷新固定文件夹内容）
- 导出为自包含 HTML
- 演示模式
- 对比 / diff 视图

---

## 参与贡献

请参阅 [CONTRIBUTING.md](CONTRIBUTING.md) 了解环境搭建、贡献指南以及如何提出改动。

---

## 许可证

MIT © Vaibhav Kakde
