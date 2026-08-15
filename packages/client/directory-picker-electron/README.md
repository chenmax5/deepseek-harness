# `@deepseek-ai/dsh-client-directory-picker-electron`

English | [中文](README.zh.md)

Electron directory-chooser backend of the [directory-picker seam](../../host/directory-picker/README.md): registers `ctx.directoryPicker` with the `native` capability, opening the Electron main process's own directory dialog over the desktop IPC bridge (`ctx.desktopBridge`, provided by the connection package's desktop transport). The desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)) mounts this backend in place of the webserver-bound auto chooser and the OS-command native backend. This package sits in the client group only because the bridge face it consumes (`dsh-client-connection`) does — the plugin itself is host-side.

## Model Experience

None, as this browser-side surface drives the host OS chooser over the desktop bridge and registers no prompt, tool schema, or result of its own.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Abort is not forwarded** — the pick's AbortSignal cannot cross the IPC boundary in v1; a cancelled caller waits for the operator (recorded in the phase-1 agent note).
