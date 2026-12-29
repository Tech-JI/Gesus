//! Import a local CRX3 for Chromium's "Load unpacked" flow. Never load data
//! from a URL or accept an arbitrary path supplied by a renderer.
use super::*;
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::{
    fs::{self, File},
    io::{self, Cursor, Read},
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex},
};
use tempfile::TempDir;

const MAX_INPUT: u64 = 64 << 20;
const MAX_OUTPUT: u64 = 256 << 20;

struct Package {
    dir: TempDir,
    id: String,
    token: String,
    info: Json,
}

fn extract(archive: &[u8], dest: &Path) -> Result<()> {
    let mut zip = zip::ZipArchive::new(Cursor::new(archive))?;
    ensure!(zip.len() <= 10000, "扩展文件数量过多");
    let mut remaining = MAX_OUTPUT;
    for i in 0..zip.len() {
        let entry = zip.by_index(i)?;
        let rel = entry.enclosed_name().context("扩展文件路径无效")?;
        ensure!(
            !entry.is_symlink()
                && !entry.name()?.contains(['\\', ':'])
                && rel.components().all(|c| matches!(c, Component::Normal(_))),
            "扩展包含不安全的路径或链接"
        );
        // Store-only metadata is reserved by Chromium in unpacked directories.
        if rel.starts_with("_metadata") {
            continue;
        }
        let path = dest.join(&rel);
        if entry.is_dir() {
            fs::create_dir_all(path)?;
            continue;
        }
        ensure!(entry.size() <= remaining, "扩展解压后过大");
        fs::create_dir_all(path.parent().context("扩展文件路径无效")?)?;
        let mut output = File::create_new(path)?;
        let size = io::copy(&mut entry.take(remaining + 1), &mut output)?;
        remaining = remaining.checked_sub(size).context("扩展解压后过大")?;
    }
    Ok(())
}

fn read_json(path: &Path) -> Result<Json> {
    ensure!(
        fs::metadata(path)?.len() <= 4 << 20,
        "扩展清单或语言文件过大"
    );
    let data = fs::read_to_string(path)?;
    Ok(serde_json::from_str(data.trim_start_matches('\u{feff}'))?)
}

fn display_name(root: &Path, manifest: &Json) -> String {
    let name = strarg(manifest, "name");
    let locale = strarg(manifest, "default_locale");
    if let Some(key) = name
        .strip_prefix("__MSG_")
        .and_then(|s| s.strip_suffix("__"))
    {
        if locale
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
        {
            let path = root.join("_locales").join(locale).join("messages.json");
            if let Ok(messages) = read_json(&path) {
                if let Some(value) = messages[key]["message"].as_str() {
                    return value.to_owned();
                }
            }
        }
    }
    name.to_owned()
}

fn prepare(file: &Path, profile: &Path) -> Result<Package> {
    ensure!(
        file.extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("crx")),
        "请选择 .crx 文件"
    );
    let input = File::open(file).context("找不到扩展文件，请重新选择")?;
    ensure!(input.metadata()?.is_file(), "请选择 .crx 文件");
    let mut data = Vec::new();
    input.take(MAX_INPUT + 1).read_to_end(&mut data)?;
    ensure!(data.len() as u64 <= MAX_INPUT, "CRX 文件超过 64 MB");
    let signed = crx3::verify(&data, &crx3::Policy::new())
        .context("无法校验 CRX3 签名，请检查文件来源和完整性")?;
    ensure!(!signed.diff, "不支持增量更新包");
    let parent = profile.join("Local Extensions");
    fs::create_dir_all(&parent)?;
    let dir = tempfile::Builder::new()
        .prefix(&format!("{}-", signed.id))
        .tempdir_in(parent)?;
    extract(&data[signed.archive_offset as usize..], dir.path())?;
    let path = dir.path().join("manifest.json");
    let mut manifest = read_json(&path).context("扩展清单 manifest.json 无效")?;
    ensure!(
        manifest["manifest_version"] == 3,
        "当前仅支持 Manifest V3 扩展"
    );
    ensure!(
        !strarg(&manifest, "name").trim().is_empty()
            && !strarg(&manifest, "version").trim().is_empty(),
        "扩展缺少名称或版本号"
    );
    ensure!(
        manifest["permissions"].is_null() || manifest["permissions"].is_array(),
        "扩展权限清单无效"
    );
    // Preserve the publisher-derived extension ID across sessions.
    manifest["key"] = json!(STANDARD.encode(signed.public_key));
    fs::write(path, serde_json::to_vec(&manifest)?)?;
    let token = uuid::Uuid::new_v4().to_string();
    let mut sites = BTreeSet::new();
    for patterns in std::iter::once(&manifest["host_permissions"]).chain(
        manifest["content_scripts"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|s| &s["matches"]),
    ) {
        sites.extend(
            patterns
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Json::as_str),
        );
    }
    let info = json!({
        "id":signed.id, "token":token, "name":display_name(dir.path(), &manifest),
        "version": strarg(&manifest,"version"), "file":file.file_name().and_then(|s|s.to_str()),
        "permissions": manifest["permissions"], "sites":sites,
        "requested": extension_permissions::declarations(&manifest)
    });
    Ok(Package {
        dir,
        id: signed.id,
        token,
        info,
    })
}

#[derive(Clone, Default)]
pub(super) struct Reviews(Arc<Mutex<BTreeMap<u32, Package>>>);
impl Reviews {
    fn start(&self, owner: u32, file: PathBuf, profile: PathBuf, reply: Reply) {
        let reviews = self.clone();
        std::thread::spawn(move || {
            let result = match prepare(&file, &profile) {
                Ok(package) => {
                    let info = package.info.clone();
                    reviews.0.lock().unwrap().insert(owner, package);
                    info
                }
                Err(error) => json!({"error":error.to_string()}),
            };
            let _ = reply.send(result);
        });
    }
    fn take(&self, owner: u32, token: &str) -> Option<Package> {
        let mut map = self.0.lock().unwrap();
        if map.get(&owner)?.token != token {
            return None;
        }
        map.remove(&owner)
    }
    pub(super) fn clear(&self, owner: u32) {
        self.0.lock().unwrap().remove(&owner);
    }
}

wrap_run_file_dialog_callback! {
    struct CrxPicker { reviews:Reviews, owner:u32, profile:PathBuf, reply:Reply }
    impl RunFileDialogCallback {
        fn on_file_dialog_dismissed(&self, paths:Option<&mut CefStringList>) {
            let path = ui::selected_path(paths);
            if let Some(path) = path {
                self.reviews.start(self.owner, path.into(), self.profile.clone(), self.reply.clone());
            } else {
                let _ = self.reply.send(json!({"canceled":true}));
            }
        }
    }
}

impl Engine {
    pub(super) fn review_extension(&mut self, download: &str, reply: Reply) {
        let profile = self.bridge.profile.clone();
        let window = self.current_window;
        if !download.is_empty() {
            if let Some(row) = self
                .downloads
                .iter()
                .find(|r| r["id"] == download && r["complete"] == true)
            {
                self.crx_reviews
                    .start(window, strarg(row, "path").into(), profile, reply);
            } else {
                let _ = reply.send(json!({"error":"找不到已完成的下载"}));
            }
            return;
        }
        if let Some(host) = self
            .shell
            .as_ref()
            .and_then(|v| v.browser())
            .and_then(|b| b.host())
        {
            let mut callback = CrxPicker::new(self.crx_reviews.clone(), window, profile, reply);
            let mut filters = CefStringList::new();
            filters.append(".crx");
            host.run_file_dialog(
                FileDialogMode::OPEN,
                Some(&CefString::from("Chrome Extension (.crx)")),
                Some(&CefString::from(self.prefs.download_directory.as_str())),
                Some(&mut filters),
                Some(&mut callback),
            );
        } else {
            let _ = reply.send(json!({"error":"窗口尚未就绪"}));
        }
    }

    pub(super) fn finish_extension(&mut self, params: &Json, reply: Reply) {
        let Some(package) = self
            .crx_reviews
            .take(self.current_window, strarg(params, "token"))
        else {
            let _ = reply.send(json!({"error":"请重新选择扩展文件"}));
            return;
        };
        if params["load"] != true {
            let _ = reply.send(json!({"ok":true}));
            return;
        }
        let Some(manager) = self.extensions_view.as_ref().and_then(|v| v.browser()) else {
            let _ = reply.send(json!({"error":"扩展管理器尚未就绪"}));
            return;
        };
        let script = format!(
            "({})('{}', {})",
            include_str!("load-extension.js")
                .trim()
                .trim_end_matches(';'),
            package.id,
            params["enableDeveloperMode"] == true
        );
        let request = self.next_call;
        self.extension_command(&script, reply);
        // Tie the folder to this call so a duplicate, rejection or timeout
        // cannot supply it to the user's next Load unpacked dialog.
        if let Some(call) = self.pending.get_mut(&request) {
            call.crx_folder = Some((manager.identifier(), package.dir));
        }
    }
}

// Only the Chromium extension manager that received a confirmed load request
// may consume its single-use folder selection. Web file pickers are unaffected.
pub(super) fn selected_folder(browser: &Browser, mode: FileDialogMode) -> Option<PathBuf> {
    if (mode != FileDialogMode::OPEN_FOLDER && mode != FileDialogMode::OPEN)
        || !browser
            .main_frame()
            .is_some_and(|f| gesus_core::is_extensions_url(&CefString::from(&f.url()).to_string()))
    {
        return None;
    }
    let mut folder = None;
    with_engine(|e| {
        let id = browser.identifier();
        for call in e.pending.values_mut() {
            if let Some((_, dir)) = call.crx_folder.take_if(|(owner, _)| *owner == id) {
                folder = Some(dir.keep());
                break;
            }
        }
    });
    folder
}

#[cfg(test)]
mod tests {
    use super::*;
    use crx3::{aws_lc::EcdsaSigner, Builder, Signer};
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn archive(name: &str, content: &[u8]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file(name, SimpleFileOptions::default()).unwrap();
        zip.write_all(content).unwrap();
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn signed_package_preserves_id_and_cancellation_removes_temporary_files() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("test.crx");
        let zip = archive("manifest.json",br#"{"manifest_version":3,"name":"Test","version":"1.0","host_permissions":["<all_urls>"],"permissions":["storage"]}"#);
        let signer = EcdsaSigner::generate().unwrap();
        let mut data = Builder::new().signer(&signer).build(&zip).unwrap();
        fs::write(&file, &data).unwrap();
        let package = prepare(&file, root.path()).unwrap();
        let dir = package.dir.path().to_owned();
        assert_eq!(package.id, crx3::id_from_public_key(signer.public_key()));
        assert_eq!(package.info["sites"], json!(["<all_urls>"]));
        assert_eq!(package.info["permissions"], json!(["storage"]));
        assert_eq!(
            read_json(&dir.join("manifest.json")).unwrap()["key"],
            STANDARD.encode(signer.public_key())
        );
        let reviews = Reviews::default();
        let token = package.token.clone();
        reviews.0.lock().unwrap().insert(1, package);
        assert!(reviews.take(2, &token).is_none());
        assert!(reviews.take(1, "wrong").is_none());
        drop(reviews.take(1, &token).unwrap());
        assert!(!dir.exists());
        assert!(reviews.take(1, &token).is_none());

        *data.last_mut().unwrap() ^= 1;
        fs::write(&file, &data).unwrap();
        assert!(prepare(&file, root.path()).is_err());
    }

    #[test]
    fn rejects_archive_paths_outside_the_review_directory() {
        let root = tempfile::tempdir().unwrap();
        let dir = tempfile::tempdir_in(root.path()).unwrap();
        let zip = archive("../outside", b"invalid");
        assert!(extract(&zip, dir.path()).is_err());
        assert!(!root.path().join("outside").exists());
    }
}
