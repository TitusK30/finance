// Runs in Cloudflare just before each deploy: brings the newest app and relay from the public repo, so there is no code
// to paste, and running the build again is how you update. FINANCE_SOURCE can point at another copy of the repo.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SOURCE = process.env.FINANCE_SOURCE || "https://github.com/TitusK30/finance.git";
const APP_FILES = ["index.html", "src", "icon.png", "push-worker.js", "guide.html", "preview.html"];
const PAGE_HEADERS = "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n";

const copyFolder = mkdtempSync(join(tmpdir(), "finance-"));
execFileSync("git", ["clone", "--quiet", "--depth", "1", SOURCE, copyFolder], { stdio: "inherit" });
rmSync("site", { recursive: true, force: true });
for (const name of APP_FILES) cpSync(join(copyFolder, name), join("site", name), { recursive: true });
writeFileSync(join("site", "_headers"), PAGE_HEADERS);
cpSync(join(copyFolder, "relay", "worker.mjs"), "worker.mjs");
rmSync(copyFolder, { recursive: true, force: true });
console.log("The app and the relay are ready to deploy.");
