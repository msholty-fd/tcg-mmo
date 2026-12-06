// Unit tests for shared/quests.js gating logic (canAccept/canTurnin/
// collectHave/objNeed/progressVisit/progressDuelWin). Run with:
//   node --test shared/quests.test.mjs
// This module had no automated coverage; only scripts/test-*.mjs exist, and
// none of them touch quests.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccept, canTurnin, collectHave, objNeed,
  progressVisit, progressDuelWin, questById,
} from './quests.js';

// Sanity: fixtures below assume these quest ids/shapes still exist.
test('fixture quests exist with the expected objective shapes', () => {
  assert.equal(questById('ropes').duels.need, 1);
  assert.equal(questById('practice').prereq, 'ropes');
  assert.ok(questById('sash_spoils').collect);
  assert.ok(questById('honey_run').visit);
});

test('canAccept requires level, hidden state, and a completed prereq', () => {
  const profile = { lvl: 1, quests: {} };
  assert.equal(canAccept(profile, 'ropes'), true, 'no prereq, level met, hidden');

  // level too low
  assert.equal(canAccept({ lvl: 1, quests: {} }, 'practice'), false);

  // level met but prereq not completed
  assert.equal(canAccept({ lvl: 2, quests: {} }, 'practice'), false);

  // prereq completed -> accept opens
  assert.equal(
    canAccept({ lvl: 2, quests: { ropes: { state: 'completed' } } }, 'practice'),
    true,
  );

  // already active/completed is no longer "hidden" -> can't re-accept
  assert.equal(
    canAccept({ lvl: 1, quests: { ropes: { state: 'active', have: 0 } } }, 'ropes'),
    false,
  );

  // unknown quest id
  assert.equal(canAccept({ lvl: 99, quests: {} }, 'does_not_exist'), false);
});

test('objNeed reads duels/collect need, and is 1 for visit quests', () => {
  assert.equal(objNeed(questById('practice')), 3); // duels.need
  assert.equal(objNeed(questById('sash_spoils')), 2); // collect.need
  assert.equal(objNeed(questById('honey_run')), 1); // visit -> always 1
});

test('canTurnin: duel quest turns in once have reaches need', () => {
  const id = 'practice'; // duels: { target: 'any', need: 3 }
  assert.equal(canTurnin({ quests: { [id]: { state: 'active', have: 2 } } }, id), false);
  assert.equal(canTurnin({ quests: { [id]: { state: 'active', have: 3 } } }, id), true);
  // not active (hidden) -> never turns in even with enough progress
  assert.equal(canTurnin({ quests: { [id]: { state: 'hidden', have: 3 } } }, id), false);
});

test('canTurnin: collect quest checks live card ownership, not a stored counter', () => {
  const id = 'sash_spoils'; // collect: { cardId: 'red_sash_cutpurse', need: 2 }
  const short = {
    quests: { [id]: { state: 'active' } },
    cards: [{ cardId: 'red_sash_cutpurse' }],
  };
  assert.equal(collectHave(short, questById(id)), 1);
  assert.equal(canTurnin(short, id), false);

  const enough = {
    quests: { [id]: { state: 'active' } },
    cards: [{ cardId: 'red_sash_cutpurse' }, { cardId: 'red_sash_cutpurse' }, { cardId: 'other' }],
  };
  assert.equal(collectHave(enough, questById(id)), 2);
  assert.equal(canTurnin(enough, id), true);
});

test('progressVisit marks a visit quest complete only inside its radius, once', () => {
  const id = 'honey_run'; // visit: { x: -147, z: -93, r: 12 }
  const profile = { quests: { [id]: { state: 'active', have: 0 } } };

  // well outside the radius -> no progress
  assert.deepEqual(progressVisit(profile, 0, 0), []);
  assert.equal(profile.quests[id].have, 0);

  // inside the radius -> progresses exactly this quest
  const events = progressVisit(profile, -147, -93);
  assert.deepEqual(events, [{ id, have: 1 }]);
  assert.equal(profile.quests[id].have, 1);

  // already satisfied -> no duplicate event even when standing on the spot again
  assert.deepEqual(progressVisit(profile, -147, -93), []);
});

test('progressDuelWin increments only matching active duel quests, and respects "any"', () => {
  const profile = {
    quests: {
      ropes: { state: 'active', have: 0 },     // target: 'rowan', need: 1
      practice: { state: 'active', have: 0 },  // target: 'any', need: 3
    },
  };

  // win against an unrelated npc: only the 'any' quest progresses
  let events = progressDuelWin(profile, 'someone_else');
  assert.deepEqual(events, [{ id: 'practice', have: 1 }]);

  // win against the exact target: both progress
  events = progressDuelWin(profile, 'rowan');
  assert.deepEqual(
    events.sort((a, b) => a.id.localeCompare(b.id)),
    [{ id: 'practice', have: 2 }, { id: 'ropes', have: 1 }],
  );

  // ropes is done (need: 1) -> no further increments even on another rowan win
  events = progressDuelWin(profile, 'rowan');
  assert.deepEqual(events, [{ id: 'practice', have: 3 }]);

  // practice capped at need (3) -> stops incrementing past it
  events = progressDuelWin(profile, 'anyone');
  assert.deepEqual(events, []);
});
