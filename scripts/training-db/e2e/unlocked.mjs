import { open } from './lib.mjs';
const post = (u, body) => fetch('http://localhost:5198' + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
console.log('SERVER cleared =', (await post('/__training/rpc', { user: 'u-staff', fn: 'training_cleared', args: {} })).data,
  '| clients rows =', (await post('/__training/table', { user: 'u-staff', table: 'clients' })).data.length);
const { b, p } = await open('http://localhost:5198/billing?as=staff&reminders=0');
console.log('/billing ->', new URL(p.url()).pathname);
await p.goto('http://localhost:5198/?as=staff&reminders=0'); await p.waitForTimeout(2500);
console.log('/ ->', new URL(p.url()).pathname);
await b.close();
