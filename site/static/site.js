// Propose le bon fichier selon l'appareil, et compte la visite sans cookie (voir la page Confidentialité).
(() => {
  const fr = document.documentElement.lang === 'fr', ua = navigator.userAgent, DL = 'https://github.com/chattihoudhayfa123-jpg/raccord/releases/latest/download/'
  const stats = ['localhost', '127.0.0.1'].includes(location.hostname) ? window.RACCORD_STATS : 'https://raccord-stats.onrender.com'
  const quiet = navigator.doNotTrack === '1' || navigator.globalPrivacyControl
  const count = m => { if (stats && !quiet) fetch(stats + '/v', { method: 'POST', keepalive: true, body: JSON.stringify(m) }).catch(() => {}) }
  let from = ''
  try { const h = document.referrer && new URL(document.referrer).hostname; if (h && h !== location.hostname) from = h } catch { /* provenance illisible */ }
  count({ k: 'view', p: location.pathname.replace(/index\.html$/, ''), r: from })
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a'); if (!a) return
    if (a.dataset.dl) count({ k: 'dl', f: a.dataset.dl }); else if ('app' in a.dataset) count({ k: 'app' })
  })

  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1
  const os = /Android/.test(ua) ? 'android' : /iPhone|iPad/.test(ua) || touchMac || /CrOS/.test(ua) ? 'ios' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : ''
  document.querySelector(`[data-os="${os}"]`)?.classList.add('mine')
  const b = document.getElementById('dl'); if (!b || !os) return
  const set = (file, label) => { b.textContent = (fr ? 'Télécharger pour ' : 'Download for ') + label; b.href = DL + file; b.dataset.dl = file }
  if (os === 'windows') set('Raccord-Windows.exe', 'Windows')
  else if (os === 'android') set('Raccord-Android.apk', 'Android')
  else if (os === 'linux') set('Raccord-Linux.AppImage', 'Linux')
  else if (os === 'ios') { const o = document.querySelector('.hero [data-app]'); b.remove(); o?.classList.add('main') }
  // Un Mac ne dit pas toujours quel processeur il a : dans le doute, le bouton mène au choix.
  else if (os === 'mac') navigator.userAgentData?.getHighEntropyValues?.(['architecture']).then(v => v.architecture === 'arm' ? set('Raccord-Mac-AppleSilicon.dmg', 'Mac') : v.architecture === 'x86' && set('Raccord-Mac-Intel.dmg', 'Mac')).catch(() => {})
})()
