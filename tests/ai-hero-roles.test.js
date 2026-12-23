import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_HERO_ROLES,
  createHeroRoleAssignments,
  hasHeroRole,
  setHeroRole
} from '../src/core/ai-hero-roles.js';

test('a sole living hero carries defense, attack and exploration responsibilities', () => {
  const roles = createHeroRoleAssignments([
    { id: 'solo', army: [{ creatureId: 'pikeman', count: 1 }] }
  ]);

  assert.equal(hasHeroRole(roles, 'solo', AI_HERO_ROLES.DEFENDER), true);
  assert.equal(hasHeroRole(roles, 'solo', AI_HERO_ROLES.MAIN_ATTACKER), true);
  assert.equal(hasHeroRole(roles, 'solo', AI_HERO_ROLES.EXPLORER), true);
});

test('dead heroes do not prevent the remaining living hero from being treated as solo', () => {
  const roles = createHeroRoleAssignments([
    { id: 'fallen', army: [{ creatureId: 'pikeman', count: 0 }] },
    { id: 'living', army: [{ creatureId: 'archer', count: 2 }] }
  ]);

  assert.equal(roles.has('fallen'), false);
  assert.equal(hasHeroRole(roles, 'living', AI_HERO_ROLES.DEFENDER), true);
  assert.equal(hasHeroRole(roles, 'living', AI_HERO_ROLES.MAIN_ATTACKER), true);
  assert.equal(hasHeroRole(roles, 'living', AI_HERO_ROLES.EXPLORER), true);
});

test('multiple heroes receive compatible roles from existing defense and force plans', () => {
  const heroes = [
    { id: 'explorer', army: [{ creatureId: 'pikeman', count: 1 }] },
    { id: 'attacker', army: [{ creatureId: 'archer', count: 1 }] },
    { id: 'defender', army: [{ creatureId: 'griffin', count: 1 }] }
  ];
  const roles = createHeroRoleAssignments(
    heroes,
    new Set(['defender']),
    new Map([['attacker', { targetType: 'town', targetId: 'enemy-town' }]])
  );

  assert.deepEqual([...roles.entries()].map(([id, set]) => [id, [...set]]), [
    ['attacker', [AI_HERO_ROLES.MAIN_ATTACKER]],
    ['defender', [AI_HERO_ROLES.DEFENDER]],
    ['explorer', [AI_HERO_ROLES.EXPLORER]]
  ]);
});

test('defensive responsibility is retained alongside an offensive plan for a sole hero', () => {
  const roles = createHeroRoleAssignments(
    [{ id: 'hero-1', army: [{ creatureId: 'pikeman', count: 1 }] }],
    new Set(),
    new Map()
  );

  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.DEFENDER), true);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.MAIN_ATTACKER), true);
});

test('adding an active assignment role preserves existing responsibilities', () => {
  const roles = createHeroRoleAssignments([
    { id: 'hero-1', army: [{ creatureId: 'pikeman', count: 1 }] }
  ]);

  assert.equal(setHeroRole(roles, 'hero-1', AI_HERO_ROLES.SUPPORT), true);
  assert.equal(setHeroRole(roles, 'hero-1', AI_HERO_ROLES.REINFORCEMENT), true);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.DEFENDER), true);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.MAIN_ATTACKER), true);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.EXPLORER), true);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.SUPPORT), true);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.REINFORCEMENT), true);
});

test('invalid role updates and unknown heroes are rejected without mutation', () => {
  const roles = createHeroRoleAssignments([
    { id: 'hero-1', army: [{ creatureId: 'pikeman', count: 1 }] }
  ]);
  assert.equal(setHeroRole(roles, 'hero-1', 'unknown'), false);
  assert.equal(setHeroRole(roles, 'missing', AI_HERO_ROLES.DEFENDER), false);
  assert.equal(hasHeroRole(roles, 'hero-1', 'unknown'), false);
  assert.equal(hasHeroRole(roles, 'hero-1', AI_HERO_ROLES.DEFENDER), true);
});
