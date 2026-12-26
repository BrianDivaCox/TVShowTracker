const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const siteDir = path.join(rootDir, "_site");

// Clean staging directory
fs.rmSync(siteDir, { recursive: true, force: true });
fs.mkdirSync(siteDir, { recursive: true });

// Strictly allowlisted public web files
const requiredFiles = [
  "index.html",
  "main.js",
  "style.css",
  "version.json",
  ".nojekyll",
  "manifest.json",
  "sw.js"
];

for (const file of requiredFiles) {
  const src = path.join(rootDir, file);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
    throw new Error(`Missing required public file: ${file}`);
  }
  fs.copyFileSync(src, path.join(siteDir, file));
}

// Strictly allowlisted public icons directory
const iconsSrc = path.join(rootDir, "icons");
if (!fs.existsSync(iconsSrc) || !fs.statSync(iconsSrc).isDirectory()) {
  throw new Error("Missing required public directory: icons");
}
fs.cpSync(iconsSrc, path.join(siteDir, "icons"), { recursive: true });

// Fail-closed security verification: block non-public files/folders from _site
const forbidden = [
  "backups",
  "scripts",
  "firebase.json",
  ".firebaserc",
  ".github",
  ".git",
  ".gitignore",
  ".firebase",
  "CHANGELOG.md",
  "node_modules"
];

for (const entry of forbidden) {
  const target = path.join(siteDir, entry);
  if (fs.existsSync(target)) {
    throw new Error(`SECURITY ERROR: Forbidden entry staged in _site: ${entry}`);
  }
}

const allowedSet = new Set([...requiredFiles, "icons"]);
const staged = fs.readdirSync(siteDir).sort();
for (const entry of staged) {
  if (!allowedSet.has(entry)) {
    throw new Error(`SECURITY ERROR: Unexpected entry staged in _site: ${entry}`);
  }
}

console.log(`Staged public-only _site/ (${staged.length} entries): ${staged.join(", ")}`);
