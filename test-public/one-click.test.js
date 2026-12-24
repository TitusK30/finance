// The Deploy to Cloudflare folder: it brings the same files the owner's deploy does, and never touches that deploy.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const repoFolder = path.join(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(repoFolder, name), "utf8");

test("the build brings the app and the relay, ready to serve", () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "one-click-"));
  const source = path.join(work, "source"), project = path.join(work, "project");
  // A throwaway repo with today's files, so the test needs no network.
  fs.mkdirSync(source);
  for (const name of ["index.html", "src", "icon.png", "push-worker.js", "guide.html", "preview.html", "relay"]) fs.cpSync(path.join(repoFolder, name), path.join(source, name), { recursive: true });
  const git = (...words) => execFileSync("git", ["-C", source, "-c", "user.name=test", "-c", "user.email=test@example.test", ...words], { stdio: "ignore" });
  git("init"); git("add", "-A"); git("commit", "-m", "sample");
  fs.cpSync(path.join(repoFolder, "one-click"), project, { recursive: true });
  execFileSync("node", ["get-the-app.mjs"], { cwd: project, env: { ...process.env, FINANCE_SOURCE: source }, stdio: "ignore" });
  assert.equal(fs.readFileSync(path.join(project, "worker.mjs"), "utf8"), read("relay/worker.mjs"));
  const scripts = [...read("index.html").matchAll(/(?:src|href)="((?:src\/|icon)[^"?]+)/g)].map((match) => match[1]);
  assert.ok(scripts.length > 30);
  for (const file of [...scripts, "index.html", "push-worker.js", "_headers"]) assert.ok(fs.existsSync(path.join(project, "site", file)), file);
  fs.rmSync(work, { recursive: true, force: true });
});

test("the two deploys carry the same app files, bindings and timer", () => {
  const ownerWorkflow = read(".github/workflows/deploy-relay.yml"), ownerConfig = read("relay/wrangler.toml"), oneClickConfig = read("one-click/wrangler.toml");
  const ownerFiles = ownerWorkflow.match(/cp -r (.+) relay\/site\//)[1].split(" ").sort();
  const oneClickFiles = JSON.parse(read("one-click/get-the-app.mjs").match(/APP_FILES = (\[.+\]);/)[1]).sort();
  assert.deepEqual(oneClickFiles, ownerFiles);
  const bindingsOf = (config) => [...config.matchAll(/^(?:binding|name) = "([A-Z_]+)"/gm)].map((match) => match[1]).filter((name) => !name.startsWith("REPLACE")).sort();
  assert.deepEqual(bindingsOf(oneClickConfig), [...bindingsOf(ownerConfig), "PUSH_DB"].sort(), "PUSH_DB is read back from the live relay by the owner's workflow");
  for (const setting of [/^compatibility_date = .+$/m, /^crons = .+$/m, /^keep_vars = true/m, /^simple = .+$/m]) assert.equal(oneClickConfig.match(setting)[0], ownerConfig.match(setting)[0]);
  assert.ok(!ownerWorkflow.includes("one-click"), "the owner's deploy does not use this folder");
});

test("only the two Plaid keys are asked for, and none is filled in", () => {
  assert.deepEqual(read("one-click/.dev.vars.example").trim().split("\n"), ['PLAID_CLIENT_ID=""', 'PLAID_SECRET=""']);
  const described = Object.keys(JSON.parse(read("one-click/package.json")).cloudflare.bindings);
  assert.deepEqual(described.sort(), ["PLAID_CLIENT_ID", "PLAID_ENV", "PLAID_SECRET", "PUSH_DB", "TOKENS"]);
});
