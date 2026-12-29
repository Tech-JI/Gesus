//! Compare the local manifest and Chromium-reported grants separately. Read
//! only manager-supplied extension paths, never a path from a UI request.
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Read,
    path::Path,
    sync::Mutex,
};

type Access = BTreeMap<String, BTreeSet<String>>;
type Baselines = BTreeMap<String, Snapshot>;

#[derive(Serialize, Deserialize, PartialEq, Eq, Clone)]
struct Snapshot {
    version: String,
    manifest_version: Option<String>,
    access: Access,
}

fn values(list: &Value) -> BTreeSet<String> {
    list.as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}

pub(super) fn declarations(manifest: &Value) -> Access {
    let mut access = Access::new();
    for key in [
        "permissions",
        "host_permissions",
        "optional_permissions",
        "optional_host_permissions",
    ] {
        access.insert(key.into(), values(&manifest[key]));
    }
    // Changes to script scope matter even if the extension already has host
    // access. Include exclusions, frames and execution world, not script code.
    let scripts = access.entry("content_scripts".into()).or_default();
    for script in manifest["content_scripts"].as_array().into_iter().flatten() {
        let mut parts = Vec::new();
        for key in [
            "matches",
            "exclude_matches",
            "include_globs",
            "exclude_globs",
            "js",
            "css",
        ] {
            let list = values(&script[key]);
            if !list.is_empty() {
                parts.push(format!(
                    "{key} = {}",
                    list.into_iter().collect::<Vec<_>>().join(", ")
                ));
            }
        }
        for key in [
            "all_frames",
            "match_about_blank",
            "match_origin_as_fallback",
            "world",
            "run_at",
        ] {
            if let Some(value) = script.get(key) {
                parts.push(format!("{key} = {value}"));
            }
        }
        scripts.insert(parts.join(" · "));
    }
    access
}

fn read_manifest(directory: &Path) -> Option<Value> {
    let path = directory.join("manifest.json");
    let metadata = path.symlink_metadata().ok()?;
    const LIMIT: u64 = 4 << 20;
    if !metadata.is_file() || metadata.len() > LIMIT {
        return None;
    }
    let mut text = String::new();
    fs::File::open(path)
        .ok()?
        .take(LIMIT + 1)
        .read_to_string(&mut text)
        .ok()?;
    if text.len() as u64 > LIMIT {
        return None;
    }
    let manifest: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    manifest["version"].as_str()?;
    Some(manifest)
}

fn manifest(profile: &Path, item: &Value, id: &str, version: &str) -> Option<Value> {
    if let Some(path) = item["path"].as_str() {
        let path = Path::new(path);
        return if path.is_absolute() {
            read_manifest(path)
        } else {
            None
        };
    }
    // Packaged extensions may have no reported path. Use only an exact
    // version in this application's own Chromium profile.
    let root = profile.join("Default/Extensions").join(id);
    let mut matches = fs::read_dir(root).ok()?.flatten().filter(|entry| {
        entry.file_type().is_ok_and(|kind| kind.is_dir())
            && entry
                .file_name()
                .to_str()
                .and_then(|name| name.split_once('_'))
                .is_some_and(|(v, suffix)| v == version && suffix.parse::<u32>().is_ok())
    });
    let path = matches.next()?.path();
    if matches.next().is_some() {
        return None;
    }
    read_manifest(&path).filter(|m| m["version"] == version)
}

fn added(before: &Access, current: &Access) -> Access {
    let mut delta = Access::new();
    for (key, entries) in current {
        for rule in entries {
            if !before.get(key).is_some_and(|old| old.contains(rule)) {
                delta.entry(key.clone()).or_default().insert(rule.clone());
            }
        }
    }
    delta
}

pub(super) fn check(profile: &Path, items: &Value, params: &Value) -> Result<Value> {
    // Multiple windows share a single profile and may finish a scan together.
    static LOCK: Mutex<()> = Mutex::new(());
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let file = profile.join("extension-permissions.json");
    let mut saved: Baselines = match fs::read(&file) {
        Ok(bytes) => serde_json::from_slice(&bytes)?,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Baselines::new(),
        Err(err) => return Err(err.into()),
    };
    let mut rows = Vec::new();
    let mut dirty = false;
    let mut confirmed = false;
    let items = items
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Extensions unavailable"))?;
    for item in items {
        let id = item["id"].as_str().unwrap_or_default();
        ensure!(
            id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b)),
            "Invalid extension ID"
        );
        let version = item["version"].as_str().unwrap_or_default();
        let previous = saved.get(id);
        let manifest = manifest(profile, item, id, version);
        let mut access = manifest.as_ref().map(declarations).unwrap_or_default();
        let grants_available = item["granted"].is_array() && item["granted_sites"].is_array();
        if grants_available {
            access.insert("granted".into(), values(&item["granted"]));
            access.insert("granted_sites".into(), values(&item["granted_sites"]));
        }
        let mut snapshot = Snapshot {
            version: version.to_owned(),
            manifest_version: manifest
                .as_ref()
                .and_then(|m| m["version"].as_str())
                .map(str::to_owned),
            access: access.clone(),
        };
        // A missing file or transient manager response is not a revocation.
        // Keep unavailable categories in the baseline, but never display stale
        // entries as current permissions.
        if let Some(old) = previous {
            for (key, rules) in &old.access {
                snapshot
                    .access
                    .entry(key.clone())
                    .or_insert_with(|| rules.clone());
            }
        }
        let mut additions = previous
            .map(|old| added(&old.access, &access))
            .unwrap_or_default();
        let stamp = format!(
            "{:x}",
            Sha256::digest(serde_json::to_vec(&(id, &snapshot))?)
        );
        if params["acknowledge"] == id && params["stamp"] == stamp {
            confirmed = true;
            additions.clear();
        }
        rows.push(json!({
            "id":id, "name":item["name"], "state":item["state"], "version":version,
            "manifest_version":snapshot.manifest_version, "grants_available":grants_available,
            "previous":previous.map(|v| &v.version), "access":access, "added":additions, "stamp":stamp
        }));
        if additions.is_empty() && previous != Some(&snapshot) {
            saved.insert(id.to_owned(), snapshot);
            dirty = true;
        }
    }
    if dirty {
        let mut tmp = tempfile::NamedTempFile::new_in(profile)?;
        serde_json::to_writer(&mut tmp, &saved)?;
        tmp.persist(file)?;
    }
    Ok(json!({"items":rows,"confirmed":confirmed}))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

    #[test]
    fn separates_optional_requests_grants_and_unpacked_changes_across_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let profile = dir.path();
        let path = profile.join("manifest.json");
        let mut manifest = json!({
            "name":"Test", "version":"1.0", "manifest_version":3,
            "permissions":["storage"], "optional_permissions":["tabs"],
            "host_permissions":["https://one.example/*"],
            "content_scripts":[{"matches":["https://one.example/*"], "js":["old.js"]}]
        });
        let mut items = json!([{
            "id":ID,"version":"1.0","name":"Test","path":profile,
            "granted":["storage"],"granted_sites":["https://one.example/*"]
        }]);
        fs::write(&path, manifest.to_string()).unwrap();
        let first = check(profile, &items, &Value::Null).unwrap();
        assert_eq!(first["items"][0]["added"], json!({}));
        assert!(!first.to_string().contains(profile.to_str().unwrap()));

        manifest["host_permissions"] = json!(["https://one.example/*", "https://two.example/*"]);
        manifest["optional_host_permissions"] = json!(["<all_urls>"]);
        manifest["content_scripts"][0]["all_frames"] = json!(true);
        fs::write(&path, manifest.to_string()).unwrap();
        let next = check(profile, &items, &Value::Null).unwrap();
        let delta = &next["items"][0]["added"];
        assert_eq!(delta["host_permissions"], json!(["https://two.example/*"]));
        assert_eq!(delta["optional_host_permissions"], json!(["<all_urls>"]));
        assert!(delta["content_scripts"][0]
            .as_str()
            .unwrap()
            .contains("all_frames"));
        assert!(delta["granted_sites"].is_null());
        assert!(delta["granted"].is_null());
        let ack = json!({"acknowledge":ID,"stamp":next["items"][0]["stamp"]});

        // A new runtime grant supersedes an open confirmation dialog.
        items[0]["granted"] = json!(["tabs", "storage"]);
        let changed = check(profile, &items, &ack).unwrap();
        assert_eq!(changed["confirmed"], false);
        assert_eq!(changed["items"][0]["added"]["granted"], json!(["tabs"]));
        let ack = json!({"acknowledge":ID,"stamp":changed["items"][0]["stamp"]});
        assert_eq!(check(profile, &items, &ack).unwrap()["confirmed"], true);
        assert_eq!(
            check(profile, &items, &Value::Null).unwrap()["items"][0]["added"],
            json!({})
        );

        // A malformed edit must not erase the last known declaration.
        fs::write(&path, "{").unwrap();
        assert!(
            check(profile, &items, &Value::Null).unwrap()["items"][0]["manifest_version"].is_null()
        );
        manifest["version"] = json!("2.0");
        manifest["permissions"] = json!(["storage", "downloads"]);
        items[0]["version"] = json!("2.0");
        fs::write(&path, manifest.to_string()).unwrap();
        let update = check(profile, &items, &Value::Null).unwrap();
        assert_eq!(update["items"][0]["previous"], "1.0");
        assert_eq!(
            update["items"][0]["added"],
            json!({"permissions":["downloads"]})
        );
    }

    #[test]
    fn packaged_extensions_read_only_the_installed_version() {
        let dir = tempfile::tempdir().unwrap();
        let profile = dir.path();
        let root = profile.join("Default/Extensions").join(ID);
        for (v, rule) in [("1.0", "storage"), ("2.0", "tabs")] {
            let version = root.join(format!("{v}_0"));
            fs::create_dir_all(&version).unwrap();
            fs::write(
                version.join("manifest.json"),
                json!({"version":v,"permissions":[rule]}).to_string(),
            )
            .unwrap();
        }
        let mut items = json!([{"id":ID,"version":"1.0","granted":[],"granted_sites":[]}]);
        let baseline = check(profile, &items, &Value::Null).unwrap();
        assert_eq!(
            baseline["items"][0]["access"]["permissions"],
            json!(["storage"])
        );
        items[0]["version"] = json!("2.0");
        let update = check(profile, &items, &Value::Null).unwrap();
        assert_eq!(update["items"][0]["added"]["permissions"], json!(["tabs"]));
        items[0]["id"] = json!("../not-an-id");
        assert!(check(profile, &items, &Value::Null).is_err());
    }
}
