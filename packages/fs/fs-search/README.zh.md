# `@deepseek-ai/dsh-fs-search`

[English](README.md) | 中文

支撑代码库 `@` 引用的宿主侧工作区搜索：对单个工作区根做有界递归遍历，按文件名与斜杠相对路径返回文件/目录命中（大小写不敏感的子串匹配）。遍历对 v1 近似 gitignore 语义——VCS 元数据（`.git`/`.hg`/`.svn`/`.bzr`/`CVS`）与 `node_modules` 永不进入，点目录列为候选但不递归（浏览器选择器的隐藏约定）——并以已检查条目上限（1,500）+ 结果上限（默认 25）约束，巨树不会拖住输入。只读且无状态：每次调用在调用方 signal 下重新遍历请求根，查询变更或断线即中止在途遍历；不可读子目录跳过，不可读根导致搜索失败。

服务以 `ctx.fsSearch` 提供，支撑 `host.search` 网关方法；api proxy 惰性取用，因此未挂载本包的 profile 会返回 `search-unavailable` 而非自行遍历。由 base bundle 在 `dsh-fs-patch` 旁挂载。

## Model Experience（模型体验）

Indirectly, through the input-trigger pipeline: the candidates this service returns become the `@file`/`@dir` references a session injects into its prompt, so the model's context is precise without the client ever reading file contents.

#### KV Cache effect（KV 缓存影响）

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work（已知限制与延期工作）

- **仅名称/路径匹配（P2-D2：全文搜索）** —— 文件与目录名匹配查询；从不读取文件内容。
- **gitignore 近似** —— 仅上述固定跳过集；用户 `.gitignore` 规则与全文索引延后（P2-D2）。
- **文件符号链接跳过、目录符号链接不跟随** —— v1 防环；相对同一性语义延后。
