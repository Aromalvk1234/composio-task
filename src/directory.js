import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

export const directory = JSON.parse(readFileSync(path.join(ROOT, 'data/composio-directory.json'), 'utf8'));
export const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const key = (s) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '');
// Names people use that differ from the directory's own.
const ALIASES = { x: 'twitter', xtwitter: 'twitter', googlemail: 'gmail', sheets: 'googlesheets', googledocs: 'googledocs' };

export function lookupToolkit(name) {
  const k = ALIASES[key(name)] || key(name);
  if (!k) return null;
  // "Notion MCP" is a different connection method, so only an exact name counts.
  return directory.toolkits.find((t) => key(t.name) === k) || null;
}
