/// Whether the webview can draw with the GPU. Without it every animation
/// repaints on the CPU, so the UI turns the expensive ones off.
///
/// Linux only: WebKitGTK drops acceleration when GTK cannot create a GL context
/// ("Disabled hardware acceleration because GTK failed to initialize GL"), and
/// it hides the WebGL renderer, so the page cannot tell. Same check, on a
/// throwaway window: creating the context on the app's own would switch how GTK
/// paints it. Must run on the main thread, hence not async.
#[cfg(target_os = "linux")]
#[tauri::command]
pub fn has_hardware_acceleration() -> bool {
  use gtk::prelude::*;

  let window = gtk::Window::new(gtk::WindowType::Popup);
  window.realize();
  let accelerated = window
    .window()
    .and_then(|w| w.create_gl_context().ok())
    .is_some_and(|context| context.realize().is_ok());
  // SAFETY: created above and never shown; nothing else holds it.
  unsafe { window.destroy() };
  accelerated
}

/// The page detects software rendering on its own here (WebGL renderer).
#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub fn has_hardware_acceleration() -> bool {
  true
}
