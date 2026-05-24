use base64::{engine::general_purpose::STANDARD, Engine};
use tauri::command;

#[command]
pub async fn upload_skin_to_mojang(
  data_url: String,
  arm_style: String,
  access_token: String,
) -> Result<(), String> {
  let base64_data = data_url.split(",").nth(1).ok_or("dataUrl inválido")?;

  let bytes = STANDARD.decode(base64_data).map_err(|e| e.to_string())?;

  let variant = if arm_style == "slim" {
    "slim"
  } else {
    "classic"
  };

  let part = reqwest::multipart::Part::bytes(bytes)
    .file_name("skin.png")
    .mime_str("image/png")
    .map_err(|e| e.to_string())?;

  let form = reqwest::multipart::Form::new()
    .text("variant", variant.to_string())
    .part("file", part);

  let client = reqwest::Client::new();
  let res = client
    .post("https://api.minecraftservices.com/minecraft/profile/skins")
    .bearer_auth(&access_token)
    .multipart(form)
    .send()
    .await
    .map_err(|e| e.to_string())?;

  if res.status().is_success() {
    Ok(())
  } else {
    let status = res.status().to_string();
    let body = res.text().await.unwrap_or_default();
    Err(format!("{}: {}", status, body))
  }
}
