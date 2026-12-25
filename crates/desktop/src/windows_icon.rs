//! CEF's sandboxed Windows launcher is a copy of bootstrap.exe. Add the icon
//! to the staged copy, leaving the cached CEF distribution untouched.
use anyhow::{ensure, Context, Result};

fn resources(ico: &[u8]) -> Result<(Vec<u8>, Vec<&[u8]>)> {
    ensure!(
        ico.starts_with(&[0, 0, 1, 0]) && ico.len() >= 6,
        "Invalid ICO"
    );
    let count = u16::from_le_bytes([ico[4], ico[5]]) as usize;
    ensure!(
        count > 0 && ico.len() >= 6 + 16 * count,
        "Missing icon directory"
    );
    let mut group = ico[..6].to_vec();
    let mut images = Vec::new();
    for (i, entry) in ico[6..].as_chunks::<16>().0.iter().take(count).enumerate() {
        let size = u32::from_le_bytes(entry[8..12].try_into()?) as usize;
        let offset = u32::from_le_bytes(entry[12..16].try_into()?) as usize;
        let png = ico
            .get(offset..)
            .and_then(|data| data.get(..size))
            .context("Truncated icon")?;
        ensure!(png.starts_with(b"\x89PNG\r\n\x1a\n"), "Expected PNG icon");
        images.push(png);
        // GRPICONDIRENTRY replaces the ICO file offset with a resource ID.
        group.extend_from_slice(&entry[..12]);
        group.extend_from_slice(&((i + 1) as u16).to_le_bytes());
    }
    Ok((group, images))
}

#[cfg(windows)]
pub fn install(exe: &std::path::Path) -> Result<()> {
    use std::{io, os::windows::ffi::OsStrExt};
    use windows_sys::Win32::System::LibraryLoader::{
        BeginUpdateResourceW, EndUpdateResourceW, UpdateResourceW,
    };
    let (group, images) = resources(include_bytes!("../resources/gesus.ico"))?;
    let path: Vec<_> = exe.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: path is NUL-terminated and the update handle is ended exactly
    // once, discarding pending changes if any resource fails to write.
    let handle = unsafe { BeginUpdateResourceW(path.as_ptr(), 0) };
    if handle.is_null() {
        return Err(io::Error::last_os_error().into());
    }
    let write = |kind: u16, id: u16, data: &[u8]| {
        // SAFETY: Win32 accepts integer resource identifiers via MAKEINTRESOURCE.
        // The embedded ICO and group buffer outlive the update.
        unsafe {
            UpdateResourceW(
                handle,
                kind as usize as _,
                id as usize as _,
                0,
                data.as_ptr().cast(),
                data.len() as u32,
            ) != 0
        }
    };
    let ok = images
        .iter()
        .enumerate()
        .all(|(i, png)| write(3, (i + 1) as u16, png))
        && write(14, 1, &group);
    let error = (!ok).then(io::Error::last_os_error);
    let saved = unsafe { EndUpdateResourceW(handle, i32::from(!ok)) };
    if let Some(error) = error {
        return Err(error.into());
    }
    if saved == 0 {
        return Err(io::Error::last_os_error().into());
    }
    Ok(())
}

#[test]
fn launcher_icon_resources() {
    let bytes = include_bytes!("../resources/gesus.ico");
    let (group, images) = resources(bytes).unwrap();
    assert_eq!(images.len(), 6);
    assert_eq!(group.len(), 6 + 14 * images.len());
    for (i, size) in [16, 32, 48, 64, 128, 256].into_iter().enumerate() {
        let entry = &group[6 + 14 * i..];
        assert_eq!(entry[0], size as u8);
        assert_eq!(u16::from_le_bytes([entry[12], entry[13]]) as usize, i + 1);
        assert_eq!(
            u32::from_be_bytes(images[i][16..20].try_into().unwrap()),
            size
        );
    }
    assert!(resources(&bytes[..bytes.len() - 1]).is_err());
}
