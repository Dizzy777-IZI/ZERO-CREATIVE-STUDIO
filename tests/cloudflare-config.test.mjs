import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("Cloudflare Worker config serves the studio static files", () => {
  assert.match(wrangler, /^name\s*=\s*"zero-creative-studio"$/m);
  assert.match(wrangler, /^main\s*=\s*"src\/cloudflare\/worker\.js"$/m);
  assert.match(wrangler, /^\[assets\]$/m);
  assert.match(wrangler, /^directory\s*=\s*"\.\/web\/cloudflare"$/m);
});

test("Cloudflare deploy script is pinned to the local Wrangler dependency", () => {
  assert.equal(pkg.scripts.deploy, "wrangler deploy");
  assert.ok(pkg.devDependencies.wrangler);
  assert.equal(pkg.engines.node, ">=20");
});
