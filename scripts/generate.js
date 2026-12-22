// Usage: npm run generate -- "Notion" "Slack"      Adds guides to the checked-in library.
import { mkdir, writeFile } from 'node:fs/promises';
import { generateGuide } from '../src/agent.js';
import { saveGuide } from '../src/store.js';

const apps = process.argv.slice(2);
if (!apps.length) { console.error('Name at least one app.'); process.exit(1); }
await mkdir('data/cache', { recursive: true });
for (const app of apps) {
  try {
    const log = [];
    const g = await generateGuide(app, { onEvent: (e) => { log.push(e); console.log(`[${app} ${(e.at / 1000).toFixed(0)}s] ${e.type}: ${e.text}`); } });
    await saveGuide(g, { library: true });
    await writeFile(`data/cache/${g.slug}.log.json`, JSON.stringify(log, null, 1));
    const u = g.generated.usage;
    console.log(`SAVED ${g.slug}: ${JSON.stringify(g.generated.checked)} ${g.generated.seconds}s, ${JSON.stringify(u)}, ${JSON.stringify(g.generated.models)}, $${u.usd.toFixed(3)} spent`);
  } catch (e) { console.error(`FAILED ${app}: ${e.message}`); process.exitCode = 1; }
}
