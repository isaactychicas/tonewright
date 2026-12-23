// Writes the .hlx for a rig into build/patches and lists its footswitches.
// From the project folder: node dev/make-patch.mjs [rig id] [humbucker]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readCatalog } from './catalog.mjs';
import { Catalog } from '../app/js/catalog.js';
import { prepare, DEFAULT_SETUP } from '../app/js/engine.js';
import { buildHlx } from '../app/js/helix.js';
import { board } from '../app/js/switches.js';

const root = new URL('../', import.meta.url);
const id = process.argv[2] || 'lincoln-brewster';
const humbucker = process.argv[3] === 'humbucker';
const setup = humbucker ? { ...DEFAULT_SETUP, pickups: 'humbucker' } : DEFAULT_SETUP;
const catalog = new Catalog(readCatalog());
const { rig } = prepare(JSON.parse(readFileSync(new URL(`app/rigs/${id}.json`, root))), setup, catalog);
if (humbucker) rig.patchName = `${rig.patchName} HB`;
const hlx = buildHlx(rig, catalog);
mkdirSync(new URL('build/patches/', root), { recursive: true });
writeFileSync(new URL(`build/patches/${encodeURIComponent(hlx.data.meta.name)}.hlx`, root), JSON.stringify(hlx, null, 1));
console.log([...board(rig, catalog).switches.values()].sort((a, b) => a.n - b.n).map(s => `${s.n} ${s.label}`).join('\n'));
