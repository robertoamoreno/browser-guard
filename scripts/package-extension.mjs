import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
const distDir = path.join(root, "dist");
const zipName = `browser-guard-${manifest.version}.zip`;
const zipPath = path.join(distDir, zipName);

mkdirSync(distDir, { recursive: true });
rmSync(zipPath, { force: true });

const packagePaths = [
  "manifest.json",
  "src",
  "assets/icons/icon-16.png",
  "assets/icons/icon-32.png",
  "assets/icons/icon-48.png",
  "assets/icons/icon-128.png",
  "LICENSE",
  "PRIVACY.md"
];

execFileSync("zip", ["-r", zipPath, ...packagePaths], {
  cwd: root,
  stdio: "inherit"
});

console.log(`Created ${path.relative(root, zipPath)}`);
