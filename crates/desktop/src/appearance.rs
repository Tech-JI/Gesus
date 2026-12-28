use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::Path};

// The shell imports this function as an ES module. CEF needs a function
// expression for isolated page integrations, without any module loader.
pub fn palette() -> &'static str {
    include_str!("../../../desktop/src/palette.js").trim_start_matches("export default ")
}

// Keep the image out of the frequently polled state and layout exports. Each
// replacement gets a new identifier, invalidating any previous Canvas consent.
#[derive(Default, Serialize, Deserialize)]
pub struct Photo {
    pub id: String,
    pub data: String,
}

fn valid(data: &str) -> bool {
    data.len() <= 800_000
        && data
            .strip_prefix("data:image/webp;base64,")
            .is_some_and(|bytes| {
                bytes.starts_with("UklGR")
                    && bytes.len() % 4 == 0
                    && bytes
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'='))
            })
}
impl Photo {
    pub fn load(profile: &Path) -> Self {
        let path = profile.join("background.json");
        if !fs::metadata(&path).is_ok_and(|m| m.len() < 801_000) {
            return Self::default();
        }
        fs::read(path)
            .ok()
            .and_then(|data| serde_json::from_slice::<Self>(&data).ok())
            .filter(|photo| valid(&photo.data) && uuid::Uuid::parse_str(&photo.id).is_ok())
            .unwrap_or_default()
    }

    pub fn replace(&mut self, profile: &Path, data: &str) -> Result<()> {
        let path = profile.join("background.json");
        if data.is_empty() {
            if path.try_exists()? {
                fs::remove_file(path)?;
            }
            *self = Self::default();
        } else {
            ensure!(valid(data), "Invalid background image");
            let photo = Self {
                id: uuid::Uuid::new_v4().to_string(),
                data: data.to_owned(),
            };
            let mut file = tempfile::NamedTempFile::new_in(profile)?;
            file.write_all(&serde_json::to_vec(&photo)?)?;
            file.persist(path)?;
            *self = photo;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replacing_photo_does_not_reuse_consent() {
        let dir = tempfile::tempdir().unwrap();
        let mut photo = Photo::default();
        let data =
            "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
        photo.replace(dir.path(), data).unwrap();
        let saved = Photo::load(dir.path());
        assert_eq!(photo.id, saved.id);
        assert!(photo
            .replace(dir.path(), "url(https://example.org)")
            .is_err());
        assert_eq!(photo.id, saved.id);
        photo.replace(dir.path(), data).unwrap();
        assert_ne!(photo.id, saved.id);
        photo.replace(dir.path(), "").unwrap();
        assert!(Photo::load(dir.path()).data.is_empty());
    }
}
