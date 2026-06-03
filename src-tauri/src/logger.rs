#[macro_export]
macro_rules! ilog {
  ($($arg:tt)*) => {{
    println!("[INFO] {}", format!($($arg)*));
  }};
}

#[macro_export]
macro_rules! ilog_err {
  ($($arg:tt)*) => {{
    eprintln!("[ERROR] {}", format!($($arg)*));
  }};
}
