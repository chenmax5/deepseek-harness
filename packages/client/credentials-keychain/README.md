# `@deepseek-ai/dsh-client-credentials-keychain`

English | [中文](README.zh.md)

OS-keychain credential provider of the [credential-reference seam](../../credentials/credentials/README.md): the provider-managed writable source is the desktop shell's encrypted secret store, served by the Electron main process (`safeStorage` — DPAPI on Windows, Keychain on macOS, libsecret on Linux) over the desktop IPC bridge (`ctx.desktopBridge`). The desktop profile ([`dsh-desktop-app`](../../bundle/desktop/README.md)) mounts this provider in place of `dsh-credentials-local`; the `.env`/file sources it shadows are gone by design — a desktop deployment's secrets belong in the OS keychain, not a plaintext file. This package sits in the client group only because the bridge face it consumes (`dsh-client-connection`) does — the plugin itself is host-side.

## Model Experience

Indirectly, through the credential values this provider stores and resolves over the desktop bridge: consumers of `ctx.credentials` own any model-facing use an authorized value enables.

#### KV Cache effect

None directly; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Requires OS encryption availability** — `keychain:get`/`set` fail loudly when `safeStorage.isEncryptionAvailable()` is false (e.g. a headless Linux session without a keyring).
