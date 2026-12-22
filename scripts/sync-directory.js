// Copies Composio's public list of OAuth toolkits, so guides can say whether a ready-made app exists.
import { writeFile } from 'node:fs/promises';
const url = 'https://docs.composio.dev/toolkits/managed-auth.md';
const md = await (await fetch(url)).text();
let managed = null;
const toolkits = [];
for (const line of md.split('\n')) {
  if (line.startsWith('## ')) managed = /managed OAuth available/i.test(line) ? true : /Bring your own/i.test(line) ? false : null;
  const m = managed !== null && line.match(/^\| \[(.+?)\]\((\/toolkits\/[^)]+?)(?:\.md)?\) \| `([^`]+)` \|/);
  if (m) toolkits.push({ name: m[1], slug: m[3].toLowerCase(), managed, url: `https://docs.composio.dev${m[2]}` });
}
if (toolkits.length < 200) throw new Error(`Only found ${toolkits.length} toolkits; the page format may have changed`);
await writeFile(new URL('../data/composio-directory.json', import.meta.url), JSON.stringify({ source: url.replace('.md', ''), checked: new Date().toISOString().slice(0, 10), toolkits }));
console.log(`${toolkits.length} toolkits, ${toolkits.filter((t) => t.managed).length} managed`);
