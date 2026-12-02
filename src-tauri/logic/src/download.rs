//! Downloads without curl: `ureq`, https only, redirects followed by hand so a redirect to plain http is refused.
use crate::release::OFFLINE;
use std::io::{Read, Write};
use std::path::Path;
use std::time::Duration;

const MAX_REDIRECTS: usize = 8;
const ATTEMPTS: usize = 3;

/// Where a redirect (`Location`) leads, resolved against the URL it came from. Only https is followed.
pub fn resolve_redirect(base: &str, location: &str) -> Result<String, String> {
    let base = url::Url::parse(base).map_err(|e| e.to_string())?;
    let next = base.join(location).map_err(|e| e.to_string())?;
    match next.scheme() {
        "https" => Ok(next.into()),
        _ => Err("Redirect mhux sigur.".into()),
    }
}

enum Fail {
    /// Worth another attempt (network, 5xx, 429).
    Retry(String),
    Fatal(String),
}

fn user_agent() -> String {
    "Xanditur (+https://github.com/Jacques-X/Xanditur)".to_string()
}

/// Copy `reader` to `writer` in chunks, reporting 0.0-1.0 against `expected` (nothing when it is 0).
pub fn copy_with_progress(reader: &mut dyn Read, writer: &mut dyn Write, expected: u64, progress: &mut dyn FnMut(f64)) -> Result<u64, String> {
    let mut buf = vec![0u8; 256 * 1024];
    let mut total = 0u64;
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        total += n as u64;
        if expected > 0 {
            progress((total as f64 / expected as f64).min(1.0));
        }
    }
    Ok(total)
}

fn fetch_once(url: &str, dest: &Path, expected: u64, progress: &mut dyn FnMut(f64)) -> Result<(), Fail> {
    let agent = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(60))
        .user_agent(&user_agent())
        .build();
    let mut current = url.to_string();
    let mut hops = 0;
    let resp = loop {
        match agent.get(&current).call() {
            Ok(r) if (300..400).contains(&r.status()) => {
                hops += 1;
                let location = r.header("Location").ok_or_else(|| Fail::Fatal(OFFLINE.into()))?;
                if hops > MAX_REDIRECTS {
                    return Err(Fail::Fatal(OFFLINE.into()));
                }
                current = resolve_redirect(&current, location).map_err(Fail::Fatal)?;
            }
            Ok(r) => break r,
            Err(ureq::Error::Status(code, _)) if code >= 500 || code == 429 => return Err(Fail::Retry(format!("HTTP {code}"))),
            Err(ureq::Error::Status(code, _)) => return Err(Fail::Fatal(format!("HTTP {code}"))),
            Err(e) => return Err(Fail::Retry(e.to_string())),
        }
    };
    let mut file = std::fs::File::create(dest).map_err(|e| Fail::Fatal(e.to_string()))?;
    copy_with_progress(&mut resp.into_reader(), &mut file, expected, progress).map_err(Fail::Retry)?;
    file.flush().map_err(|e| Fail::Fatal(e.to_string()))
}

/// Download `url` (https only) to `dest`. `progress` gets 0.0-1.0 while the file grows (only when
/// `expected_bytes` > 0). The caller checks size and checksum afterwards (`release::verify_file`) and owns
/// `dest`; a failed download leaves no file behind. Blocking: call it from `spawn_blocking`.
pub fn download(url: &str, dest: &Path, expected_bytes: u64, progress: &mut dyn FnMut(f64)) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Redirect mhux sigur.".into());
    }
    let _ = std::fs::remove_file(dest);
    let mut last = String::new();
    for attempt in 0..ATTEMPTS {
        match fetch_once(url, dest, expected_bytes, progress) {
            Ok(()) => {
                progress(1.0);
                return Ok(());
            }
            Err(Fail::Fatal(e)) => {
                eprintln!("[download] {url}: {e}");
                let _ = std::fs::remove_file(dest);
                return Err(OFFLINE.to_string());
            }
            Err(Fail::Retry(e)) => {
                eprintln!("[download] {url} (attempt {}): {e}", attempt + 1);
                last = e;
                let _ = std::fs::remove_file(dest);
                if attempt + 1 < ATTEMPTS {
                    std::thread::sleep(Duration::from_millis(500));
                }
            }
        }
    }
    eprintln!("[download] giving up on {url}: {last}");
    Err(OFFLINE.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_https_redirects_are_followed() {
        assert_eq!(resolve_redirect("https://github.com/a", "https://objects.githubusercontent.com/x").unwrap(), "https://objects.githubusercontent.com/x");
        assert_eq!(resolve_redirect("https://github.com/a/b", "/c").unwrap(), "https://github.com/c");
        assert!(resolve_redirect("https://github.com/a", "http://evil.example/x").is_err());
        assert!(download("http://example.com/x", Path::new("/tmp/never"), 0, &mut |_| {}).is_err());
    }

    #[test]
    fn progress_is_reported_against_the_expected_size() {
        let data = vec![7u8; 600_000];
        let mut out = Vec::new();
        let mut seen = Vec::new();
        let n = copy_with_progress(&mut data.as_slice(), &mut out, 600_000, &mut |f| seen.push(f)).unwrap();
        assert_eq!(n, 600_000);
        assert_eq!(out.len(), 600_000);
        assert!(seen.last().is_some_and(|f| (*f - 1.0).abs() < 1e-9));
        let mut none = Vec::new();
        copy_with_progress(&mut data.as_slice(), &mut Vec::new(), 0, &mut |f| none.push(f)).unwrap();
        assert!(none.is_empty(), "no size, no progress");
    }
}
