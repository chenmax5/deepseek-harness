# `@deepseek-ai/dsh-desktop-app`

[English](README.md) | 中文

dsh 的 Electron 桌面 bundle。[`cordis.patch.yml`](cordis.patch.yml) 叠加在 [`dsh-web-app`](../web-app/README.md) 之上：禁用仅 Web 的宿主行（webserver、`web-startup`、`web-runtime`、客户端插件热重载链），并把 `connection` 行改写为桌面传输（`transport: desktop`，不再注入 `webRuntime`）。Web 表面插入的其余一切——API 网关、workspace、存储、投影缓存、目录选择器，以及整个浏览器插件名单——原样保留，因此桌面壳（[`@deepseek-ai/dsh-desktop`](../../../apps/desktop/README.md)）呈现的是同一套 GUI，且没有 HTTP 服务器、不监听任何端口：宿主进程（`dsh --profile desktop`）经 connection 包的 IPC 桥承载四象限 RPC，渲染进程则通过壳的自定义协议加载构建好的前端。浏览器表面将该 bundle 注册为 profile 模板（[`dsh-app-boot`](../../boot/app-boot/README.md) 中的 `desktop`）；壳应用负责拉起该 profile，并拥有窗口、preload 桥与协议。本包的插件面不挂载任何东西——bundle 纯粹是一个补丁层，传输胶水在 [`dsh-client-connection`](../../client/connection/README.md)。

## Model Experience（模型体验）

### 无模型可见贡献

#### What the model sees（模型所见）

除本 bundle 复用的 Web 表面外无任何新增：desktop profile 挂载与 Web 表面相同的浏览器插件名单与宿主行（减去 webserver 相关行），本 bundle 不新增 prompt 段、工具或受管环境变量。此处不注册 `app:web-surface` 方位段，`app:desktop-surface` 段属于延期工作。

#### Token effect（token 影响）

除复用的 Web 表面外无新增；每进程恒定。

#### KV Cache effect（KV 缓存影响）

无；本 bundle 不组装任何 provider 请求。

## Known Limitations and Deferred Work（已知限制与延期工作）

- **假定浏览器表面行存在** —— 补丁按 id 禁用；若未来 web-app 层重命名某行，本层会静默将其恢复。组合门（`verify-cordis-config`）只捕获可按名称解析的行，不检查 id 存在性。
- **暂无表面提示** —— desktop profile 不带 `app:desktop-surface` 方位段；当模型被告知"此应用"时，需要桌面指代（延期）。
- **HMR 关闭** —— 客户端插件热重载链被禁用；桌面插件改动需在重建后刷新窗口生效。
