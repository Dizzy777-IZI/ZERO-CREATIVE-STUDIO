import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("Cloudflare Worker config serves static assets through the hardened Worker", () => {
  assert.match(wrangler, /^name\\s*=\\s*"zero-creative-studio"$/m);
  assert.match(wrangler, /^main\\s*=\\s*"src\\/cloudflare\\/worker\\.js"$/m);
  assert.match(wrangler, /^\\[assets\\]$/m);
  assert.match(wrangler, /^directory\\s*=\\s*"\\.\\/web\\/cloudflare"$/m);
  assert.match(wrangler, /^binding\\s*=\\s*"ASSETS"$/m);
  assert.match(wrangler, /^run_worker_first\\s*=\\s*true$/m);
});

test("Cloudflare deploy and preview scripts use the local Wrangler dependency", () => {
  assert.equal(pkg.scripts.deploy, "wrangler deploy");
  assert.equal(pkg.scripts.preview, "wrangler preview");
  assert.ok(pkg.devDependencies.wrangler);
  const minimum = pkg.devDependencies.wrangler.match(/\\d+\\.\\d+\\.\\d+/)?.[0];
  assert.ok(minimum, "Wrangler dependency must declare a minimum version");
  const [major, minor] = minimum.split(".").map(Number);
  assert.ok(major > 4 || (major === 4 && minor >= 135),
    "Worker Preview requires Wrangler 4.135.0 or newer");
  assert.equal(pkg.engines.node, ">=20");
});
