# Agent Note：桌面版 Phase 2，切片 G——内置编辑器（ui-editor）

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-g-file-editor.md) | 中文

## Problem（问题）

M2 拆解把 P2-G 界定为内置编辑器——本阶段得名所在（"编辑器级集成"）：文件树、只读浏览、可写编辑、保存路径，可选替代系统默认打开。仓库已有树原语（browse 只列目录），但没有文件内容读写面，也没有编辑器 UI。

## Decision（决策）

### 新宿主包 `packages/fs/fs-files`（`@deepseek-ai/dsh-fs-files`）

`FsFilesService`（提供为 `ctx.fsFiles`）经文件系统 seam 服务编辑器的文件操作，解析方式与工具完全一致：

- `read` —— 经 `ctx.fs.readText` 读取单文件全文。
- `write` —— 经 `ctx.fs.writeText` 写入单文件全文；操作者在编辑器中的显式 Save 即授权，写入经工具所用的同一套原子 provider 机制，不重入审批瀑布（fs-patch 纪律）。
- `list` —— 经 `ctx.fs.listDir` 列出一级目录（文件与目录，含隐藏标记），客户端逐层遍历文件树。

每个方法受调用方 signal 约束，失败返回结构化 code（`FS_NOT_FOUND` → `file-not-found`，其余 `internal`）。

### 新线方法 `host.readFile` / `host.writeFile` / `host.listFiles`

`HostFileRequest = { path, cwd? }`（write 增 `content`）→ 类型化响应。api proxy 经可选组合模式（`ctx.get('fsFiles')`，与 `fsPatch`/`fsSearch`/`terminals` 相同）触达服务：未挂载 profile 返回 `file-unavailable`，服务失败映射 `file-not-found`。完整协议链随附（契约、schema、rpc-map、fetch 处理器与客户端面，connection fixture 带罐头内存工作区树 + 写入记录器）。

### 新客户端包 `packages/client/ui-editor`（`@deepseek-ai/dsh-client-ui-editor`）

`conversation.view` 标签 `editor`（order 25），左侧文件树 + CodeMirror 6 编辑面：

- **选型（DR）**：CodeMirror 6 核心（`@codemirror/state`/`view`/`commands`）而非 Monaco——计划中的轻量选择；Monaco 的体积与 worker 管道对 v1 的语法高亮收益不划算。语法高亮延后。
- 文件树经 `host.listFiles` 列出工作区根（会话列表 cwd 事实），展开目录拉取子级；点击文件经 `host.readFile` 读入全新 CodeMirror 视图（行号、历史、标准键位）。
- 编辑标记文档脏（`未保存`），启用 Save；Save 经 `host.writeFile` 写入并报告 `已保存`。失败内联展示。

### Bundle 接线

base bundle 在 `fs-patch`/`fs-search` 旁挂载 `fs-files`；desktop bundle 挂载 `ui-editor`。浏览器 profile 两者都不挂载（P2-G 面向桌面表面）。

## Alternatives considered（备选方案）

- **Monaco**：v1 否决——数 MB bundle + worker 配置，针对计划中的体积关切；CM6 核心以极小代价交付编辑能力。语法高亮/语言服务进入范围时重估。
- **纯 `<textarea>` 编辑**：否决——计划点名真正的编辑器；CM6 核心足够小，权衡倾向它。
- **扩展 browse 选择器列文件**：否决——目录浏览器契约保持不变；编辑器列表是 fs seam 上的独立能力。

## Consequences（影响）

- 会话可窗口内浏览、打开、编辑、保存工作区文件并跟踪脏状态；文件树逐层遍历，无递归快照成本。
- 新增 wire 错误码 `file-unavailable`/`file-not-found`；fixture 与桌面 E2E 覆盖完整旅程（编辑器标签 → 文件树 → 打开 `src/main.ts` → CM6 内容 → 键入 → 脏 → Save → `已保存`）。
- 编辑器无会话 cwd 时干净降级（提示，绝不抛错）；api 面结构化，客户端聚合类型卫生不变。
- 延后：语法高亮/语言服务、更深树递归、staged 写模式集成（该模式本身已作为[切片 F](2026-08-14-desktop-surface-phase2-slice-f-staged-write-mode.md)落地；把本编辑器 Save 接入它是独立工作）、"在编辑器中打开"作为默认文件打开动作。
