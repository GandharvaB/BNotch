#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outPath = path.join(root, "THIRD_PARTY_LICENSES.md");

function collectCargoPackages() {
  const raw = execFileSync(
    process.env.CARGO_BIN || "cargo",
    ["metadata", "--format-version", "1", "--locked", "--manifest-path", "src-tauri/Cargo.toml"],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${process.env.HOME || ""}/.cargo/bin:${process.env.PATH || ""}`,
      },
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const meta = JSON.parse(raw);
  const seen = new Map();
  for (const pkg of meta.packages || []) {
    if (pkg.name === "bnotch") continue;
    const key = `${pkg.name}@${pkg.version}`;
    if (!seen.has(key)) {
      seen.set(key, {
        name: pkg.name,
        version: pkg.version,
        license: pkg.license || "See upstream crate manifest",
        repo: pkg.repository || pkg.homepage || "",
      });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function collectNpmPackages() {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const directNames = new Set([
    ...Object.keys(pkgJson.dependencies || {}),
    ...Object.keys(pkgJson.devDependencies || {}),
  ]);

  const collected = [];
  for (const name of Array.from(directNames).sort()) {
    const manifestPath = path.join(root, "node_modules", ...name.split("/"), "package.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const info = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      const license =
        typeof info.license === "string"
          ? info.license
          : info.license?.type || "See package manifest";
      const repo =
        typeof info.repository === "string"
          ? info.repository
          : info.repository?.url || info.homepage || "";
      collected.push({
        name: info.name || name,
        version: info.version || "0.0.0",
        license,
        repo: repo.replace(/^git\+/, "").replace(/\.git$/, ""),
        kind: name in (pkgJson.dependencies || {}) ? "runtime" : "dev",
      });
    } catch {
      // Skip malformed local manifest
    }
  }
  return collected;
}

const npmPkgs = collectNpmPackages();
const cargoPkgs = collectCargoPackages();

const lines = [
  "# Third-Party Licenses",
  "",
  "BNotch is licensed under the [MIT License](LICENSE).",
  "This notice is generated from resolved project manifests (`package.json` / `node_modules` and `src-tauri/Cargo.lock` via `cargo metadata`).",
  "",
  "## Bundled Native Helper (macOS)",
  "",
  "| Component | Version | License | Repository / Source |",
  "| --- | --- | --- | --- |",
  "| `ungive/mediaremote-adapter` | `v0.8.0` | `BSD-3-Clause` | https://github.com/ungive/mediaremote-adapter ([bundled license](src-tauri/resources/mediaremote-adapter/LICENSE.mediaremote-adapter)) |",
  "",
  "## Direct Frontend & Tooling Packages (npm)",
  "",
  "| Package | Version | Scope | License | Source |",
  "| --- | --- | --- | --- | --- |",
  ...npmPkgs.map(
    (p) => `| \`${p.name}\` | \`${p.version}\` | ${p.kind} | \`${p.license}\` | ${p.repo || "—"} |`,
  ),
  "",
  `## Resolved Rust Crates (${cargoPkgs.length} packages via Cargo.lock)`,
  "",
  "| Crate | Version | License | Source |",
  "| --- | --- | --- | --- |",
  ...cargoPkgs.map(
    (p) => `| \`${p.name}\` | \`${p.version}\` | \`${p.license}\` | ${p.repo || "—"} |`,
  ),
  "",
];

fs.writeFileSync(outPath, lines.join("\n"), "utf8");
console.log(
  `Wrote ${outPath} (${npmPkgs.length} direct npm packages, ${cargoPkgs.length} Rust crates + mediaremote-adapter).`,
);
