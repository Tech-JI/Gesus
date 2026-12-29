//! Successful widget reads are shared across Gesus windows in memory only.
//! Different services and semesters never wait on the same lock.
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Default)]
pub(crate) struct DashboardCache {
    revision: u64,
    slots: HashMap<(String, u64, u64), Slot>,
}

#[derive(Clone, Default)]
pub(crate) struct Slot(Arc<Mutex<Option<(u64, Value)>>>);

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn day(time: u64) -> u64 {
    (time + 8 * 3600) / 86400
}
impl DashboardCache {
    // Called on the UI thread. Credential changes detach any in-flight reads.
    pub(crate) fn slot(&mut self, revision: u64, params: &Value) -> Option<Slot> {
        if self.revision != revision {
            self.revision = revision;
            self.slots.clear();
        }
        let service = params["service"].as_str()?;
        let (year, term) = match service {
            "degree" | "mydegree" | "second_class" => (0, 0),
            "schedule" => {
                let year = params["year"].as_u64()?;
                let term = params["term"].as_u64()?;
                if !(2000..=2100).contains(&year) || !matches!(term, 3 | 12 | 16) {
                    return None;
                }
                (year, term)
            }
            _ => return None,
        };
        Some(
            self.slots
                .entry((service.into(), year, term))
                .or_default()
                .clone(),
        )
    }
}

impl Slot {
    // Worker thread only. Coalesce simultaneous reads, including a reload while
    // the first window is still waiting for the portal.
    pub(crate) fn read(&self, force: bool, fetch: impl FnOnce() -> Value) -> Value {
        let Ok(mut previous) = self.0.lock() else {
            return fetch();
        };
        if let Some((date, value)) = previous.as_ref() {
            if !force && *date == day(now()) {
                return value.clone();
            }
        }
        let mut result = fetch();
        if result["result"].is_object() && result.get("error").is_none() {
            // Keep the original read time when another window reuses this response.
            let checked = now();
            result["checked"] = Value::from(checked * 1000);
            *previous = Some((day(checked), result.clone()));
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn daily_reads_are_scoped_and_failures_do_not_replace_good_results() {
        let mut cache = DashboardCache::default();
        let mut args = json!({"service":"schedule","year":2026,"term":3});
        let first = cache.slot(1, &args).unwrap();
        let saved = json!({"result":{"classes":[]}});
        let saved = first.read(false, || saved);
        assert!(saved["checked"].as_u64().unwrap() > 0);
        assert_eq!(
            cache.slot(1, &args).unwrap().read(false, || panic!()),
            saved
        );
        first.read(true, || json!({"error":"unavailable"}));
        assert_eq!(first.read(false, || panic!()), saved);
        args["term"] = json!(12);
        assert_eq!(cache.slot(1, &args).unwrap().read(false, || json!(1)), 1);
        args["term"] = json!(3);
        assert_eq!(cache.slot(2, &args).unwrap().read(false, || json!(2)), 2);
        assert!(cache.slot(2, &json!({"service":"planner"})).is_none());
        assert_ne!(day(16 * 3600 - 1), day(16 * 3600));
    }
}
