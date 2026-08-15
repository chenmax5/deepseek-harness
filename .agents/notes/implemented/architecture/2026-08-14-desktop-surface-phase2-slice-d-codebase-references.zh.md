# Agent Note：桌面版 Phase 2，切片 D——代码库 @ 引用（ui-codebase）

Status: implemented

[English](2026-08-14-desktop-surface-phase2-slice-d-codebase-references.md) | 中文

## Problem（问题）

输入触发 `@` 管线已有子代理引用源，但没有引用工作区文件的方式：`host.listDirectory` 只列目录（browse 能力的 `directoryRow` 丢弃文件），因此文件/目录候选需要独立的宿主表面。M2 拆解把 P2-D 界定为名称/路径匹配（全文搜索延后至 P2-D2），`@file`/`@dir` 引用以 `<file>rel/path</file>` 注入。

## Decision（决策）

### 新宿主包 `packages/fs/fs-search`（`@deepseek-ai/dsh-fs-search`）

`FsSearchService`（提供为 `ctx.fsSearch`）是一个无状态、只读、有界的递归遍历：

- 匹配为对每个条目的基础名与斜杠相对路径的大小写不敏感子串检查；空查询按遍历顺序浅浏览。
- v1 的 gitignore 近似跳过规则：VCS 元数据（`.git`/`.hg`/`.svn`/`.bzr`/`CVS`）与 `node_modules` 永不进入也不列出；隐藏目录列为候选但不递归（浏览器选择器的隐藏约定）。
- 边界：已检查条目上限（1,500）+ 结果上限（默认 25），任一截断即标记 `truncated`——巨树不会拖住输入。
- 调用方 signal 中止在途遍历（查询变更/断线）；不可读子目录跳过，不可读根以 `search-failed` 失败。

### 新线方法 `host.search`

`HostSearchRequest = { root, query, limit? }` → `{ items: [{ path, name, type: 'file' | 'directory', relative }], truncated }`。api proxy 经可选组合模式（`ctx.get('fsSearch')`，与 `fsPatch`/`terminals` 相同）触达服务：未挂载 profile 返回 `search-unavailable`，服务失败映射 `search-failed`。完整协议链随附：`api/host.ts` 契约、`host.schema.ts` wire schema、rpc-map、fetch 处理器与客户端面，以及 connection fixture（罐头工作区文件列表 + 调用记录器）。

### 新客户端包 `packages/client/ui-codebase`（`@deepseek-ai/dsh-client-ui-codebase`）

名为 `codebase` 的 `@` 源，根为会话工作区根（会话列表的 `cwd` 事实，经 `sessions.list.getSnapshot().byId[id].cwd`）：

- `candidates` 调用 `host.search`（结构化 `HostSearchApiFace`，在唯一 `ctx.get('connection')` 注入点 cast——bundle 对 connection 包无值边），命中映射为以相对路径命名的菜单行，带文件/目录描述。
- pick 返回 `ReferenceInsert` 芯片（label/clipboard = 相对路径），其 codec 序列化为 `<file>rel/path</file>`——宿主 agent 可还原为路径的注入上下文形式。序列化失败阻断发送（绝不静默降级为 clipboard 文本）。
- 最近一次搜索的命中回滚按会话缓存为同步 `lexicon`；会话列表变化（切换工作区）经 `subscribeLexicon` 失效——芯片装饰永不触发渲染路径上的拉取。
- `slash.menu` locale 增加 `codebase` 组标签（zh/en），组标题正常渲染。

### Bundle 接线

base bundle 在 `fs-patch` 旁挂载 `fs-search`；desktop bundle 挂载 `ui-codebase`。浏览器 profile 两者都不挂载（P2-D 面向桌面表面）。

## Alternatives considered（备选方案）

- **客户端经 `host.listDirectory` 递归**：否决——browse 面只列目录，文件候选本就需要宿主变更，且逐目录 RPC 遍历过于碎。
- **无芯片的纯文本引用**：否决——芯片 + codec 路径在提交时给出模型形式序列化而草稿保持可读；纯文本路径（子代理引用所用）无法承载不同的模型形式。
- **全文搜索 / 真实 `.gitignore` / 符号索引**：延后——明确归 P2-D2；固定跳过集 + 有界遍历覆盖 v1 验收（名称/路径匹配 + 忽略近似规则 + 截断 + 输入不卡顿）。

## Consequences（影响）

- 会话可经 `@` 引用工作区文件/目录，注入精准上下文，客户端零文件读取、无无关文件提示词开销。
- 新增 wire 错误码 `search-unavailable`/`search-failed`；fixture 与桌面 E2E 覆盖完整旅程（打开会话 → `@src` → pick `src/main.ts` → 芯片 → 发送 → 用户消息渲染 `<file>src/main.ts</file>`）。
- codebase 源在无 `connection` 或无会话 `cwd` 时安全降级（无候选，绝不抛错）；api 面保持结构化，客户端聚合类型卫生不变。
- 延后：全文搜索、真实 `.gitignore` 规则、符号索引（`@symbol`）、候选排序启发（P2-D2+）。
