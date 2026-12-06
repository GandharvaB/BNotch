#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, "");
    const val = argv[i + 1];
    if (key && val) opts[key] = val;
  }
  return opts;
}

const {
  dir = "dist-artifacts",
  version = "0.1.0",
  repo = "GandharvaB/BNotch",
  tag = "v0.1.0",
} = parseArgs(process.argv.slice(2));

const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
const baseUrl = `https://github.com/${repo}/releases/download/${tag}`;
const platforms = {};

function attachIfSigned(matcher, platformKey) {
  const pkg = entries.find((name) => matcher(name) && !name.endsWith(".sig"));
  if (!pkg) return;
  const sig = `${pkg}.sig`;
  if (!entries.includes(sig)) return;
  const signature = fs.readFileSync(path.join(dir, sig), "utf8").trim();
  if (!signature) return;
  platforms[platformKey] = {
    signature,
    url: `${baseUrl}/${pkg}`,
  };
}

attachIfSigned(
  (n) => n.endsWith(".app.tar.gz") && (n.includes("aarch64") || n.includes("arm64")),
  "darwin-aarch64",
);
attachIfSigned(
  (n) => n.endsWith(".app.tar.gz") && (n.includes("x64") || n.includes("x86_64")),
  "darwin-x86_64",
);
attachIfSigned(
  (n) => n.endsWith("-setup.exe") && (n.includes("x64") || !n.includes("arm64")),
  "windows-x86_64",
);

if (Object.keys(platforms).length === 0) {
  console.log("No .sig updater signatures found (unsigned release build); skipping latest.json.");
  process.exit(0);
}

const manifest = {
  version,
  notes: `BNotch v${version}`,
  pub_date: new Date().toISOString(),
  platforms,
};

const outPath = path.join(dir, "latest.json");
fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`Generated ${outPath} with platforms: ${Object.keys(platforms).join(", ")}`);
