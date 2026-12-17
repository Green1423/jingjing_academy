# Vendored Android libffi (static, arm64-v8a)

RustPython's `host_env` feature provides the embedded Android interpreter's
real `os`, `pathlib`, filesystem and socket support. RustPython 0.6.0 enables
that feature together with its native `_ctypes` module, whose `libffi` crate
requires a system `libffi` at link time. The Android NDK does not ship one.
This file is the static `libffi.a` from Termux's
`libffi-static_3.8.3_aarch64.deb` package:

- Package: <https://packages.termux.dev/apt/termux-main/pool/main/libf/libffi-static/libffi-static_3.8.3_aarch64.deb>
- Package SHA-256: `d36479c72934c158777f0ea3a2e2ed3d3b1d24eb2e7110439db89eb249308992`
- Extracted archive: `libffi.a`, SHA-256 `0edd46b1511b3b64e289ee6537892cb9e881e3db816ff939597b6f7843dfb88a`
- Built for Android arm64 (Termux aarch64, API 24+).
- License: libffi's MIT-style license, copied beside this file.

The Tauri build script adds this directory to the native link search path for
the `aarch64-linux-android` target only. The archive is linked statically into
the existing app library, so no extra `.so` is shipped in the APK.
