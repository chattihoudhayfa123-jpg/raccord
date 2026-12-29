const { ipcRenderer } = require('electron')
ipcRenderer.on('sources', (_e, { fr, list }) => {
  document.documentElement.lang = fr ? 'fr' : 'en'
  document.querySelector('h1').textContent = fr ? 'Que faut-il enregistrer ?' : 'What should be recorded?'
  const box = document.querySelector('main')
  for (const s of list) {
    const b = document.createElement('button'), i = document.createElement('img'), t = document.createElement('span')
    i.src = s.img; i.alt = ''; t.textContent = s.name; b.append(i, t); b.onclick = () => ipcRenderer.send('pick', s.id); box.append(b)
  }
  box.querySelector('button')?.focus()
})
addEventListener('keydown', e => { if (e.key === 'Escape') window.close() })
