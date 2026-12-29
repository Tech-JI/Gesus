//! Successful widget reads are shared across Gesus windows in memory only.
//! Different services and semesters never wait on the same lock.
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Default)]
pub(crate) struct DashboardCache {
    revision: u64,
    slots: HashMap<Resource, Slot>,
}

#[derive(Clone, Copy, Hash, PartialEq, Eq)]
enum Resource {
    Schedule(u64, u64),
    Degree,
    Progress,
    Hours,
}

impl Resource {
    fn accepts(self, response: &Value) -> bool {
        if response.get("error").is_some() || response.get("status").is_some() {
            return false;
        }
        let v = &response["result"];
        fn rows(value: &Value, valid: impl Fn(&Value) -> bool) -> bool {
            value
                .as_array()
                .is_some_and(|items| items.iter().all(|row| row.is_object() && valid(row)))
        }
        fn course(row: &Value) -> bool {
            ["title", "code"].iter().any(|field| {
                row[*field]
                    .as_str()
                    .is_some_and(|text| !text.trim().is_empty())
            })
        }
        match self {
            Self::Schedule(year, term) => {
                rows(&v["classes"], |row| {
                    let day = &row["day"];
                    let day = day.as_u64().or_else(|| day.as_str()?.parse().ok());
                    course(row)
                        && day.is_some_and(|n| (1..=7).contains(&n))
                        && (row["period"].as_str().is_some_and(|s| !s.trim().is_empty())
                            || row["period"].as_u64().is_some_and(|n| n > 0))
                }) && v.get("year").is_none_or(|y| y == year)
                    && v.get("term").is_none_or(|t| t == term)
            }
            Self::Degree => {
                rows(&v["grades"], course)
                    && (v["plan"].is_null()
                        || rows(&v["plan"]["groups"], |group| {
                            group["courses"].is_null() || rows(&group["courses"], course)
                        }))
            }
            Self::Progress => rows(&v["groups"], |group| {
                group["counted"].is_number()
                    && group
                        .get("required")
                        .is_some_and(|n| n.is_null() || n.is_number())
                    && rows(&group["courses"], course)
                    && group["issues"]
                        .as_array()
                        .is_some_and(|items| items.iter().all(Value::is_string))
            }),
            Self::Hours => {
                v["hours"].is_number()
                    && rows(&v["records"], |record| {
                        (record["date"].is_null() || record["date"].is_string())
                            && (record["hours"].is_null() || record["hours"].is_number())
                    })
            }
        }
    }
}

#[derive(Clone)]
pub(crate) struct Slot {
    resource: Resource,
    state: Arc<Mutex<SlotState>>,
}

type SharedRead = Arc<OnceLock<(Value, bool)>>;

#[derive(Default)]
struct SlotState {
    saved: Option<(u64, Value)>,
    pending: Option<(u64, SharedRead)>,
}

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
        let resource = match service {
            "degree" => Resource::Degree,
            "mydegree" => Resource::Progress,
            "second_class" => Resource::Hours,
            "schedule" => {
                let year = params["year"].as_u64()?;
                let term = params["term"].as_u64()?;
                if !(2000..=2100).contains(&year) || !matches!(term, 3 | 12 | 16) {
                    return None;
                }
                Resource::Schedule(year, term)
            }
            _ => return None,
        };
        Some(
            self.slots
                .entry(resource)
                .or_insert_with(|| Slot {
                    resource,
                    state: Default::default(),
                })
                .clone(),
        )
    }
}

impl Slot {
    // Worker thread only. Coalesce simultaneous reads, including a reload while
    // the first window is still waiting for the portal.
    pub(crate) fn read(&self, force: bool, fetch: impl FnOnce() -> Value) -> Value {
        self.read_with_clock(force, now, fetch)
    }

    fn read_with_clock(
        &self,
        force: bool,
        clock: impl Fn() -> u64,
        fetch: impl FnOnce() -> Value,
    ) -> Value {
        let (started, pending) = {
            let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
            // Scope even in-flight reads to the day when they started.
            let started = clock();
            let date = day(started);
            if let Some((_, request)) = state.pending.as_ref().filter(|(d, _)| *d == date) {
                (started, request.clone())
            } else {
                if let Some((_, cached)) =
                    state.saved.as_ref().filter(|(d, _)| !force && *d == date)
                {
                    return cached.clone();
                }
                let request = Arc::new(OnceLock::new());
                state.pending = Some((date, request.clone()));
                (started, request)
            }
        };
        // No network I/O under the slot lock. A concurrent refresh shares
        // this attempt, including failures, without caching a failed result.
        let (result, valid) = pending.get_or_init(|| {
            let mut result = fetch();
            let valid = self.resource.accepts(&result);
            if valid {
                // Widget expiry must use the same day as this slot across midnight.
                result["checked"] = Value::from(started * 1000);
            }
            (result, valid)
        });
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if state
            .pending
            .as_ref()
            .is_some_and(|(_, active)| Arc::ptr_eq(active, &pending))
        {
            state.pending = None;
            if *valid {
                state.saved = Some((day(started), result.clone()));
            }
        }
        result.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{sync::mpsc, thread, time::Duration};

    const MIDNIGHT: u64 = 16 * 3600;
    const TIMEOUT: Duration = Duration::from_secs(5);

    fn blocked_read(
        slot: Slot,
        time: u64,
        response: Value,
    ) -> (mpsc::Sender<()>, thread::JoinHandle<Value>) {
        let (entered, started) = mpsc::channel();
        let (release, waiting) = mpsc::channel();
        let worker = thread::spawn(move || {
            slot.read_with_clock(
                true,
                || time,
                || {
                    entered.send(()).unwrap();
                    waiting.recv_timeout(TIMEOUT).unwrap();
                    response
                },
            )
        });
        started.recv_timeout(TIMEOUT).unwrap();
        (release, worker)
    }

    #[test]
    fn daily_reads_are_scoped_and_failures_do_not_replace_good_results() {
        let mut cache = DashboardCache::default();
        let mut args = json!({"service":"schedule","year":2026,"term":3});
        let first = cache.slot(1, &args).unwrap();
        let saved = first.read(false, || json!({"result":{"classes":[]}}));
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
        assert_ne!(day(MIDNIGHT - 1), day(MIDNIGHT));
    }

    #[test]
    fn midnight_does_not_extend_an_old_response_by_a_day() {
        let slot = DashboardCache::default()
            .slot(1, &json!({"service":"schedule","year":2026,"term":3}))
            .unwrap();
        let now = std::cell::Cell::new(MIDNIGHT - 1);
        let clock = || now.get();
        let old = slot.read_with_clock(false, clock, || {
            now.set(now.get() + 1);
            json!({"result":{"classes":[],"day":"old"}})
        });
        assert_eq!(old["checked"], (MIDNIGHT - 1) * 1000);
        let fresh = slot.read_with_clock(
            false,
            clock,
            || json!({"result":{"classes":[],"day":"new"}}),
        );
        assert_eq!(fresh["result"]["day"], "new");
        assert_eq!(fresh["checked"], MIDNIGHT * 1000);
    }

    #[test]
    fn late_yesterday_response_cannot_replace_today_in_the_same_slot() {
        let slot = DashboardCache::default()
            .slot(7, &json!({"service":"second_class"}))
            .unwrap();
        let yesterday = json!({"result":{"hours":10,"records":[]}});
        let today = json!({"result":{"hours":12,"records":[]}});
        let (release, old) = blocked_read(slot.clone(), MIDNIGHT - 1, yesterday.clone());
        let fresh = slot.read_with_clock(false, || MIDNIGHT, || today.clone());
        release.send(()).unwrap();
        assert_eq!(old.join().unwrap()["result"], yesterday["result"]);
        assert_eq!(fresh["result"], today["result"]);
        assert_eq!(slot.read_with_clock(false, || MIDNIGHT, || panic!()), fresh);
    }

    #[test]
    fn malformed_or_foreign_results_cannot_poison_daily_slots() {
        let mut cache = DashboardCache::default();
        for (service, good, bad) in [
            (
                "schedule",
                json!({"year":2026,"term":3,"classes":[]}),
                json!({"year":2026,"term":12,"classes":[]}),
            ),
            ("schedule", json!({"classes":[]}), json!({"classes":null})),
            ("schedule", json!({"classes":[]}), json!({"classes":[null]})),
            ("schedule", json!({"classes":[]}), json!({"classes":[{}]})),
            (
                "schedule",
                json!({"classes":[]}),
                json!({"classes":[{"day":2,"period":"3-4"}]}),
            ),
            ("degree", json!({"grades":[]}), json!({"grades":[{}]})),
            (
                "degree",
                json!({"grades":[]}),
                json!({"grades":"unavailable"}),
            ),
            (
                "degree",
                json!({"grades":[]}),
                json!({"grades":[],"plan":{"groups":[null]}}),
            ),
            (
                "mydegree",
                json!({"groups":[]}),
                json!({"groups":[{"courses":null}]}),
            ),
            ("mydegree", json!({"groups":[]}), json!({})),
            (
                "mydegree",
                json!({"groups":[]}),
                json!({"groups":[{"name":"Missing total","counted":2,"courses":[],"issues":[]}]}),
            ),
            (
                "second_class",
                json!({"hours":0,"records":[]}),
                json!({"records":[]}),
            ),
        ] {
            let slot = cache
                .slot(1, &json!({"service":service,"year":2026,"term":3}))
                .unwrap();
            let saved = slot.read(true, || json!({"result":good}));
            slot.read(true, || json!({"result":bad}));
            assert_eq!(
                slot.read(false, || panic!("lost valid data")),
                saved,
                "{service}"
            );
        }
    }

    #[test]
    fn switching_accounts_detaches_blocked_workers_and_preserves_other_terms() {
        let mut cache = DashboardCache::default();
        let args = json!({"service":"schedule","year":2026,"term":3});
        let old = cache.slot(7, &args).unwrap();
        let (release, worker) =
            blocked_read(old, MIDNIGHT, json!({"result":{"classes":[],"tag":"old"}}));
        let clock = || MIDNIGHT;
        let current = cache.slot(8, &args).unwrap();
        let new = current.read_with_clock(
            false,
            clock,
            || json!({"result":{"classes":[],"tag":"new"}}),
        );
        let spring = cache
            .slot(8, &json!({"service":"schedule","year":2026,"term":12}))
            .unwrap();
        let other = spring.read_with_clock(
            false,
            clock,
            || json!({"result":{"classes":[],"tag":"spring"}}),
        );
        release.send(()).unwrap();
        worker.join().unwrap();
        assert_eq!(
            cache
                .slot(8, &args)
                .unwrap()
                .read_with_clock(false, clock, || panic!()),
            new
        );
        assert_eq!(spring.read_with_clock(false, clock, || panic!()), other);
    }

    #[test]
    fn overlapping_forced_reads_share_one_failure_but_a_later_retry_can_run() {
        let slot = DashboardCache::default()
            .slot(3, &json!({"service":"degree"}))
            .unwrap();
        let saved = slot.read_with_clock(false, || MIDNIGHT, || json!({"result":{"grades":[]}}));
        let (release, worker) = blocked_read(slot.clone(), MIDNIGHT, json!({"error":"timeout"}));
        let (joined, registered) = mpsc::channel();
        let second = slot.clone();
        let follower = std::thread::spawn(move || {
            second.read_with_clock(
                true,
                || {
                    joined.send(()).unwrap();
                    MIDNIGHT
                },
                || json!({"error":"duplicate portal call"}),
            )
        });
        // The clock is read under the slot lock. Ending the first call here
        // ensures both windows are trying to refresh the same resource.
        let joined = registered.recv_timeout(TIMEOUT);
        release.send(()).unwrap();
        assert_eq!(worker.join().unwrap(), follower.join().unwrap());
        joined.unwrap();
        assert_eq!(slot.read_with_clock(false, || MIDNIGHT, || panic!()), saved);
        let next = slot.read(true, || json!({"result":{"grades":[],"new":true}}));
        assert_eq!(next["result"]["new"], true);
    }
}
