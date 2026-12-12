import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";

const html = readFileSync(new URL("../web/cloudflare/prompt-studio.html", import.meta.url), "utf8");
const scriptTagStart = html.indexOf("<script>");
const scriptContentStart = scriptTagStart < 0 ? -1 : scriptTagStart + "<script>".length;
const scriptTagEnd = scriptContentStart < 0 ? -1 : html.indexOf("</script>", scriptContentStart);
const script = scriptTagEnd < 0 ? undefined : html.slice(scriptContentStart, scriptTagEnd);

function createHarness() {
  const elements = new Map();
  const ids = ["imageMode","videoMode","outputType","motionField","durationField","fpsField","subject","action","environment","style","aspect","camera","lens","lighting","palette","mood","motion","duration","fps","extra","negative","result","negativeResult","copyPrompt","copyAll","status","build","example","reset"];
  for (const id of ids) {
    const listeners = {};
    elements.set(id, {
      id, value: "", hidden: false, disabled: false, textContent: "",
      listeners, attributes: {}, classList: { toggle() {} },
      addEventListener(type, callback) { listeners[type] = callback; },
      setAttribute(name, value) { this.attributes[name] = value; }
    });
  }
  elements.get("aspect").value = "9:16 vertical";
  elements.get("duration").value = "5 seconds";
  elements.get("fps").value = "24 fps cinematic";
  const document = { getElementById(id) { return elements.get(id); } };
  runInNewContext(script, { document, navigator: { clipboard: { writeText: async () => {} } } });
  return elements;
}

test("Prompt Studio script parses and has no network or persistence calls", () => {
  assert.ok(script, "inline Prompt Studio script exists");
  assert.doesNotThrow(() => new Script(script));
  assert.doesNotMatch(script, /fetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|https?:\/\//i);
});

test("image prompt builder combines subject, style, framing, and negative prompt", () => {
  const el = createHarness();
  el.get("subject").value = "A cinematic portrait of an astronaut";
  el.get("style").value = "Cinematic photorealism";
  el.get("camera").value = "Close-up portrait";
  el.get("negative").value = "blurry, watermark";
  el.get("build").listeners.click();
  const result = el.get("result").textContent;
  assert.ok(result.includes("A cinematic portrait of an astronaut"));
  assert.ok(result.includes("Cinematic photorealism"));
  assert.ok(result.includes("Close-up portrait"));
  assert.ok(result.includes("Aspect ratio 9:16 vertical"));
  assert.equal(el.get("negativeResult").textContent, "blurry, watermark");
  assert.equal(el.get("copyPrompt").disabled, false);
});

test("video mode exposes motion controls and includes temporal consistency instructions", () => {
  const el = createHarness();
  el.get("videoMode").listeners.click();
  el.get("subject").value = "A red sports car";
  el.get("motion").value = "slow tracking shot";
  el.get("duration").value = "8 seconds";
  el.get("build").listeners.click();
  assert.equal(el.get("motionField").hidden, false);
  assert.equal(el.get("durationField").hidden, false);
  assert.ok(el.get("result").textContent.includes("slow tracking shot"));
  assert.ok(el.get("result").textContent.includes("Duration: 8 seconds"));
  assert.ok(el.get("result").textContent.includes("temporal consistency"));
});

test("Prompt Studio uses the shared workspace shell and labels itself as a local composer", () => {
  assert.match(html, /href="\.\/studio\.css"/);
  assert.match(html, /class="shell"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /class="skip-link"/);
  assert.match(html, /LOKAL · TANPA PANGGILAN AI/);
  assert.match(html, /Prompt gambar · Bahasa Inggris/);
  assert.match(html, /Hasil prompt/);
  assert.match(html, /ini prompt builder, bukan generator AI/i);
});

test("example action populates the selected mode and produces a complete prompt", () => {
  const el = createHarness();
  el.get("example").listeners.click();
  assert.equal(el.get("subject").value, "A premium futuristic sports car with sculpted aerodynamic lines");
  assert.ok(el.get("result").textContent.includes("Luxury commercial campaign"));
  assert.ok(el.get("result").textContent.includes("Aspect ratio 9:16 vertical"));
  assert.equal(el.get("copyPrompt").disabled, false);
  assert.equal(el.get("copyAll").disabled, false);
});

test("reset clears every prompt field and disables copy actions", () => {
  const el = createHarness();
  el.get("example").listeners.click();
  el.get("reset").listeners.click();
  for (const id of ["subject","action","environment","palette","mood","motion","extra","negative"]) {
    assert.equal(el.get(id).value, "", `${id} should be cleared`);
  }
  for (const id of ["style","aspect","camera","lens","lighting","duration","fps"]) {
    assert.equal(el.get(id).selectedIndex, 0, `${id} should return to its first option`);
  }
  assert.equal(el.get("result").textContent, "Isi subjek utama, lalu susun prompt.");
  assert.equal(el.get("negativeResult").textContent, "Belum ada negative prompt.");
  assert.equal(el.get("copyPrompt").disabled, true);
  assert.equal(el.get("copyAll").disabled, true);
});

test("switching between image and video modes preserves user input and updates controls", () => {
  const el = createHarness();
  el.get("subject").value = "A glass sculpture";
  el.get("videoMode").listeners.click();
  assert.equal(el.get("subject").value, "A glass sculpture");
  assert.equal(el.get("motionField").hidden, false);
  assert.equal(el.get("durationField").hidden, false);
  assert.equal(el.get("fpsField").hidden, false);
  el.get("imageMode").listeners.click();
  assert.equal(el.get("subject").value, "A glass sculpture");
  assert.equal(el.get("motionField").hidden, true);
  assert.equal(el.get("durationField").hidden, true);
  assert.equal(el.get("fpsField").hidden, true);
  assert.ok(el.get("result").textContent.includes("A glass sculpture"));
});

test("empty subject never enables copy actions even when optional fields are filled", () => {
  const el = createHarness();
  el.get("style").value = "Cinematic photorealism";
  el.get("negative").value = "blurry";
  el.get("build").listeners.click();
  assert.equal(el.get("copyPrompt").disabled, true);
  assert.equal(el.get("copyAll").disabled, true);
  assert.equal(el.get("result").textContent, "Isi subjek utama, lalu susun prompt.");
});
