fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/native_video.m");
        cc::Build::new()
            .file("src/native_video.m")
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=12.0")
            .flag("-Wno-deprecated-declarations")
            .compile("xanditur_native_video");
        for framework in [
            "AppKit",
            "AVFoundation",
            "CoreMedia",
            "CoreVideo",
            "QuartzCore",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    tauri_build::build()
}
