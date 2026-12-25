fn main() {
    println!("cargo:rerun-if-env-changed=GESUS_VERSION");
    let version = std::env::var("GESUS_VERSION")
        .unwrap_or_else(|_| std::env::var("CARGO_PKG_VERSION").unwrap());
    semver::Version::parse(&version)
        .expect("GESUS_VERSION must be a SemVer version without a v prefix");
    println!("cargo:rustc-env=GESUS_VERSION={version}");
}
