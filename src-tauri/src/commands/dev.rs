//! Dev-only utilities. This whole module is gated behind the `dev-screenshot`
//! feature in `main.rs`, so none of it is compiled into release builds.

use std::time::{SystemTime, UNIX_EPOCH};

/// Captures the app window's pixels (the real OS window, not the DOM) and
/// writes them as a PNG with NO frame, margin, or rounded corners.
///
/// xcap can't reliably enumerate a borderless window on Windows, so we capture
/// the whole monitor under the window and crop to the window rect. To make that
/// crop clean we: remove decorations, square the corners (Win11 rounds
/// borderless windows by default), and crop to the DWM "extended frame bounds"
/// (the true painted rect, excluding the invisible resize border that
/// `outer_position`/`outer_size` would include). After saving, the file is
/// revealed in the OS file manager.
#[tauri::command]
pub fn dev_screenshot(window: tauri::Window) -> Result<(), String> {
  window.set_decorations(false).map_err(|e| e.to_string())?;
  #[cfg(windows)]
  set_capture_style(&window, true);

  // Let DWM repaint the frameless, square, border-less window before grabbing it.
  std::thread::sleep(std::time::Duration::from_millis(150));

  let result = capture_window(&window);

  let _ = window.set_decorations(true);
  #[cfg(windows)]
  set_capture_style(&window, false);

  result
}

fn capture_window(window: &tauri::Window) -> Result<(), String> {
  let (wx, wy, ww, wh) = window_rect(window)?;

  let monitor = xcap::Monitor::from_point(wx, wy).map_err(|e| e.to_string())?;
  let mon_x = monitor.x().map_err(|e| e.to_string())?;
  let mon_y = monitor.y().map_err(|e| e.to_string())?;

  let full = monitor.capture_image().map_err(|e| e.to_string())?;
  let fw = full.width();
  let fh = full.height();
  // into_raw() + rebuild keeps us independent of whichever `image` version xcap
  // links against (its RgbaImage type wouldn't match ours otherwise).
  let raw = full.into_raw(); // RGBA8, len = 4 * fw * fh

  // Window rect relative to the monitor's top-left, clamped to the image.
  let ox = (wx - mon_x).max(0) as u32;
  let oy = (wy - mon_y).max(0) as u32;
  let cw = ww.min(fw.saturating_sub(ox));
  let ch = wh.min(fh.saturating_sub(oy));
  if cw == 0 || ch == 0 {
    return Err(format!(
      "empty crop: window {ww}x{wh} @({wx},{wy}) vs monitor {fw}x{fh} @({mon_x},{mon_y})"
    ));
  }

  let mut out = image::RgbaImage::new(cw, ch);
  for y in 0..ch {
    for x in 0..cw {
      let i = (((oy + y) * fw + (ox + x)) * 4) as usize;
      out.put_pixel(
        x,
        y,
        image::Rgba([raw[i], raw[i + 1], raw[i + 2], raw[i + 3]]),
      );
    }
  }

  let dir = dirs::picture_dir()
    .or_else(dirs::desktop_dir)
    .unwrap_or_else(|| std::path::PathBuf::from("."));
  let secs = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs())
    .unwrap_or(0);
  let path = dir.join(format!("elysis-{secs}.png"));

  out.save(&path).map_err(|e| e.to_string())?;
  reveal_in_file_manager(&path);
  Ok(())
}

/// Window content rect in physical pixels. On Windows uses the client rect
/// (pure content — excludes the non-client frame/border on every edge);
/// elsewhere falls back to the outer rect.
fn window_rect(window: &tauri::Window) -> Result<(i32, i32, u32, u32), String> {
  #[cfg(windows)]
  if let Some(rect) = client_rect(window) {
    return Ok(rect);
  }
  let pos = window.outer_position().map_err(|e| e.to_string())?;
  let size = window.outer_size().map_err(|e| e.to_string())?;
  Ok((pos.x, pos.y, size.width, size.height))
}

#[cfg(windows)]
fn hwnd(window: &tauri::Window) -> Option<windows::Win32::Foundation::HWND> {
  use raw_window_handle::{HasWindowHandle, RawWindowHandle};
  let handle = window.window_handle().ok()?;
  match handle.as_raw() {
    RawWindowHandle::Win32(h) => Some(windows::Win32::Foundation::HWND(
      h.hwnd.get() as *mut std::ffi::c_void
    )),
    _ => None,
  }
}

/// Toggle the Win11 chrome that would leak into the capture: when `capturing`,
/// square the corners and remove the 1px window border; otherwise restore the
/// defaults. Best-effort via DWM — failures are ignored.
#[cfg(windows)]
fn set_capture_style(window: &tauri::Window, capturing: bool) {
  use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DEFAULT,
    DWMWCP_DONOTROUND, DWM_WINDOW_CORNER_PREFERENCE,
  };
  let Some(hwnd) = hwnd(window) else { return };

  let corner: DWM_WINDOW_CORNER_PREFERENCE = if capturing {
    DWMWCP_DONOTROUND
  } else {
    DWMWCP_DEFAULT
  };
  // 0xFFFFFFFE = DWMWA_COLOR_NONE (no border); 0xFFFFFFFF = DWMWA_COLOR_DEFAULT.
  let border: u32 = if capturing { 0xFFFF_FFFE } else { 0xFFFF_FFFF };

  unsafe {
    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_WINDOW_CORNER_PREFERENCE,
      &corner as *const _ as *const std::ffi::c_void,
      std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
    );
    let _ = DwmSetWindowAttribute(
      hwnd,
      DWMWA_BORDER_COLOR,
      &border as *const _ as *const std::ffi::c_void,
      std::mem::size_of::<u32>() as u32,
    );
  }
}

/// Screen-space rect of the client (content) area in physical pixels. This is
/// exactly the webview content with no non-client frame, so cropping to it
/// drops the 1px Win11 border that the extended frame bounds would still keep.
#[cfg(windows)]
fn client_rect(window: &tauri::Window) -> Option<(i32, i32, u32, u32)> {
  use windows::Win32::Foundation::{POINT, RECT};
  use windows::Win32::Graphics::Gdi::ClientToScreen;
  use windows::Win32::UI::WindowsAndMessaging::GetClientRect;
  let hwnd = hwnd(window)?;
  let mut rc = RECT::default();
  let mut tl = POINT { x: 0, y: 0 };
  unsafe {
    GetClientRect(hwnd, &mut rc).ok()?;
    if !ClientToScreen(hwnd, &mut tl).as_bool() {
      return None;
    }
  }
  let w = (rc.right - rc.left).max(0) as u32;
  let h = (rc.bottom - rc.top).max(0) as u32;
  Some((tl.x, tl.y, w, h))
}

#[cfg(target_os = "windows")]
fn reveal_in_file_manager(path: &std::path::Path) {
  let _ = std::process::Command::new("explorer")
    .arg(format!("/select,{}", path.display()))
    .spawn();
}

#[cfg(target_os = "macos")]
fn reveal_in_file_manager(path: &std::path::Path) {
  let _ = std::process::Command::new("open")
    .args(["-R", &path.to_string_lossy()])
    .spawn();
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn reveal_in_file_manager(path: &std::path::Path) {
  // No reliable "select file" flag across Linux managers; open the folder.
  if let Some(parent) = path.parent() {
    let _ = open::that(parent);
  }
}
