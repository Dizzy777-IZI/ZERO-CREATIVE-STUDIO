export const FIRST_RUN_ACTIONS = Object.freeze([
  "Accept & continue",
  "Use without an account",
  "No thanks",
  "Continue",
  "Next",
  "Got it",
  "Not now",
  "Skip",
  "Set as default browser",
  "Set as default"
]);

function attribute(node, name) {
  const match = node.match(new RegExp("(?:^|\\s)" + name + "=\"([^\"]*)\""));
  return match?.[1] ?? "";
}

export function findFirstRunAction(hierarchy) {
  const nodes = String(hierarchy || "").match(/<node\b[^>]*>/g) || [];
  for (const label of FIRST_RUN_ACTIONS) {
    for (const node of nodes) {
      if (attribute(node, "text") !== label && attribute(node, "content-desc") !== label) continue;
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
