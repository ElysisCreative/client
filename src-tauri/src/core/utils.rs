use std::{fs, path::PathBuf};

pub fn copy_dir_all(src: &PathBuf, dst: &PathBuf) -> std::io::Result<()> {
  fs::create_dir_all(dst)?;
  for entry in fs::read_dir(src)? {
    let entry = entry?;
    let ty = entry.file_type()?;
    let dst_path = dst.join(entry.file_name());
    if ty.is_dir() {
      copy_dir_all(&entry.path(), &dst_path)?;
    } else {
      if dst_path.exists() {
        let _ = fs::remove_file(&dst_path);
      }
      fs::copy(entry.path(), dst_path)?;
    }
  }
  Ok(())
}

pub async fn download(url: &str, path: &PathBuf) -> Result<(), String> {
  if let Some(parent) = path.parent() {
    fs::create_dir_all(parent).ok();
  }

  let bytes = reqwest::get(url)
    .await
    .map_err(|e| e.to_string())?
    .bytes()
    .await
    .map_err(|e| e.to_string())?;

  fs::write(path, &bytes).map_err(|e| e.to_string())?;
  Ok(())
}
