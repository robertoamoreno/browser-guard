import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifestPath = path.join(root, "manifest.json");
const manifest = readJson(manifestPath);
const errors = [];

checkManifestBasics();
checkManifestFiles();
checkPngIcons();
checkStoreAssets();
checkJavaScriptSyntax();

if (errors.length > 0) {
  console.error("Extension validation failed:");
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log(`Browser Guard ${manifest.version} validation passed.`);

function checkManifestBasics() {
  if (manifest.manifest_version !== 3) {
    errors.push("manifest_version must be 3.");
  }

  for (const key of ["name", "description", "version", "icons", "background", "action"]) {
    if (!manifest[key]) {
      errors.push(`manifest.json is missing required key: ${key}.`);
    }
  }

  if (String(manifest.name || "").length > 75) {
    errors.push("manifest name must be 75 characters or fewer.");
  }

  if (String(manifest.description || "").length > 132) {
    errors.push("manifest description must be 132 characters or fewer.");
  }

  if (!manifest.minimum_chrome_version) {
    errors.push("minimum_chrome_version should be set because tabCapture/offscreen behavior depends on modern Chrome.");
  }
}

function checkManifestFiles() {
  const fileRefs = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    manifest.options_page,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {})
  ];

  for (const overridePath of Object.values(manifest.chrome_url_overrides || {})) {
    fileRefs.push(overridePath);
  }

  for (const script of manifest.content_scripts || []) {
    fileRefs.push(...(script.js || []), ...(script.css || []));
  }

  for (const fileRef of fileRefs.filter(Boolean)) {
    if (!existsSync(path.join(root, fileRef))) {
      errors.push(`manifest references missing file: ${fileRef}.`);
    }
  }
}

function checkPngIcons() {
  const requiredSizes = [16, 32, 48, 128];
  for (const size of requiredSizes) {
    const iconPath = manifest.icons?.[String(size)];
    if (!iconPath) {
      errors.push(`manifest icons missing ${size}x${size}.`);
      continue;
    }

    const absoluteIconPath = path.join(root, iconPath);
    if (!existsSync(absoluteIconPath)) continue;

    const dimensions = readPngDimensions(absoluteIconPath);
    if (!dimensions) {
      errors.push(`${iconPath} is not a readable PNG file.`);
      continue;
    }

    if (dimensions.width !== size || dimensions.height !== size) {
      errors.push(`${iconPath} must be ${size}x${size}; found ${dimensions.width}x${dimensions.height}.`);
    }
  }
}

function checkStoreAssets() {
  const promoPath = path.join(root, "store-assets/promotional/promo-small-440x280.png");
  if (!existsSync(promoPath)) {
    errors.push("Missing required Chrome Web Store small promotional image.");
  } else {
    const dimensions = readPngDimensions(promoPath);
    if (!dimensions || dimensions.width !== 440 || dimensions.height !== 280) {
      errors.push("Small promotional image must be a 440x280 PNG.");
    }
  }

  const screenshotDirectory = path.join(root, "store-assets/screenshots");
  const screenshots = existsSync(screenshotDirectory)
    ? readdirSync(screenshotDirectory).filter((file) => file.endsWith(".png"))
    : [];

  if (screenshots.length === 0) {
    errors.push("At least one Chrome Web Store screenshot is required.");
  }

  for (const screenshot of screenshots) {
    const dimensions = readPngDimensions(path.join(screenshotDirectory, screenshot));
    const isValidSize =
      dimensions &&
      ((dimensions.width === 1280 && dimensions.height === 800) ||
        (dimensions.width === 640 && dimensions.height === 400));

    if (!isValidSize) {
      errors.push(`${screenshot} must be a 1280x800 or 640x400 PNG screenshot.`);
    }
  }
}

function checkJavaScriptSyntax() {
  for (const filePath of walk(path.join(root, "src")).filter((file) => file.endsWith(".js"))) {
    try {
      execFileSync("node", ["--check", filePath], { stdio: "pipe" });
    } catch (error) {
      errors.push(`JavaScript syntax check failed for ${path.relative(root, filePath)}: ${error.stderr || error.message}`);
    }
  }
}

function readPngDimensions(filePath) {
  const buffer = readFileSync(filePath);
  const signature = "89504e470d0a1a0a";
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== signature) return null;

  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20)
  };
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function walk(directory) {
  const entries = [];
  for (const entry of readdirSync(directory)) {
    const entryPath = path.join(directory, entry);
    const stats = statSync(entryPath);
    if (stats.isDirectory()) {
      entries.push(...walk(entryPath));
    } else if (stats.isFile()) {
      entries.push(entryPath);
    }
  }
  return entries;
}
