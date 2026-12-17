use std::path::{Path, PathBuf};

/// The Termux-built libffi archive uses `__clear_cache`, which Android's linker
/// expects to come from the NDK compiler-rt builtins rather than libc. Locate
/// the builtins archive through the NDK environment that Tauri passes to Cargo.
fn find_android_builtins() -> Option<PathBuf> {
    let mut ndk_roots: Vec<PathBuf> = Vec::new();
    for key in ["NDK_HOME", "ANDROID_NDK_HOME", "ANDROID_NDK_ROOT"] {
        if let Some(value) = std::env::var_os(key) {
            if !value.is_empty() {
                ndk_roots.push(PathBuf::from(value));
            }
        }
    }
    // The NDK clang wrapper itself lives in
    // <ndk>/toolchains/llvm/prebuilt/<host>/bin; its ancestors lead to the
    // same prebuilt dir even when NDK_* variables are unset.
    for key in ["CC_aarch64_linux_android", "AR_aarch64_linux_android"] {
        if let Ok(value) = std::env::var(key) {
            let path = PathBuf::from(value);
            for ancestor in path.ancestors() {
                if ancestor
                    .file_name()
                    .is_some_and(|name| name == "llvm" || name == "prebuilt")
                {
                    ndk_roots.push(ancestor.to_path_buf());
                }
            }
        }
    }
    for sdk_key in ["ANDROID_HOME", "ANDROID_SDK_ROOT"] {
        if let Ok(sdk) = std::env::var(sdk_key) {
            if let Ok(entries) = std::fs::read_dir(Path::new(&sdk).join("ndk")) {
                ndk_roots.extend(entries.flatten().map(|entry| entry.path()));
            }
        }
    }

    for root in ndk_roots {
        let prebuilt_root = root.join("toolchains").join("llvm").join("prebuilt");
        let Ok(hosts) = std::fs::read_dir(prebuilt_root) else {
            continue;
        };
        for host in hosts.flatten() {
            let clang_dir = host.path().join("lib").join("clang");
            let Ok(versions) = std::fs::read_dir(clang_dir) else {
                continue;
            };
            for version in versions.flatten() {
                let archive = version
                    .path()
                    .join("lib")
                    .join("linux")
                    .join("libclang_rt.builtins-aarch64-android.a");
                if archive.is_file() {
                    return Some(archive);
                }
            }
        }
    }
    None
}

fn main() {
    // RustPython's Android host_env support links its `_ctypes` module against
    // libffi. The NDK has no libffi, so supply the pinned arm64 archive locally.
    if std::env::var("TARGET").unwrap_or_default() == "aarch64-linux-android" {
        let libffi_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("vendor")
            .join("android")
            .join("libffi");
        println!("cargo:rustc-link-search=native={}", libffi_dir.display());
        println!("cargo:rerun-if-changed={}", libffi_dir.join("libffi.a").display());
        let builtins = find_android_builtins().unwrap_or_else(|| {
            panic!(
                "Android arm64 build requires NDK compiler-rt builtins (libclang_rt.builtins-aarch64-android.a); \
                 set ANDROID_HOME/NDK_HOME or install the NDK"
            )
        });
        let builtins_dir = builtins.parent().expect("builtins archive has a parent");
        println!("cargo:rustc-link-search=native={}", builtins_dir.display());
        println!(
            "cargo:rustc-link-lib=static={}",
            builtins
                .file_stem()
                .and_then(|stem| stem.to_str())
                .and_then(|stem| stem.strip_prefix("lib"))
                .expect("builtins archive name")
        );
        println!("cargo:rerun-if-env-changed=ANDROID_HOME");
        println!("cargo:rerun-if-env-changed=ANDROID_SDK_ROOT");
        println!("cargo:rerun-if-env-changed=NDK_HOME");
        println!("cargo:rerun-if-env-changed=ANDROID_NDK_HOME");
        println!("cargo:rerun-if-env-changed=ANDROID_NDK_ROOT");
    }
    tauri_build::build()
}
