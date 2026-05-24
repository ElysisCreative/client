import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const config = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json"));
const version = config.version;

const basePath = `target/release/bundle/nsis`;

const currentName = `Modstack App_${version}_x64-setup.exe`;
const original = path.join(basePath, currentName);
const renamed = path.join(basePath, "modstack-setup.exe");

fs.readdirSync(basePath).forEach((file) => {
  if (
    file.startsWith("Modstack App_") &&
    file.endsWith(".exe") &&
    file !== currentName
  ) {
    fs.unlinkSync(path.join(basePath, file));
  }

  if (file.endsWith(".sig")) {
    fs.unlinkSync(path.join(basePath, file));
  }
});

console.log("📦 Archivo esperado:", original);
console.log("📁 Existe?", fs.existsSync(original));

if (!fs.existsSync(original)) {
  console.error("❌ No se encontró el .exe generado por Tauri");
  process.exit(1);
}

if (fs.existsSync(renamed)) {
  fs.unlinkSync(renamed);
}

console.log("📁 Renombrando...");
fs.renameSync(original, renamed);

console.log("🔐 Firmando...");
execSync(`tauri signer sign "${renamed}"`, { stdio: "inherit" });

const sigPath = `${renamed}.sig`;
if (!fs.existsSync(sigPath)) {
  console.error("❌ No se generó la firma (.sig)");
  process.exit(1);
}

const signature = fs.readFileSync(sigPath, "utf-8").trim();

const url = `https://cdn.stackedhost.crysistudio.xyz/modstack/release/latest/modstack-setup.exe`;

const update = {
  version,
  notes: "Auto update",
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      url,
      signature,
    },
  },
};

const outputJson = path.join(basePath, "update.json");
fs.writeFileSync(outputJson, JSON.stringify(update, null, 2));

console.log("✅ Release listo!");
