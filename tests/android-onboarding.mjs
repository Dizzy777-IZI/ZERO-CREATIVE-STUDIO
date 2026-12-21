export const FIRST_RUN_ACTIONS = Object.freeze([
  "Accept & continue",
  "Agree & continue",
  "I agree",
  "Accept",
  "Use without an account",
  "Continue without an account",
  "Use Chrome without an account",
  "Continue as guest",
  "No thanks",
  "No, thanks",
  "Continue",
  "Next",
  "Got it",
  "Not now",
  "Skip",
  "Set as default browser",
  "Set as default",
  "Done",
  "Start browsing"
]);

function attribute(node, name) {
  const match = node.match(new RegExp("(?:^|\\s)" + name + "=\"([^\"]*)\""));
  return match?.[1] ?? "";
}

function normalizeUiLabel(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("en-US").replace(/[.!…]+$/, "");
}

export function shouldSendFirstRunFallback(resumedActivity, alreadySent = false) {
  return !alreadySent && /FirstRunActivity/.test(String(resumedActivity || ""));
}

export function findFirstRunAction(hierarchy) {
  const nodes = String(hierarchy || "").match(/<node\b[^>]*>/g) || [];
  for (const label of FIRST_RUN_ACTIONS) {
    for (const node of nodes) {
      if (normalizeUiLabel(attribute(node, "text")) !== normalizeUiLabel(label) &&
          normalizeUiLabel(attribute(node, "content-desc")) !== normalizeUiLabel(label)) continue;
      const bounds = attribute(node, "bounds").match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
      if (!bounds) continue;
      const [, left, top, right, bottom] = bounds.map(Number);
      if (right <= left || bottom <= top) continue;
      return { label, bounds: [left, top, right, bottom] };
    }
  }
  return null;
}

export function isFirstRunUiActive(hierarchy, resumedActivity = "") {
  return /FirstRunActivity/.test(String(resumedActivity)) || Boolean(findFirstRunAction(hierarchy));
}
