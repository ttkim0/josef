// Publishes the GPU worker code with the site so a pod can bootstrap itself:
//   public/worker/backend.tar.gz, version.txt, start.sh
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const src = "backend";
const out = "public/worker";
mkdirSync(out, { recursive: true });
const hash = createHash("sha1");
const walk = (dir) => {
  for (const name of readdirSync(dir).sort()) {
    if (name === "__pycache__") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else { hash.update(p); hash.update(readFileSync(p)); }
  }
};
walk(src);
const version = hash.digest("hex").slice(0, 12);
execSync(`tar --exclude=__pycache__ -czf ${out}/backend.tar.gz -C ${src} .`);
writeFileSync(`${out}/version.txt`, version);
cpSync(`${src}/start.sh`, `${out}/start.sh`);
console.log(`worker ${version} packed`);
