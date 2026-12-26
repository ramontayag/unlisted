export const HANDLE_ADJECTIVES: readonly string[] = [
  'amber',
  'brisk',
  'calm',
  'candid',
  'clever',
  'cozy',
  'crisp',
  'curious',
  'daring',
  'eager',
  'gentle',
  'gilded',
  'golden',
  'happy',
  'hardy',
  'hasty',
  'humble',
  'jaunty',
  'jolly',
  'keen',
  'kind',
  'lively',
  'lucky',
  'mellow',
  'merry',
  'misty',
  'nimble',
  'noble',
  'plucky',
  'proud',
  'quiet',
  'quick',
  'quirky',
  'rapid',
  'risky',
  'rosy',
  'savvy',
  'sharp',
  'shiny',
  'silly',
  'sleek',
  'snappy',
  'steady',
  'sunny',
  'swift',
  'tidy',
  'warm',
  'witty',
];

export const HANDLE_ANIMALS: readonly string[] = [
  'badger',
  'beaver',
  'bison',
  'bobcat',
  'camel',
  'canary',
  'crane',
  'crow',
  'deer',
  'dolphin',
  'duck',
  'eagle',
  'falcon',
  'ferret',
  'finch',
  'fox',
  'gecko',
  'goose',
  'hare',
  'hawk',
  'heron',
  'koala',
  'lemur',
  'lion',
  'llama',
  'lynx',
  'magpie',
  'marten',
  'mink',
  'mole',
  'moose',
  'mouse',
  'newt',
  'otter',
  'owl',
  'panda',
  'parrot',
  'pigeon',
  'puffin',
  'rabbit',
  'raven',
  'robin',
  'seal',
  'sloth',
  'sparrow',
  'stork',
  'tiger',
  'wren',
];

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function deriveHandleFromId(seed: string): string {
  const adj = HANDLE_ADJECTIVES[fnv1a(seed) % HANDLE_ADJECTIVES.length];
  const animal = HANDLE_ANIMALS[fnv1a(`animal:${seed}`) % HANDLE_ANIMALS.length];
  return `${adj}-${animal}`;
}

export function generateRandomHandle(exclude?: string): string {
  const values = new Uint32Array(2);
  let handle = '';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    crypto.getRandomValues(values);
    const adj = HANDLE_ADJECTIVES[values[0] % HANDLE_ADJECTIVES.length];
    const animal = HANDLE_ANIMALS[values[1] % HANDLE_ANIMALS.length];
    handle = `${adj}-${animal}`;
    if (!exclude || handle !== exclude) {
      return handle;
    }
  }
  return handle;
}
