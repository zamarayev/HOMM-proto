// @ts-check
// Чистые операции с армейскими стеками. topHp — HP последнего существа в стеке.

/** @param {{count:number, topHp?:number|null}} stack @param {number} creatureHp @returns {number|null} */
export function getCreatureStackTotalHp(stack, creatureHp) {
  if (!stack || !Number.isSafeInteger(creatureHp) || creatureHp <= 0) return null;
  if (!Number.isSafeInteger(stack.count) || stack.count <= 0) return null;
  const topHp = stack.topHp ?? creatureHp;
  if (!Number.isSafeInteger(topHp) || topHp <= 0 || topHp > creatureHp) return null;
  const totalHp = (stack.count - 1) * creatureHp + topHp;
  return Number.isSafeInteger(totalHp) && totalHp > 0 ? totalHp : null;
}

/** @param {{creatureId:string, count:number, topHp?:number|null}} target @param {{creatureId:string, count:number, topHp?:number|null}} source @param {number} creatureHp @returns {{creatureId:string, count:number, topHp:number}|null} */
export function mergeCreatureStacks(target, source, creatureHp) {
  if (!target || !source || typeof target.creatureId !== 'string' || !target.creatureId || target.creatureId !== source.creatureId) return null;
  const targetHp = getCreatureStackTotalHp(target, creatureHp);
  const sourceHp = getCreatureStackTotalHp(source, creatureHp);
  if (targetHp === null || sourceHp === null) return null;
  const totalHp = targetHp + sourceHp;
  if (!Number.isSafeInteger(totalHp) || totalHp <= 0) return null;
  const count = Math.ceil(totalHp / creatureHp);
  const topHp = totalHp - (count - 1) * creatureHp;
  if (!Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(topHp) || topHp <= 0 || topHp > creatureHp) return null;
  return { creatureId: target.creatureId, count, topHp };
}

/** @param {{creatureId:string, count:number, topHp?:number|null}} stack @param {number} creatureHp @param {number} splitCount @returns {{remaining:{creatureId:string,count:number,topHp:number}, split:{creatureId:string,count:number,topHp:number}}|null} */
export function splitCreatureStack(stack, creatureHp, splitCount) {
  const totalHp = getCreatureStackTotalHp(stack, creatureHp);
  if (totalHp === null || typeof stack.creatureId !== 'string' || !stack.creatureId || stack.count < 2) return null;
  if (!Number.isSafeInteger(splitCount) || splitCount <= 0 || splitCount >= stack.count) return null;
  const topHp = stack.topHp ?? creatureHp;
  return {
    remaining: { creatureId: stack.creatureId, count: stack.count - splitCount, topHp },
    split: { creatureId: stack.creatureId, count: splitCount, topHp: creatureHp }
  };
}
