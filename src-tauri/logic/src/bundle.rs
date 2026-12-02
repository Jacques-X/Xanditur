//! Moving a sequence between Macs, and finding files that moved:
//! - **export**: a folder `<name>/` with `sequence.json` and `files/` holding a copy of every file the sequence
//!   names; the JSON names them relative to the folder (`files/<name>`). The originals are only read.
//! - **import**: the opposite: read `sequence.json`, turn the relative names back into full paths inside that
//!   folder. A name that is absolute or climbs out of the folder (`..`) is refused.
//! - **find_by_name**: look under a folder for files with given names (relink after a move).
//! - **converted_name**: the file name of the PDF made from a Keynote / PowerPoint file.
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};

pub const SEQUENCE_FILE: &str = "sequence.json";
pub const FILES_DIR: &str = "files";
pub const FORMAT: &str = "xanditur-sequence";
pub const VERSION: u64 = 1;

/// What an export did: the folder made, how many files were copied, and the ones that were not there.
#[derive(Debug, serde::Serialize)]
pub struct Exported {
    pub folder: String,
    pub copied: usize,
    pub missing: Vec<String>,
}

/// A name safe for a folder or file on macOS and on a USB stick (FAT/exFAT): no `/ \ : * ? " < > |`, no control
/// characters, not starting with a dot, trimmed, at most 120 characters. Empty → `fallback`.
pub fn safe_name(name: &str, fallback: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '-' } else { c })
        .collect();
    let t = cleaned.trim().trim_start_matches('.').trim();
    let t: String = t.chars().take(120).collect();
    if t.is_empty() { fallback.to_string() } else { t }
}

/// `base` if nothing is there, else `base 2`, `base 3`… (folders).
fn unique_dir(parent: &Path, base: &str) -> PathBuf {
    let first = parent.join(base);
    if !first.exists() {
        return first;
    }
    (2..10_000).map(|n| parent.join(format!("{base} {n}"))).find(|p| !p.exists()).unwrap_or(first)
}

/// `name.ext`, `name (2).ext`… not yet in `taken` (compared without case: the Mac's disk ignores it).
fn unique_file(taken: &mut HashSet<String>, name: &str) -> String {
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    let mut candidate = name.to_string();
    let mut n = 2;
    while taken.contains(&candidate.to_lowercase()) {
        candidate = format!("{stem} ({n}){ext}");
        n += 1;
    }
    taken.insert(candidate.to_lowercase());
    candidate
}

/// Copy the sequence `show` (its JSON as the app stores it) into a new folder under `parent`.
/// `progress(done, total, file name)` is called before each copy and once at the end.
pub fn export(parent: &Path, show: &Value, mut progress: impl FnMut(usize, usize, &str)) -> Result<Exported, String> {
    if !parent.is_dir() {
        return Err("Il-folder ma nstabx.".into());
    }
    let name = safe_name(show.get("name").and_then(Value::as_str).unwrap_or(""), "Sekwenza");
    let folder = unique_dir(parent, &name);
    let files = folder.join(FILES_DIR);
    std::fs::create_dir_all(&files).map_err(|e| e.to_string())?;

    let items = show.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    // Each file once, even when the sequence names it twice.
    let mut order: Vec<String> = Vec::new();
    for it in &items {
        if let Some(p) = it.get("path").and_then(Value::as_str) {
            if !order.iter().any(|x| x == p) {
                order.push(p.to_string());
            }
        }
    }
    let total = order.len();
    let mut taken = HashSet::new();
    let mut map: HashMap<String, String> = HashMap::new();
    let mut missing = Vec::new();
    for (i, p) in order.iter().enumerate() {
        let src = Path::new(p);
        let base = src.file_name().and_then(|s| s.to_str()).unwrap_or("file");
        progress(i, total, base);
        if !src.is_file() {
            missing.push(p.clone());
            continue;
        }
        let target = unique_file(&mut taken, &safe_name(base, "file"));
        let dest = files.join(&target);
        let partial = files.join(format!(".{target}.partial"));
        std::fs::copy(src, &partial).map_err(|e| format!("{base}: {e}"))?;
        std::fs::rename(&partial, &dest).map_err(|e| e.to_string())?;
        map.insert(p.clone(), format!("{FILES_DIR}/{target}"));
    }
    progress(total, total, "");

    // The JSON with relative names. Items whose file was missing keep only their name (they import as missing).
    let mut out = show.clone();
    if let Some(arr) = out.get_mut("items").and_then(Value::as_array_mut) {
        for it in arr.iter_mut() {
            let p = it.get("path").and_then(Value::as_str).unwrap_or("").to_string();
            let rel = map.get(&p).cloned().unwrap_or_else(|| {
                let base = Path::new(&p).file_name().and_then(|s| s.to_str()).unwrap_or("file");
                format!("{FILES_DIR}/{base}")
            });
            it["path"] = Value::String(rel);
            if let Some(obj) = it.as_object_mut() {
                obj.remove("source"); // the original Keynote/PowerPoint path means nothing on another Mac
            }
        }
    }
    if let Some(obj) = out.as_object_mut() {
        obj.insert("format".into(), json!(FORMAT));
        obj.insert("version".into(), json!(VERSION));
    }
    let text = serde_json::to_string_pretty(&out).map_err(|e| e.to_string())?;
    std::fs::write(folder.join(SEQUENCE_FILE), text).map_err(|e| e.to_string())?;
    Ok(Exported { folder: folder.to_string_lossy().into_owned(), copied: map.len(), missing })
}

/// A relative name from `sequence.json` → a path inside `folder`, or None when it would leave the folder.
fn inside(folder: &Path, rel: &str) -> Option<PathBuf> {
    let r = Path::new(rel);
    if rel.is_empty() || r.is_absolute() {
        return None;
    }
    if r.components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)) {
        return None;
    }
    Some(folder.join(r))
}

/// Read an exported sequence (`path` is its folder or its `sequence.json`) → the JSON with full paths.
/// Items with a name that leaves the folder are dropped.
pub fn import(path: &Path) -> Result<Value, String> {
    let (folder, file) = if path.is_dir() {
        (path.to_path_buf(), path.join(SEQUENCE_FILE))
    } else {
        (path.parent().map(Path::to_path_buf).ok_or("Il-folder ma nstabx.")?, path.to_path_buf())
    };
    let text = std::fs::read_to_string(&file).map_err(|_| "Dan il-folder mhux sekwenza esportata minn Xanditur (m'hemmx sequence.json).".to_string())?;
    let mut v: Value = serde_json::from_str(&text).map_err(|_| "Is-sequence.json ma nfehimx.".to_string())?;
    if v.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err("Dan il-file mhux sekwenza ta' Xanditur.".into());
    }
    if v.get("version").and_then(Value::as_u64).unwrap_or(0) > VERSION {
        return Err("Din is-sekwenza saret b'version aktar ġdida ta' Xanditur. Aġġorna l-app.".into());
    }
    let items = v.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    let kept: Vec<Value> = items
        .into_iter()
        .filter_map(|mut it| {
            let rel = it.get("path").and_then(Value::as_str)?.to_string();
            let full = inside(&folder, &rel)?;
            it["path"] = Value::String(full.to_string_lossy().into_owned());
            Some(it)
        })
        .collect();
    v["items"] = Value::Array(kept);
    if let Some(obj) = v.as_object_mut() {
        obj.remove("format");
        obj.remove("version");
    }
    Ok(v)
}

/// Look under `root` (not following links, skipping hidden folders and app bundles, at most `max_depth` levels
/// and `max_entries` entries) for files named like `names` (case ignored). → lowercased name → first full path.
pub fn find_by_name(root: &Path, names: &[String], max_depth: usize, max_entries: usize) -> HashMap<String, String> {
    let wanted: HashSet<String> = names.iter().map(|n| n.to_lowercase()).collect();
    let mut found = HashMap::new();
    let mut seen = 0usize;
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        let mut subdirs = Vec::new();
        for e in rd.flatten() {
            seen += 1;
            if seen > max_entries || found.len() == wanted.len() {
                return found;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                if depth < max_depth && !name.to_lowercase().ends_with(".app") {
                    subdirs.push(e.path());
                }
            } else if ft.is_file() {
                let low = name.to_lowercase();
                if wanted.contains(&low) && !found.contains_key(&low) {
                    found.insert(low, e.path().to_string_lossy().into_owned());
                }
            }
        }
        // Nearer folders first: push deeper ones so that they are popped after this level's siblings.
        subdirs.sort();
        for d in subdirs.into_iter().rev() {
            stack.insert(0, (d, depth + 1));
        }
    }
    found
}

/// Keynote / PowerPoint / OpenDocument presentations that are turned into a PDF.
pub const DECKS: [&str; 4] = ["key", "pptx", "ppt", "odp"];

pub fn is_deck(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| DECKS.contains(&e.to_lowercase().as_str()))
}

/// The PDF's file name for a deck: its name plus a hash of the full path, size and modification time, so a changed
/// deck makes a new PDF and the same deck is converted once.
pub fn converted_name(path: &Path, size: u64, mtime_secs: u64) -> String {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("deck");
    let mut h = Sha256::new();
    h.update(path.to_string_lossy().as_bytes());
    h.update(size.to_le_bytes());
    h.update(mtime_secs.to_le_bytes());
    let hex: String = h.finalize().iter().take(6).map(|b| format!("{b:02x}")).collect();
    format!("{}-{hex}.pdf", safe_name(stem, "deck"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("xanditur-bundle-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn safe_names() {
        assert_eq!(safe_name("Festa: San Ġużepp/2026", "x"), "Festa- San Ġużepp-2026");
        assert_eq!(safe_name("  ..hidden ", "x"), "hidden");
        assert_eq!(safe_name("", "Sekwenza"), "Sekwenza");
        assert_eq!(safe_name(&"a".repeat(300), "x").chars().count(), 120);
    }

    #[test]
    fn export_then_import_round_trip() {
        let root = scratch("rt");
        let src = root.join("src");
        std::fs::create_dir_all(src.join("other")).unwrap();
        std::fs::write(src.join("a.png"), b"A").unwrap();
        std::fs::write(src.join("other").join("a.png"), b"B").unwrap(); // same name, different file
        let out = root.join("out");
        std::fs::create_dir_all(&out).unwrap();
        let p1 = src.join("a.png").to_string_lossy().into_owned();
        let p2 = src.join("other").join("a.png").to_string_lossy().into_owned();
        let gone = src.join("gone.mp4").to_string_lossy().into_owned();
        let show = json!({ "id": "s1", "name": "Festa: 2026", "items": [
            { "id": "i1", "path": p1, "notes": "hi", "source": "/x/deck.key" },
            { "id": "i2", "path": p2 },
            { "id": "i3", "path": p1 },
            { "id": "i4", "path": gone },
        ]});
        let mut calls = 0;
        let r = export(&out, &show, |_, _, _| calls += 1).unwrap();
        assert_eq!(r.copied, 2);
        assert_eq!(r.missing, vec![gone.clone()]);
        assert_eq!(calls, 4); // 3 files + the end
        let folder = PathBuf::from(&r.folder);
        assert_eq!(folder.file_name().unwrap(), "Festa- 2026");
        let text = std::fs::read_to_string(folder.join(SEQUENCE_FILE)).unwrap();
        let v: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(v["format"], FORMAT);
        assert_eq!(v["items"][0]["path"], "files/a.png");
        assert_eq!(v["items"][1]["path"], "files/a (2).png");
        assert_eq!(v["items"][2]["path"], "files/a.png");
        assert!(v["items"][0].get("source").is_none());
        assert_eq!(std::fs::read(folder.join("files/a (2).png")).unwrap(), b"B");

        // A second export of the same name does not overwrite the first.
        let r2 = export(&out, &show, |_, _, _| {}).unwrap();
        assert!(r2.folder.ends_with("Festa- 2026 2"));

        let back = import(&folder).unwrap();
        assert_eq!(back["items"][0]["path"], folder.join("files/a.png").to_string_lossy().as_ref());
        assert_eq!(back["items"][0]["notes"], "hi");
        assert!(back.get("format").is_none());
        // Through the file itself too.
        assert_eq!(import(&folder.join(SEQUENCE_FILE)).unwrap()["items"].as_array().unwrap().len(), 4);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn import_refuses_names_that_leave_the_folder() {
        let root = scratch("esc");
        let seq = json!({ "format": FORMAT, "version": 1, "id": "s", "items": [
            { "path": "../secret.png" }, { "path": "/etc/passwd" }, { "path": "files/ok.png" }, { "path": "" }
        ]});
        std::fs::write(root.join(SEQUENCE_FILE), seq.to_string()).unwrap();
        let v = import(&root).unwrap();
        let items = v["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert!(items[0]["path"].as_str().unwrap().ends_with("files/ok.png"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn import_refuses_other_files() {
        let root = scratch("other");
        assert!(import(&root).is_err());
        std::fs::write(root.join(SEQUENCE_FILE), r#"{"items":[]}"#).unwrap();
        assert!(import(&root).is_err());
        std::fs::write(root.join(SEQUENCE_FILE), format!(r#"{{"format":"{FORMAT}","version":99,"items":[]}}"#)).unwrap();
        assert!(import(&root).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn finds_moved_files_by_name() {
        let root = scratch("find");
        std::fs::create_dir_all(root.join("a/b")).unwrap();
        std::fs::create_dir_all(root.join(".hidden")).unwrap();
        std::fs::create_dir_all(root.join("X.app")).unwrap();
        std::fs::write(root.join("a/b/Festa.PDF"), b"").unwrap();
        std::fs::write(root.join("near.png"), b"").unwrap();
        std::fs::write(root.join("a/near.png"), b"").unwrap();
        std::fs::write(root.join(".hidden/secret.png"), b"").unwrap();
        std::fs::write(root.join("X.app/inside.png"), b"").unwrap();
        let names: Vec<String> = ["festa.pdf", "near.png", "secret.png", "inside.png", "none.mp4"].iter().map(|s| s.to_string()).collect();
        let f = find_by_name(&root, &names, 8, 10_000);
        assert!(f["festa.pdf"].ends_with("a/b/Festa.PDF"));
        assert_eq!(f["near.png"], root.join("near.png").to_string_lossy()); // the nearer one wins
        assert!(!f.contains_key("secret.png") && !f.contains_key("inside.png") && !f.contains_key("none.mp4"));
        // Depth limit.
        assert!(!find_by_name(&root, &names, 1, 10_000).contains_key("festa.pdf"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn deck_names() {
        assert!(is_deck(Path::new("/a/Show.KEY")) && is_deck(Path::new("x.pptx")) && !is_deck(Path::new("x.pdf")));
        let a = converted_name(Path::new("/a/Festa 2026.key"), 10, 100);
        assert!(a.starts_with("Festa 2026-") && a.ends_with(".pdf") && a.len() == "Festa 2026-".len() + 12 + 4);
        assert_ne!(a, converted_name(Path::new("/a/Festa 2026.key"), 10, 101));
        assert_eq!(a, converted_name(Path::new("/a/Festa 2026.key"), 10, 100));
    }
}
