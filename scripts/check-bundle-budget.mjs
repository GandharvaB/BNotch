#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const MAX_TOTAL_GZIP_BYTES = 307_200; // 300 KB performance budget
const distAssets = path.resolve(process.cwd(), "dist", "assets");

if (!fs.existsSync(distAssets)) {
  console.error(`Missing build output at ${distAssets}. Run "pnpm build" first.`);
  process.exit(1);
}

const files = fs
  .readdirSync(distAssets)
  .filter((name) => name.endsWith(".js") || name.endsWith(".css"))
  .sort();

let totalRaw = 0;
let totalGzip = 0;

for (const file of files) {
  const fullPath = path.join(distAssets, file);
  const content = fs.readFileSync(fullPath);
  const gz = zlib.gzipSync(content, { level: 9 });
  totalRaw += content.length;
  totalGzip += gz.length;
  console.log(
    `  ${file.padEnd(36)} raw=${(content.length / 1024).toFixed(2).padStart(7)} KB   gzip=${(gz.length / 1024).toFixed(2).padStart(6)} KB`,
  );
}

const totalKb = (totalGzip / 1024).toFixed(2);
const budgetKb = (MAX_TOTAL_GZIP_BYTES / 1024).toFixed(2);
console.log(
  `Bundle total: ${(totalRaw / 1024).toFixed(2)} KB raw / ${totalKb} KB gzip (budget <= ${budgetKb} KB gzip)`,
);

if (totalGzip > MAX_TOTAL_GZIP_BYTES) {
  console.error(`FAIL: gzip bundle (${totalKb} KB) exceeds ${budgetKb} KB performance budget.`);
  process.exit(1);
}
