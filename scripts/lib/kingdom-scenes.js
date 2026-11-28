/** Is this one of the kingdom's settlement scenes (kingdom sheet flag `settlements[].sceneId`)? */
export function isSettlementScene(flag, sceneId) {
  if (!sceneId || !Array.isArray(flag?.settlements)) return false;
  return flag.settlements.some((s) => s?.sceneId === sceneId);
}
