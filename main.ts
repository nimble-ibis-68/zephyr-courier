// Entrypoint for the Zephyr Courier make.fun entry.
//
// The scorer runs this file with Node and expects two things to land in
// the output directory: a copy of game/ and screenshots/ exactly as
// they sit beside this file, plus a dossier.json describing them,
// produced by the vendored buildDossier helper under the bounty's caps.
// MAKEFUN_OUTPUT_DIR overrides the destination for local dry runs;
// production writes to /output.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');

function stageTree(name: string): void {
  const source = join(here, name);
  if (!existsSync(source)) {
    throw new Error(`missing ${name}/ beside main.ts — nothing to stage`);
  }
  cpSync(source, join(outputDir, name), { recursive: true, force: true });
  console.log(`staged ${name}/ -> ${join(outputDir, name)}`);
}

function main(): void {
  mkdirSync(outputDir, { recursive: true });
  stageTree('game');
  stageTree('screenshots');

  const dossier = buildDossier(outputDir, CAPS);
  const dossierPath = join(outputDir, 'dossier.json');
  writeFileSync(dossierPath, dossier);
  const bytes = typeof dossier === 'string'
    ? Buffer.byteLength(dossier)
    : (dossier as Uint8Array).byteLength;
  console.log(`wrote ${dossierPath} (${bytes} bytes)`);
  console.log('Zephyr Courier entry is ready for scoring.');
}

try {
  main();
} catch (error) {
  if (error instanceof DossierError) {
    console.error('The entry was refused by the dossier checks.');
    console.error(`Reason: ${error.message}`);
    const limit = (error as { limit?: string }).limit;
    if (limit) console.error(`Cap exceeded: ${limit}`);
    console.error('Fix the game/ or screenshots/ tree so it fits the caps, then re-run.');
  } else {
    console.error('Failed to stage the Zephyr Courier entry.');
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exitCode = 1;
}
