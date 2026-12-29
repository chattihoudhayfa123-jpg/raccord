/** Savoir-faire de montage livré avec l'application : les mêmes fichiers que dans l'extension Claude. */
const files = import.meta.glob('../../claude/skills/*/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
export interface Skill { name: string; description: string; body: string }
export const SKILLS: Skill[] = Object.values(files).map(raw => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw)!, get = (k: string) => new RegExp(`^${k}:\\s*(.*)$`, 'm').exec(m[1])?.[1].trim().replace(/^"|"$/g, '') ?? ''
  return { name: get('name'), description: get('description'), body: m[2].trim() }
}).sort((a, b) => Number(b.name === 'raccord') - Number(a.name === 'raccord') || a.name.localeCompare(b.name))
export const skillList = () => SKILLS.map(s => `- ${s.name}: ${s.description}`).join('\n')
