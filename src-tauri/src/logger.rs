// Through the `log` facade so they reach tauri-plugin-log: the session log
// file (see main.rs) as well as the terminal. `println!` only did the latter.
#[macro_export]
macro_rules! ilog {
  ($($arg:tt)*) => {{
    log::info!($($arg)*);
  }};
}

#[macro_export]
macro_rules! ilog_err {
  ($($arg:tt)*) => {{
    log::error!($($arg)*);
  }};
}
