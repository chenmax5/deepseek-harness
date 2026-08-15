# `@deepseek-ai/dsh-desktop-app`

English | [中文](README.zh.md)

The dsh Electron-desktop bundle. [`cordis.patch.yml`](cordis.patch.yml) rides over [`dsh-web-app`](../web-app/README.md): it disables the web-only host rows (webserver, `web-startup`, `web-runtime`, the client-plugin reload chain) and restates the `connection` row for the desktop transport (`transport: desktop`, no `webRuntime` injection). Everything else the web surface inserts — the API gateway, workspace, storage, projection cache, directory picker, and the whole browser plugin roster — stays, so the desktop shell ([`@deepseek-ai/dsh-desktop`](../../../apps/desktop/README.md)) presents the same GUI with no HTTP server and no listening port: the host process (`dsh --profile desktop`) carries the four-quadrant RPC over the connection package's IPC bridge, and the renderer loads the built frontend through the shell's custom protocol. The browser surface registers this bundle as a profile template (`desktop` in [`dsh-app-boot`](../../boot/app-boot/README.md)); the shell application spawns that profile and owns the window, preload bridge, and protocol. This package's own plugin face mounts nothing — the bundle is a pure patch layer, and the transport glue lives in [`dsh-client-connection`](../../client/connection/README.md).

## Model Experience

### No model-visible contribution

#### What the model sees

Nothing beyond the web surface this bundle reuses: the desktop profile mounts the same browser plugin roster and host rows the web surface mounts (minus the webserver-bound rows), and this bundle adds no prompt section, tool, or managed environment variable. The `app:web-surface` orientation section is not registered here, and the `app:desktop-surface` section is deferred work.

#### Token effect

None beyond the reused web surface; constant per process.

#### KV Cache effect

None; this bundle assembles no provider request.

## Known Limitations and Deferred Work

- **Browser-surface rows are assumed present** — the patch disables by id, so a future web-app layer that renames a row silently restores it here; the composition gate (`verify-cordis-config`) catches only name-resolvable rows, not id-presence.
- **No surface prompt yet** — the desktop profile carries no `app:desktop-surface` orientation section; a model told to use "this app" needs the desktop referent (deferred).
- **HMR is off** — the client-plugin reload chain is disabled; desktop plugin changes take effect on window reload after a rebuild.
