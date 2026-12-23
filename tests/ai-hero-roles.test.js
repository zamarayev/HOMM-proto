import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_HERO_ROLES,
  createHeroRoleAssignments,
  setHeroRole
} from '../src/core/ai-hero-roles.js';

test('hero roles are assigned deterministically from existing turn plans', () => {
  const heroes = [
    { id: 'explorer' },
    { id: 'attacker' },
    { id: 'defender' }
  ];
  const roles = createHeroRoleAssignments(
    heroes,
    new Set(['defender']),
    new Map([['attacker', { targetType: 'town', targetId: 'enemy-town' }]])
  );

  assert.deepEqual([...roles.entries()], [
    ['attacker', AI_HERO_ROLES.MAIN_ATTACKER],
    ['defender', AI_HERO_ROLES.DEFENDER],
    ['explorer', AI_HERO_ROLES.EXPLORER]
  ]);
});

test('defensive eligibility takes precedence over a conflicting offensive plan', () => {
  const roles = createHeroRoleAssignments(
    [{ id: 'hero-1' }],
    new Set(['hero-1']),
    new Map([['hero-1', { targetType: 'hero', targetId: 'enemy-1' }]])
  );
  assert.equal(roles.get('hero-1'), AI_HERO_ROLES.DEFENDER);
});

test('roles can be updated as the selected assignment changes during the turn', () => {
  const roles = createHeroRoleAssignments([{ id: 'hero-1' }]);
  assert.equal(setHeroRole(roles, 'hero-1', AI_HERO_ROLES.SUPPORT), true);
  assert.equal(roles.get('hero-1'), AI_HERO_ROLES.SUPPORT);
  assert.equal(setHeroRole(roles, 'hero-1', AI_HERO_ROLES.REINFORCEMENT), true);
  assert.equal(roles.get('hero-1'), AI_HERO_ROLES.REINFORCEMENT);
});

test('invalid role updates and unknown heroes are rejected without mutation', () => {
  const roles = createHeroRoleAssignments([{ id: 'hero-1' }]);
  assert.equal(setHeroRole(roles, 'hero-1', 'unknown'), false);
  assert.equal(setHeroRole(roles, 'missing', AI_HERO_ROLES.DEFENDER), false);
  assert.equal(roles.get('hero-1'), AI_HERO_ROLES.EXPLORER);
});
