//! Thin platform-aware packager using the public cef-rs build utilities.
use anyhow::{Context, Result};
use std::path::PathBuf;
fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().collect();
    let release = args.iter().any(|a| a == "--release");
    let output = args
        .iter()
        .position(|a| a == "--output")
        .and_then(|i| args.get(i + 1))
        .context("--output is required")?;
    let output = PathBuf::from(output);
    std::fs::create_dir_all(&output)?;
    let target = args
        .iter()
        .position(|a| a == "--bin-dir")
        .and_then(|i| args.get(i + 1))
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::var_os("CARGO_TARGET_DIR")
                .map(PathBuf::from)
                .unwrap_or(std::env::current_dir().unwrap().join("target"))
                .join(if release { "release" } else { "debug" })
        });
    #[cfg(target_os = "linux")]
    cef::build_util::linux::bundle(&output, &target, "gesus")?;
    #[cfg(target_os = "windows")]
    cef::build_util::win::bundle(&output, &target, "gesus")?;
    #[cfg(target_os = "macos")]
    cef::build_util::mac::bundle(
        &output,
        &target,
        "gesus",
        "gesus-helper",
        None,
        cef::build_util::mac::BundleInfo::new(
            "gesus",
            "cn.techji.gesus",
            "Gesus",
            "English",
            gesus_core::VERSION.parse()?,
        ),
    )?;
    println!("Bundle written to {}", output.display());
    Ok(())
}
