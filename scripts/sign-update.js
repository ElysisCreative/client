import fs from "fs";
import path from "path";
import crypto from "crypto";
import { execSync } from "child_process";

const config = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf-8"));
const version = config.version;

function sha512b64(filePath) {
  return crypto.createHash("sha512").update(fs.readFileSync(filePath)).digest("base64");
}

function sign(filePath) {
  const sigPath = `${filePath}.sig`;
  if (fs.existsSync(sigPath)) fs.unlinkSync(sigPath);
  execSync(`pnpm tauri signer sign "${filePath}"`, { stdio: "inherit" });
  if (!fs.existsSync(sigPath)) {
    console.error(`❌ No se generó .sig para ${filePath}`);
    process.exit(1);
  }
  return fs.readFileSync(sigPath, "utf-8").trim();
}

function findFirst(dir, suffix) {
  if (!fs.existsSync(dir)) return null;
  const f = fs.readdirSync(dir).find((x) => x.endsWith(suffix) && !x.endsWith(".sig"));
  return f ? path.join(dir, f) : null;
}

function buildUrl(filename) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (repo) return `https://github.com/${repo}/releases/download/v${version}/${filename}`;
  const base = process.env.UPDATE_BASE_URL ?? "http://localhost";
  return `${base.replace(/\/$/, "")}/${filename}`;
}

// ── merge mode ─────────────────────────────────────────────────────────────

if (process.argv[2] === "merge") {
  const artifactsDir = "artifacts";
  const sources = ["linux-artifacts", "macos-artifacts", "windows-artifacts"];

  let mergedVersion, pub_date, notes;
  const platforms = {};

  for (const name of sources) {
    const fragmentPath = path.join(artifactsDir, name, "update-fragment.json");
    if (!fs.existsSync(fragmentPath)) {
      console.warn(`⚠️  Fragmento no encontrado: ${fragmentPath}`);
      continue;
    }
    const fragment = JSON.parse(fs.readFileSync(fragmentPath, "utf-8"));
    mergedVersion = fragment.version;
    pub_date = fragment.pub_date;
    notes = fragment.notes;
    Object.assign(platforms, fragment.platforms);
    console.log(`✅ ${name}: ${Object.keys(fragment.platforms).join(", ")}`);
  }

  if (!mergedVersion || !Object.keys(platforms).length) {
    console.error("❌ No se encontraron fragmentos válidos");
    process.exit(1);
  }

  const outputPath = path.join(artifactsDir, "update.json");
  fs.writeFileSync(outputPath, JSON.stringify({ version: mergedVersion, notes, pub_date, platforms }, null, 2));
  console.log(`\n✅ update.json generado (${Object.keys(platforms).join(", ")})`);
  process.exit(0);
}

// ── per-platform sign + fragment mode ──────────────────────────────────────

const pub_date = new Date().toISOString();
const p = process.platform;
const platforms = {};

if (p === "win32") {
  const dir = "target/release/bundle/nsis";
  const exeName = `Elysis Client_${version}_x64-setup.exe`;
  const exePath = path.join(dir, exeName);

  if (!fs.existsSync(exePath)) {
    console.error(`❌ No encontrado: ${exePath}`);
    process.exit(1);
  }

  console.log("🔐 Firmando exe...");
  const signature = sign(exePath);
  platforms["windows-x86_64"] = { url: buildUrl(exeName), signature };
  console.log(`✅ ${exeName}`);
} else if (p === "linux") {
  const appPath = findFirst("target/release/bundle/appimage", ".AppImage");
  if (appPath) {
    console.log("🔐 Firmando AppImage...");
    const signature = sign(appPath);
    platforms["linux-x86_64"] = { url: buildUrl(path.basename(appPath)), signature };
    console.log(`✅ ${path.basename(appPath)}`);
  } else {
    console.log("ℹ️  AppImage no encontrado, omitiendo (target no configurado)");
  }

  const debPath = findFirst("target/release/bundle/deb", ".deb");
  if (!debPath) {
    console.error("❌ DEB no encontrado en target/release/bundle/deb");
    process.exit(1);
  }
  console.log(`✅ ${path.basename(debPath)}`);

  const rpmPath = findFirst("target/release/bundle/rpm", ".rpm");
  if (!rpmPath) {
    console.error("❌ RPM no encontrado en target/release/bundle/rpm");
    process.exit(1);
  }
  console.log(`✅ ${path.basename(rpmPath)}`);
} else if (p === "darwin") {
  const universalDir = "target/universal-apple-darwin/release/bundle";
  const regularDir = "target/release/bundle";
  const bundleDir = fs.existsSync(universalDir) ? universalDir : regularDir;

  // El updater instala desde el .app.tar.gz (no sabe abrir un DMG); el DMG es
  // solo para descargas manuales.
  const archivePath = findFirst(path.join(bundleDir, "macos"), ".app.tar.gz");
  if (!archivePath) {
    console.error(`❌ .app.tar.gz no encontrado en ${bundleDir}/macos (¿falta "app" en bundle.targets?)`);
    process.exit(1);
  }

  console.log("🔐 Firmando .app.tar.gz...");
  const signature = sign(archivePath);
  const archiveName = path.basename(archivePath);
  const url = buildUrl(archiveName);
  platforms["darwin-x86_64"] = { url, signature };
  platforms["darwin-aarch64"] = { url, signature };
  console.log(`✅ ${archiveName}`);

  const dmgPath = findFirst(path.join(bundleDir, "dmg"), ".dmg");
  if (!dmgPath) {
    console.error(`❌ DMG no encontrado en ${bundleDir}/dmg`);
    process.exit(1);
  }
  console.log(`✅ ${path.basename(dmgPath)}`);
} else {
  console.error(`❌ Plataforma no soportada: ${p}`);
  process.exit(1);
}

const fragment = { version, notes: "Auto update", pub_date, platforms };
fs.writeFileSync("update-fragment.json", JSON.stringify(fragment, null, 2));
console.log(`\n✅ Fragmento listo (${Object.keys(platforms).join(", ")})`);
