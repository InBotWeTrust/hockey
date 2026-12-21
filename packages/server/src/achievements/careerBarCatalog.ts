import { BAR_DEFINITIONS, BAR_GAME_CHAINS } from './barCatalog.js';

// Preview only until there is an explicit policy for earned but unclaimed stages.
export function careerBarCatalog() {
  const rewards: Record<number, number[]> = {
    44: [1, 1, 2, 5, 10, 20, 35, 50],
    3: [4, 10],
    4: [50],
    10: [6],
    55: [25],
    56: [1, 2, 3, 5, 10],
    57: [1],
    58: [10],
    15: [1, 3, 6],
    17: [2, 5],
    18: [2],
    28: [3],
    33: [1, 2, 5],
    39: [10],
    40: [1, 2, 4],
    41: [4],
    42: [5],
  };
  for (const [wins, streak, revenge] of Object.values(BAR_GAME_CHAINS)) {
    rewards[wins] = [1, 2, 4, 10, 20, 50, 100, 200];
    rewards[streak] = [1, 3, 7, 20];
    rewards[revenge] = [2];
  }
  return BAR_DEFINITIONS.flatMap((d) => {
    const stars = rewards[d.number];
    if (!stars || d.mode !== (d.number === 44 ? 'social' : 'online')) return [];
    if (stars.length !== d.levels.length) throw Error('Bar level mismatch: ' + d.id);
    return [{ ...d, levels: d.levels.map((l, i) => ({ ...l, stars: stars[i]! })) }];
  });
}
