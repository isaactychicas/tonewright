import fs from 'node:fs';
import path from 'node:path';
export const HX = '/Applications/Line6/HX Edit.app/Contents/Resources';
export function readCatalog(dir = HX) {
  const files = {};
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.models')) files[f] = JSON.parse(fs.readFileSync(path.join(dir, f)));
  return { hxVersion: '', files, controls: JSON.parse(fs.readFileSync(path.join(dir, 'HelixControls.json'))) };
}
