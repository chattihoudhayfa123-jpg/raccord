// Conversation dans l'application, avec un faux service Anthropic : la forme des requêtes et les étapes sont vraies.
import { check, withPage } from './lib.mjs'
const sse = (blocks, stop) => ['message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } }, ...blocks.flatMap((b, index) => b.type === 'tool_use'
  ? ['content_block_start', { index, content_block: { ...b, input: {} } }, 'content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }, 'content_block_stop', { index }]
  : b.type === 'thinking' ? ['content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } }, 'content_block_delta', { index, delta: { type: 'thinking_delta', thinking: b.thinking } }, 'content_block_delta', { index, delta: { type: 'signature_delta', signature: 'SIG' } }, 'content_block_stop', { index }]
  : ['content_block_start', { index, content_block: { type: 'text', text: '' } }, 'content_block_delta', { index, delta: { type: 'text_delta', text: b.text } }, 'content_block_stop', { index }]), 'message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 200 } }, 'message_stop', {}]
  .reduce((s, x, i, a) => (i % 2 ? s : s + `event: ${x}\ndata: ${JSON.stringify({ type: x, ...a[i + 1] })}\n\n`), '')
const mobile = process.argv.includes('mobile'), sent = []
await withPage(mobile ? 5249 : 5248, async (p, errors) => {
  const script = [
    sse([{ type: 'thinking', thinking: 'Je regarde le projet.' }, { type: 'tool_use', id: 't1', name: 'state', input: {} }], 'tool_use'),
    sse([{ type: 'tool_use', id: 't2', name: 'edit', input: { label: 'Ajout du titre', ops: [{ op: 'add_text', at: 0, dur: 2, style: { text: 'Bonjour' } }] } }, { type: 'tool_use', id: 't3', name: 'look', input: { count: 1 } }, { type: 'tool_use', id: 't4', name: 'edit', input: { label: 'Faux', ops: [{ op: 'split' }] } }], 'tool_use'),
    sse([{ type: 'text', text: 'Titre **ajouté** au début.' }], 'end_turn'), sse([{ type: 'text', text: 'non' }], 'refusal'), null, sse([{ type: 'text', text: 'Fini.' }], 'end_turn'),
  ]
  await p.route('https://api.anthropic.com/**', r => { const q = r.request(); sent.push({ h: q.headers(), b: q.postDataJSON() }); const s = script.shift(); return s ? r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' }, body: s }) : r.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' }, json: { type: 'error', error: { type: 'authentication_error', message: 'x' } } }) })
  await p.waitForFunction('window.RT', null, { timeout: 25000 })
  if (mobile) { await p.evaluate("RT.create(); RT.set({ panel: 'claude', sheet: true })") } else { await p.evaluate("RT.create(); RT.set({ panel: 'claude' })"); await p.getByRole('radio', { name: 'Clé API' }).or(p.getByRole('button', { name: 'Clé API' })).first().click() }
  if (process.argv.includes('--vues')) await p.screenshot({ path: `../vues/chat-cle${mobile ? '-m' : ''}.png` })
  await p.getByLabel('Clé API').last().fill('sk-ant-test-000000000000000000'); await p.getByRole('button', { name: 'Garder sur cet appareil' }).click()
  const box = p.getByLabel('Message pour Claude'), say = async t => { await box.fill(t); await p.getByRole('button', { name: 'Envoyer' }).click() }
  await say('Ajoute un titre'); await p.getByText('au début.').waitFor()
  check('titre ajouté', await p.evaluate("RT.get().project.clips.some(c => c.text?.text === 'Bonjour')"))
  const [a, b, c] = sent
  check('requête', a.b.model === 'claude-opus-5-6' && a.b.tools.length === 12 && a.b.fallbacks === 'default' && a.h['anthropic-beta'].includes('server-side-fallback-2026-07-01') && a.h.authorization === 'Bearer sk-ant-test-000000000000000000', a?.h)
  const bare = m => JSON.stringify(m, (k, v) => (k === 'cache_control' ? undefined : v))
  check('historique seulement prolongé', bare(c.b.messages.slice(0, b.b.messages.length)) === bare(b.b.messages) && bare(a.b.system) === bare(c.b.system) && bare(a.b.tools) === bare(c.b.tools))
  check('raisonnement rendu tel quel', b.b.messages[1].content[0].signature === 'SIG' && b.b.messages[1].content[0].thinking === 'Je regarde le projet.', b.b.messages[1])
  const r = c.b.messages.at(-1).content; check('résultats des trois outils', r.length === 3 && r[1].content[0].type === 'image' && r[2].is_error === true, r.map(x => [x.is_error, x.content?.[0]?.type]))
  if (process.argv.includes('--vues')) await p.screenshot({ path: `../vues/chat${mobile ? '-m' : ''}.png` })
  await say('refus'); await p.getByText('Claude a refusé').waitFor(); await say('erreur'); await p.getByText('Cette clé API n’est pas acceptée').waitFor()
  await say('encore'); await p.getByText('Fini.').waitFor()
  check('après refus et erreur, l’historique reste valide', sent.at(-1).b.messages.map(m => m.role).join() === 'user,assistant,user,assistant,user,assistant,user', sent.at(-1).b.messages.map(m => m.role))
  await p.getByRole('button', { name: 'Retirer la clé' }).click(); check('clé effacée', (await p.evaluate("localStorage.getItem('raccord.claude.key')")) === null)
  errors.splice(0, errors.length, ...errors.filter(e => !/status of 401/.test(e)))
}, '/?test=1', mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36' } : { viewport: { width: 1280, height: 800 } })
