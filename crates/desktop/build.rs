use std::{
    env, fs,
    path::{Path, PathBuf},
};
fn walk(dir: &Path, base: &Path, out: &mut String) {
    if let Ok(entries) = fs::read_dir(dir) {
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let p = e.path();
            if p.is_dir() {
                walk(&p, base, out)
            } else {
                let name = p
                    .strip_prefix(base)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push_str(&format!(
                    "{:?} => Some(include_bytes!({:?})),\n",
                    name,
                    p.to_string_lossy()
                ));
            }
        }
    }
}
fn main() {
    let base = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap())
        .join("../../desktop/dist")
        .canonicalize()
        .unwrap_or_else(|_| {
            PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap()).join("../../desktop/dist")
        });
    println!("cargo:rerun-if-changed={}", base.display());
    assert!(
        base.join("index.html").is_file()
            && base.join("gesus-reader.js").is_file()
            && base.join("gesus-remux.js").is_file(),
        "Build the UI first: npm run build --prefix desktop"
    );
    println!("cargo:rerun-if-env-changed=GC_RELEASE_REPOSITORY");
    let mut s = String::from("pub fn asset(path:&str)->Option<&'static [u8]>{match path {\n");
    walk(&base, &base, &mut s);
    s.push_str("_=>None }}");
    fs::write(
        PathBuf::from(env::var("OUT_DIR").unwrap()).join("assets.rs"),
        s,
    )
    .unwrap();
}
