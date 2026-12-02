//! Presentations as JSON files in `<app data>/presentations/<id>.json`. Only that folder is ever written to:
//! the files a presentation names are referenced by path and never copied, moved or changed.
use serde_json::Value;
use std::path::{Path, PathBuf};

/// An id that is safe as a file name: 1-64 of letters, digits, `-` and `_`.
pub fn safe_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn path_of(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !safe_id(id) {
        return Err("Il-ħoloq (id) tal-preżentazzjoni mhuwiex validu.".into());
    }
    Ok(dir.join(format!("{id}.json")))
}

/// Every readable presentation, newest `updated` first. A file that is not a JSON object is skipped.
pub fn list(dir: &Path) -> Vec<Value> {
    let mut out: Vec<Value> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("json"))
        .filter_map(|e| std::fs::read_to_string(e.path()).ok())
        .filter_map(|t| serde_json::from_str::<Value>(&t).ok())
        .filter(|v| v.is_object())
        .collect();
    let updated = |v: &Value| v.get("updated").and_then(|u| u.as_f64()).unwrap_or(0.0);
    out.sort_by(|a, b| updated(b).partial_cmp(&updated(a)).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// Write `<id>.json` (object only, `id` set to the file's id), through a temporary file so it is never half-written.
pub fn save(dir: &Path, id: &str, value: &Value) -> Result<(), String> {
    let path = path_of(dir, id)?;
    let mut value = value.clone();
    let Some(obj) = value.as_object_mut() else {
        return Err("Il-preżentazzjoni mhix oġġett JSON.".into());
    };
    obj.insert("id".into(), Value::String(id.to_string()));
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, format!("{text}\n")).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

pub fn delete(dir: &Path, id: &str) -> Result<(), String> {
    let path = path_of(dir, id)?;
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// For each path: is it a file that exists now? (A missing file shows a warning, never an error.)
pub fn files_exist(paths: &[String]) -> Vec<bool> {
    paths.iter().map(|p| !p.is_empty() && Path::new(p).is_absolute() && Path::new(p).is_file()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn scratch(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("xanditur-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn ids_are_safe_file_names() {
        assert!(safe_id("a1-B_2"));
        assert!(!safe_id(""));
        assert!(!safe_id("../x"));
        assert!(!safe_id("a/b"));
        assert!(!safe_id("a.json"));
        assert!(!safe_id(&"x".repeat(65)));
    }

    #[test]
    fn save_list_delete_round_trip_and_newest_first() {
        let dir = scratch("rt");
        save(&dir, "old", &json!({"name": "Qadim", "updated": 1.0})).unwrap();
        save(&dir, "new", &json!({"name": "Ġdid", "updated": 2.0, "id": "wrong"})).unwrap();
        std::fs::write(dir.join("broken.json"), "{oops").unwrap();
        std::fs::write(dir.join("list.json"), "[1,2]").unwrap();
        std::fs::write(dir.join("note.txt"), "x").unwrap();
        let all = list(&dir);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0]["name"], "Ġdid");
        assert_eq!(all[0]["id"], "new", "the file's id wins");
        assert!(!dir.join("new.json.tmp").exists());
        delete(&dir, "old").unwrap();
        delete(&dir, "old").unwrap(); // already gone: fine
        assert_eq!(list(&dir).len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn bad_ids_and_values_are_refused() {
        let dir = scratch("bad");
        assert!(save(&dir, "../evil", &json!({})).is_err());
        assert!(save(&dir, "ok", &json!([1])).is_err());
        assert!(delete(&dir, "a/b").is_err());
        assert!(list(&dir.join("missing")).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_file_is_reported_not_raised() {
        let dir = scratch("exist");
        let f = dir.join("a.png");
        std::fs::write(&f, "x").unwrap();
        let got = files_exist(&[f.to_string_lossy().into_owned(), dir.join("gone.png").to_string_lossy().into_owned(), "relative.png".into(), String::new(), dir.to_string_lossy().into_owned()]);
        assert_eq!(got, vec![true, false, false, false, false]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
