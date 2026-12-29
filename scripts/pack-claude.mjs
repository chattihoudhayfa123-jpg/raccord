// Extension pour Claude : un simple zip du dossier claude/.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'
const out = {}
const walk = d => { for (const e of readdirSync(`claude/${d}`, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const f = d + e.name; if (e.isDirectory()) walk(f + '/'); else out[f] = new Uint8Array(readFileSync(`claude/${f}`)) } }
walk(''); out.LICENSE = new Uint8Array(readFileSync('LICENSE'))
mkdirSync('release', { recursive: true }); writeFileSync('release/Raccord-Claude.mcpb', zipSync(out, { level: 9 }))
console.log(Object.keys(out).join('\n'))
