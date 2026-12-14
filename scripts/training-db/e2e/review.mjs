// Clicks the answers for a review step, from the ideal answers in tests/training-server.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
const src = fs.readFileSync(path.resolve(import.meta.dirname, '../../../tests/training-server.test.mjs'), 'utf8');
const body = src.slice(src.indexOf('const DEMO_HSP'), src.indexOf('async function scenarioIdOf'));
const tmp = path.join(import.meta.dirname, '.ideal.generated.mjs');
fs.writeFileSync(tmp, `const contact = () => ({});\n${body}\nexport { ideal };\n`);
const { ideal } = await import(tmp);
fs.rmSync(tmp);
export function flatten(o, pre = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    const key = pre ? `${pre}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out); else out[key] = v;
  }
  return out;
}
export async function answerReview(p, module, step, scenarioId, override = {}) {
  const want = { ...flatten(ideal(module, step, scenarioId, { member: scenarioId })), ...override };
  const missing = [];
  for (const [key, v] of Object.entries(want)) {
    const fs = p.locator(`fieldset[data-path="${key}"]`);
    if (!(await fs.count())) { missing.push(key); continue; }
    for (const id of Array.isArray(v) ? v : [v]) await fs.locator(`button[data-option="${id}"]`).click();
  }
  return missing;
}
