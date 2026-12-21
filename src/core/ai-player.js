// @ts-check
// Deterministic, bounded first-pass AI turn. No DOM or rendering dependencies.
import { findPath } from './pathfinding.js';
import { applyBattleResult, applyHeroBattleResult, applyTownBattleResult, getAdventureBlockers, stepHero, visitTile } from './adventure.js';
import { createBattle, createSeededRng, getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from './combat.js';
import { CREATURES } from '../data/creatures.js';
import { BUILDINGS } from '../data/buildings.js';
import { buildStructure, maxRecruitCount, recruitCreature, transferArmyStack } from './town.js';

/**
 * Runs one bounded AI player turn.
 * Priorities: town economy, recruit at a town containing an owned hero, then
 * move the strongest available owned hero toward the nearest unclaimed map
 * objective (resource, mine, or enemy town). Neutral encounters are auto-resolved.
 *
 * @param {any} state
 * @param {number} playerId
 * @returns {{playerId:number, built:string[], recruited:string[], moved:number, captured:number, battles:number, losses:number}}
 */
function* runAiTurnSteps(state, playerId, tacticalBattles = false) {
  const player = state?.players?.find((p, i) => (p.id ?? i) === playerId);
  const summary = { playerId, built: [], recruited: [], moved: 0, captured: 0, battles: 0, losses: 0 };
  if (!player?.isAI || !state?.map || !Array.isArray(state.heroes) || !Array.isArray(state.towns)) return summary;

  const ownTowns = state.towns.filter(t => t.owner === playerId);
  const ownHeroes = state.heroes
    .filter(h => h.owner === playerId)
    .sort((a, b) => armyStrength(b) - armyStrength(a) || String(a.id).localeCompare(String(b.id)));

  // Economic growth is deliberately conservative: one affordable hall upgrade per town/turn.
  for (const town of ownTowns) {
    const buildPlan = town.faction === 'duskhold'
      ? ['town_hall', 'city_hall', 'capitol', 'fort', 'citadel', 'dwelling_duskguard', 'dwelling_shadebow', 'dwelling_wraith', 'dwelling_nightstalker']
      : ['town_hall', 'city_hall', 'capitol'];
    for (const id of buildPlan) {
      if (!BUILDINGS[id] || town.buildings?.[id]) continue;
      const result = buildStructure(town, player, id);
      if (result.ok) {
        summary.built.push(town.id + ':' + id);
        break;
      }
    }
  }

  for (const h of ownHeroes) {
    const town = ownTowns.find(t => t.x === h.x && t.y === h.y);
    if (town) recruitAtTown(town, h, player, summary);
  }

  for (const h of ownHeroes) {
    if (h.movementPoints <= 0 || !armyAlive(h)) continue;
    const target = chooseObjective(state, h, playerId);
    if (!target) continue;
    const path = findPath(state.map, { x: h.x, y: h.y }, target, getAdventureBlockers(state, h));
    if (!path?.tiles?.length) continue;

    for (let i = 0; i < path.tiles.length; i++) {
      const tile = path.tiles[i];
      if (tile.cost > h.movementPoints) break;
      const prev = { x: h.x, y: h.y };
      const monster = (state.map.objects ?? []).find(o => o.type === 'monster' && o.x === tile.x && o.y === tile.y);
      if (monster) {
        const def = CREATURES[monster.creatureId];
        if (!def || !Number.isInteger(monster.count) || monster.count <= 0) break;
        summary.battles++;
        const enemyArmy = Array(7).fill(null);
        enemyArmy[0] = { creatureId: monster.creatureId, count: monster.count, topHp: def.hp };
        const seed = ((state.day ?? 1) * 100003 + playerId * 1009 + h.x * 97 + h.y * 31 + i) | 0;
        const battle = createBattle(h.army, enemyArmy, createSeededRng(seed), {
          attackerAttack: h.attack ?? 0,
          attackerDefense: h.defense ?? 0,
          defenderAttack: def.attack,
          defenderDefense: def.defense
        });
        const animatedOutcome = yield { type: 'ai_battle', heroId: h.id, name: h.name, monster, battle, prevPos: prev };
        const result = animatedOutcome?.winner ? animatedOutcome : runToEnd(battle);
        const survivors = animatedOutcome?.survivors ?? getSurvivingAttackerStacks(battle);
        summary.losses += countLosses(h.army, survivors);
        applyBattleResult(state, h, monster, result, survivors, prev);
        yield { type: 'ai_battle_result', battleKind: 'neutral', heroId: h.id, name: h.name, opponentName: monster.creatureId, outcome: result, survivors };
        if (result.winner !== 'attacker') break;
      }
      if (!stepHero(h, tile)) break;
      summary.moved++;
      const events = visitTile(state, h);
      yield { type: 'hero_step', heroId: h.id, name: h.name, x: h.x, y: h.y, events };
      for (const event of events) {
        if (event.type === 'capture_mine' || event.type === 'capture_town') summary.captured++;
      }
      const heroEncounter = events.find(event => event.type === 'hero_encounter');
      if (heroEncounter) {
        const enemyHero = state.heroes.find(candidate => candidate.id === heroEncounter.enemyHeroId);
        if (enemyHero) {
          summary.battles++;
          const seed = ((state.day ?? 1) * 130363 + playerId * 2017 + h.x * 131 + h.y * 47 + i) | 0;
          const battle = createBattle(h.army, enemyHero.army, createSeededRng(seed), {
            attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0,
            defenderAttack: enemyHero.attack ?? 0, defenderDefense: enemyHero.defense ?? 0
          });
          let outcome;
          if (tacticalBattles) {
            outcome = yield { type: 'ai_battle', battleKind: 'hero', heroId: h.id, name: h.name, opponentName: enemyHero.name, battle, prevPos: prev };
            if (!outcome?.winner) throw new Error('AI hero battle requires a tactical result.');
          } else {
            outcome = runToEnd(battle);
          }
          const attackers = outcome.survivors ?? getSurvivingAttackerStacks(battle);
          const defenders = outcome.defenderSurvivors ?? getSurvivingDefenderStacks(battle);
          summary.losses += countLosses(h.army, attackers);
          applyHeroBattleResult(state, h, enemyHero, outcome, attackers, defenders, prev);
          yield { type: 'ai_battle_result', battleKind: 'hero', heroId: h.id, name: h.name, opponentName: enemyHero.name, outcome, survivors: attackers };
          if (outcome.winner !== 'attacker') break;
          const townAfterHeroBattle = state.towns.find(candidate => candidate.x === h.x && candidate.y === h.y);
          yield {
            type: 'ai_diagnostic',
            phase: 'after_hero_battle_before_town_check',
            heroId: h.id,
            townId: townAfterHeroBattle?.id ?? null,
            townOwner: townAfterHeroBattle?.owner ?? null,
            heroOwner: h.owner,
            garrison: (townAfterHeroBattle?.garrison ?? []).map((stack, slot) => ({
              slot, creatureId: stack?.creatureId ?? null, count: stack?.count ?? 0
            })).filter(stack => stack.count > 0)
          };
          // A town tile can contain more than one hostile hero. Defeat every
          // hero on the tile before checking the town garrison; visitTile()
          // intentionally reports hero encounters before town encounters.
          let followUp = visitTile(state, h);
          const townAfterVisitCheck = state.towns.find(candidate => candidate.x === h.x && candidate.y === h.y);
          yield {
            type: 'ai_diagnostic',
            phase: 'after_town_visit_check',
            heroId: h.id,
            townId: townAfterVisitCheck?.id ?? null,
            townOwner: townAfterVisitCheck?.owner ?? null,
            heroOwner: h.owner,
            events: followUp.map(event => event.type),
            garrison: (townAfterVisitCheck?.garrison ?? []).map((stack, slot) => ({
              slot, creatureId: stack?.creatureId ?? null, count: stack?.count ?? 0
            })).filter(stack => stack.count > 0)
          };
          let followUpHeroEncounter = followUp.find(event => event.type === 'hero_encounter');
          let lostHeroFollowUp = false;
          while (followUpHeroEncounter) {
            const nextEnemyHero = state.heroes.find(candidate => candidate.id === followUpHeroEncounter.enemyHeroId);
            if (!nextEnemyHero) break;
            summary.battles++;
            const followUpSeed = ((state.day ?? 1) * 130363 + playerId * 2017 + h.x * 131 + h.y * 47 + i + summary.battles) | 0;
            const followUpBattle = createBattle(h.army, nextEnemyHero.army, createSeededRng(followUpSeed), {
              attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0,
              defenderAttack: nextEnemyHero.attack ?? 0, defenderDefense: nextEnemyHero.defense ?? 0
            });
            let followUpOutcome;
            if (tacticalBattles) {
              followUpOutcome = yield {
                type: 'ai_battle', battleKind: 'hero', heroId: h.id, name: h.name,
                opponentName: nextEnemyHero.name, battle: followUpBattle, prevPos: prev
              };
              if (!followUpOutcome?.winner) throw new Error('AI follow-up hero battle requires a tactical result.');
            } else {
              followUpOutcome = runToEnd(followUpBattle);
            }
            const followUpAttackers = followUpOutcome.survivors ?? getSurvivingAttackerStacks(followUpBattle);
            const followUpDefenders = followUpOutcome.defenderSurvivors ?? getSurvivingDefenderStacks(followUpBattle);
            summary.losses += countLosses(h.army, followUpAttackers);
            applyHeroBattleResult(state, h, nextEnemyHero, followUpOutcome, followUpAttackers, followUpDefenders, prev);
            yield {
              type: 'ai_battle_result', battleKind: 'hero', heroId: h.id, name: h.name,
              opponentName: nextEnemyHero.name, outcome: followUpOutcome, survivors: followUpAttackers
            };
            if (followUpOutcome.winner !== 'attacker') {
              lostHeroFollowUp = true;
              break;
            }
            followUp = visitTile(state, h);
            followUpHeroEncounter = followUp.find(event => event.type === 'hero_encounter');
          }
          if (lostHeroFollowUp) break;
          const guardedTown = followUp.find(event => event.type === 'town_encounter');
          if (guardedTown) {
            const town = state.towns.find(candidate => candidate.id === guardedTown.townId);
            if (town) {
              summary.battles++;
              const townSeed = ((state.day ?? 1) * 170141 + playerId * 3001 + h.x * 89 + h.y * 53 + i) | 0;
              const playerOwnedTown = town.owner === 0;
              const townBattle = playerOwnedTown
                ? createBattle(town.garrison ?? [], h.army, createSeededRng(townSeed), {
                  defenderAttack: h.attack ?? 0, defenderDefense: h.defense ?? 0
                })
                : createBattle(h.army, town.garrison ?? [], createSeededRng(townSeed), {
                  attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0
                });
              let townOutcome;
              let townAttackers;
              let townDefenders;
              if (playerOwnedTown) {
                const tacticalOutcome = yield {
                  type: 'ai_town_battle', heroId: h.id, townId: town.id,
                  name: h.name, opponentName: town.name, battle: townBattle, prevPos: prev
                };
                if (!tacticalOutcome?.winner) {
                  throw new Error('Player-owned town "' + town.name + '" requires a tactical garrison battle result; refusing automatic resolution.');
                }
                const raw = tacticalOutcome;
                townAttackers = raw.defenderSurvivors ?? getSurvivingDefenderStacks(townBattle);
                townDefenders = raw.survivors ?? getSurvivingAttackerStacks(townBattle);
                townOutcome = {
                  ...raw,
                  winner: raw.winner === 'attacker' ? 'defender' : 'attacker',
                  survivors: townAttackers,
                  defenderSurvivors: townDefenders
                };
              } else if (tacticalBattles) {
                townOutcome = yield {
                  type: 'ai_battle', battleKind: 'town', heroId: h.id, townId: town.id,
                  name: h.name, opponentName: town.name, battle: townBattle, prevPos: prev
                };
                if (!townOutcome?.winner) throw new Error('AI town battle requires a tactical result.');
                townAttackers = townOutcome.survivors ?? getSurvivingAttackerStacks(townBattle);
                townDefenders = townOutcome.defenderSurvivors ?? getSurvivingDefenderStacks(townBattle);
              } else {
                townOutcome = runToEnd(townBattle);
                townAttackers = getSurvivingAttackerStacks(townBattle);
                townDefenders = getSurvivingDefenderStacks(townBattle);
              }
              summary.losses += countLosses(h.army, townAttackers);
              const townResult = applyTownBattleResult(state, h, town, townOutcome, townAttackers, townDefenders, prev);
              yield {
                type: 'ai_diagnostic',
                phase: 'after_town_battle_result',
                townId: town.id,
                townOwner: town.owner,
                heroOwner: h.owner,
                battleWinner: townResult.captured ? 'ai' : 'garrison',
                captured: townResult.captured,
                heroArmy: (h.army ?? []).map((stack, slot) => ({
                  slot, creatureId: stack?.creatureId ?? null, count: stack?.count ?? 0
                })).filter(stack => stack.count > 0),
                garrison: (town.garrison ?? []).map((stack, slot) => ({
                  slot, creatureId: stack?.creatureId ?? null, count: stack?.count ?? 0
                })).filter(stack => stack.count > 0)
              };
              if (townOutcome.winner === 'attacker') summary.captured++;
              yield { type: 'ai_battle_result', battleKind: 'town', heroId: h.id, name: h.name, opponentName: town.name, outcome: townOutcome, survivors: townAttackers };
              if (townOutcome.winner !== 'attacker') break;
            }
          }
        }
      }
      const townEncounter = events.find(event => event.type === 'town_encounter');
      if (townEncounter) {
        const town = state.towns.find(candidate => candidate.id === townEncounter.townId);
        if (town) {
          summary.battles++;
          const seed = ((state.day ?? 1) * 170141 + playerId * 3001 + h.x * 89 + h.y * 53 + i) | 0;
          const playerOwnedTown = town.owner === 0;
          const battle = playerOwnedTown
            // The town garrison is the player-controlled side (attacker in the
            // tactical UI); the AI hero is the automatically controlled defender.
            ? createBattle(town.garrison ?? [], h.army, createSeededRng(seed), {
              defenderAttack: h.attack ?? 0, defenderDefense: h.defense ?? 0
            })
            : createBattle(h.army, town.garrison ?? [], createSeededRng(seed), {
              attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0
            });
          let outcome;
          let attackers;
          let defenders;
          if (playerOwnedTown) {
            const tacticalOutcome = yield {
              type: 'ai_town_battle', heroId: h.id, townId: town.id,
              name: h.name, opponentName: town.name, battle, prevPos: prev
            };
            if (!tacticalOutcome?.winner) {
              throw new Error('Player-owned town "' + town.name + '" requires a tactical garrison battle result; refusing automatic resolution.');
            }
            const raw = tacticalOutcome;
            // Convert the inverted tactical sides back to game semantics:
            // attacker = AI hero, defender = town garrison.
            attackers = raw.defenderSurvivors ?? getSurvivingDefenderStacks(battle);
            defenders = raw.survivors ?? getSurvivingAttackerStacks(battle);
            outcome = {
              ...raw,
              winner: raw.winner === 'attacker' ? 'defender' : 'attacker',
              survivors: attackers,
              defenderSurvivors: defenders
            };
          } else if (tacticalBattles) {
            outcome = yield {
              type: 'ai_battle', battleKind: 'town', heroId: h.id, townId: town.id,
              name: h.name, opponentName: town.name, battle, prevPos: prev
            };
            if (!outcome?.winner) throw new Error('AI town battle requires a tactical result.');
            attackers = outcome.survivors ?? getSurvivingAttackerStacks(battle);
            defenders = outcome.defenderSurvivors ?? getSurvivingDefenderStacks(battle);
          } else {
            outcome = runToEnd(battle);
            attackers = getSurvivingAttackerStacks(battle);
            defenders = getSurvivingDefenderStacks(battle);
          }
          summary.losses += countLosses(h.army, attackers);
          const townResult = applyTownBattleResult(state, h, town, outcome, townAttackers, townDefenders, prev);
          yield {
            type: 'ai_diagnostic',
            phase: 'after_town_battle_result',
            townId: town.id,
            townOwner: town.owner,
            heroOwner: h.owner,
            battleWinner: townResult.captured ? 'ai' : 'garrison',
            captured: townResult.captured,
            heroArmy: (h.army ?? []).map((stack, slot) => ({
              slot, creatureId: stack?.creatureId ?? null, count: stack?.count ?? 0
            })).filter(stack => stack.count > 0),
            garrison: (town.garrison ?? []).map((stack, slot) => ({
              slot, creatureId: stack?.creatureId ?? null, count: stack?.count ?? 0
            })).filter(stack => stack.count > 0)
          };
          if (outcome.winner === 'attacker') summary.captured++;
          yield { type: 'ai_battle_result', battleKind: 'town', heroId: h.id, name: h.name, opponentName: town.name, outcome, survivors: attackers };
          if (outcome.winner !== 'attacker') break;
        }
      }
      const capturedTown = state.towns.find(t => t.x === h.x && t.y === h.y && t.owner === playerId);
      if (capturedTown) recruitAtTown(capturedTown, h, player, summary);
      if (h.movementPoints <= 0) break;
    }
  }

  return summary;
}


/** Synchronous compatibility wrapper used by deterministic unit tests. */
export function runAiTurn(state, playerId) {
  const iterator = runAiTurnSteps(state, playerId);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

/**
 * Runs the same deterministic AI logic while yielding after each visible hero step.
 * The caller controls pacing and rendering; game rules remain in the shared generator.
 * @param {any} state
 * @param {number} playerId
 * @param {(step:any)=>Promise<any>|any} onStep
 * @returns {Promise<any>}
 */
export async function runAiTurnAnimated(state, playerId, onStep, delayMs = 220) {
  const iterator = runAiTurnSteps(state, playerId, true);
  let step = iterator.next();
  while (!step.done) {
    const callbackResult = await onStep?.(step.value);
    if (delayMs > 0 && step.value?.type !== 'ai_battle' && step.value?.type !== 'ai_town_battle') {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
    step = iterator.next(callbackResult);
  }
  return step.value;
}

function armyAlive(hero) {
  return Array.isArray(hero.army) && hero.army.some(s => s && s.count > 0);
}

function armyStrength(hero) {
  return (hero.army ?? []).reduce((sum, s) => {
    const def = s && CREATURES[s.creatureId];
    return sum + (def ? s.count * (def.attack + def.defense + def.minDmg + def.maxDmg) : 0);
  }, 0);
}

function countLosses(before, after) {
  let losses = 0;
  for (let i = 0; i < 7; i++) {
    const oldCount = before?.[i]?.count ?? 0;
    const newCount = after?.[i]?.count ?? 0;
    losses += Math.max(0, oldCount - newCount);
  }
  return losses;
}

function recruitAtTown(town, hero, player, summary) {
  const available = Object.keys(town.dwellings ?? {})
    .filter(id => (town.dwellings[id] ?? 0) > 0 && CREATURES[id]
      && (town.faction !== 'duskhold' || CREATURES[id].faction === 'duskhold'))
    .sort((a, b) => creatureStrength(b) - creatureStrength(a) || a.localeCompare(b));
  for (const creatureId of available) {
    const count = maxRecruitCount(town, player.resources, creatureId);
    if (count <= 0) continue;
    const result = recruitCreature(town, hero, player, creatureId, count);
    if (result.ok) {
      // AI recruits into the town garrison like a human player, then transfers the stack to its stationed hero.
      if (hero && hero.x === town.x && hero.y === town.y && result.slot !== undefined) {
        transferArmyStack(town.garrison, hero.army, result.slot, town.garrison[result.slot]?.count ?? 0);
      }
      summary.recruited.push(town.id + ':' + creatureId + 'x' + count);
      break;
    }
  }
}

function creatureStrength(id) {
  const c = CREATURES[id];
  return c ? c.attack + c.defense + c.minDmg + c.maxDmg + c.speed : 0;
}

function chooseObjective(state, hero, playerId) {
  const candidates = [];
  for (const o of state.map.objects ?? []) {
    if (o.type === 'resource' || o.type === 'monster' || (o.type === 'mine' && o.owner !== playerId)) {
      candidates.push({ id: o.id, x: o.x, y: o.y });
    }
  }
  for (const town of state.towns ?? []) {
    if (town.owner !== playerId) candidates.push({ id: town.id, x: town.x, y: town.y });
  }
  for (const enemy of state.heroes ?? []) {
    if (enemy.owner !== playerId) candidates.push({ id: enemy.id, x: enemy.x, y: enemy.y, objectiveType: 'hero' });
  }
  let best = null;
  for (const candidate of candidates) {
    if (candidate.x === hero.x && candidate.y === hero.y) continue;
    const path = findPath(state.map, { x: hero.x, y: hero.y }, candidate);
    if (!path || !path.tiles.length) continue;
    // Hero targets are deliberate but lower priority than economy, mines and neutral guards.
    const distance = path.total + (candidate.objectiveType === 'hero' ? 1000 : 0);
    if (!best || distance < best.distance
      || (distance === best.distance && String(candidate.id).localeCompare(String(best.id)) < 0)) {
      best = { ...candidate, distance };
    }
  }
  return best;
}
