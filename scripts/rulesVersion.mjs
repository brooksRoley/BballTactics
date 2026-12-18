// Rules version: a content hash of everything that decides an Autochess
// fight — the engine build and the JS that turns two boards into engine input
// and calls the horn. The client bakes it in at build time (vite.config.js);
// the zero-next server computes it over its vendored copies of the same files
// and only re-runs a reported round when the two match.
//
// The server implements the same recipe (zero-next src/lib/bball/hardwood/
// rulesVersion.ts). Change both together: name, order and format matter.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** [name, path in this repo], in hashing order. */
export const RULE_FILES = [
  ['engine.wasm', 'public/engine.wasm'],
  ['fightSetup.js', 'client/game/fightSetup.js'],
  ['tactics.js', 'client/game/tactics.js'],
  ['schemes.json', 'client/game/schemes.json'],
  ['roundRef.js', 'client/game/roundRef.js'],
  ['roundClock.js', 'client/game/roundClock.js'],
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** @param {(name: string) => Buffer} read bytes of each named rule file */
export function rulesVersionOf(read) {
  const h = createHash('sha256');
  for (const [name] of RULE_FILES) h.update(`${name}\0${sha256(read(name))}\n`);
  return `hw1-${h.digest('hex').slice(0, 16)}`;
}

export function rulesVersion(root = process.cwd()) {
  const paths = Object.fromEntries(RULE_FILES);
  return rulesVersionOf((name) => readFileSync(join(root, paths[name])));
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(rulesVersion());
