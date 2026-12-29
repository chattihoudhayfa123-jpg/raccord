/** Textes et gabarits du site. Chaque page existe en français et en anglais. */
export const SITE = 'https://raccord.onrender.com', REPO = 'https://github.com/chattihoudhayfa123-jpg/raccord'
const DL = `${REPO}/releases/latest/download/`
/** Espaces insécables du français, pour qu'un « ? » ne passe jamais seul à la ligne. */
const nb = s => s.replace(/ ([?!;:»])/g, '\u00a0$1').replace(/« /g, '«\u00a0')
const LOGO = '<svg class="mark" viewBox="0 0 36 24" width="36" height="24" aria-hidden="true"><path d="M1 2h20L11 22H1z" fill="currentColor"/><path d="M26 2h9v20H16z" fill="#f0803c"/></svg>'

function layout({ lang, title, desc, body, path, other, index = true, cls = '' }) {
  const fr = lang === 'fr', t = (a, b) => (fr ? a : b), home = fr ? '/' : '/en/'
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta name="theme-color" content="#141414">
${index ? `<link rel="canonical" href="${SITE}${path}">
<link rel="alternate" hreflang="${lang}" href="${SITE}${path}">
<link rel="alternate" hreflang="${fr ? 'en' : 'fr'}" href="${SITE}${other}">
<link rel="alternate" hreflang="x-default" href="${SITE}${fr ? other : path}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}/img/og-${lang}.png">
<meta name="twitter:card" content="summary_large_image">` : '<meta name="robots" content="noindex">'}
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
<script src="/site.js" defer></script>
</head>
<body${cls ? ` class="${cls}"` : ''}>
<a class="skip" href="#contenu">${t('Aller au contenu', 'Skip to content')}</a>
<header class="top wrap">
<a class="logo" href="${home}">${LOGO}Raccord</a>
<nav aria-label="${t('Menu', 'Menu')}"><a href="${home}#${t('fonctions', 'features')}">${t('Fonctions', 'Features')}</a><a href="${home}#claude">Claude</a><a href="${home}#questions">Questions</a><a href="${other}" hreflang="${fr ? 'en' : 'fr'}" lang="${fr ? 'en' : 'fr'}">${fr ? 'English' : 'Français'}</a></nav>
<a class="btn small" href="${home}#${t('telecharger', 'download')}">${t('Télécharger', 'Download')}</a>
</header>
<main id="contenu">
${fr ? nb(body) : body}
</main>
<footer class="wrap foot">
<p>${t('Raccord est un logiciel libre, sous licence MIT.', 'Raccord is free software, under the MIT licence.')}</p>
<nav aria-label="${t('Pied de page', 'Footer')}"><a href="${REPO}">${t('Code source', 'Source code')}</a><a href="${REPO}/issues">${t('Signaler un problème', 'Report a problem')}</a><a href="${fr ? '/claude.html' : '/en/claude.html'}">${t('Guide Claude', 'Claude guide')}</a><a href="${fr ? '/confidentialite.html' : '/en/privacy.html'}">${t('Confidentialité', 'Privacy')}</a></nav>
</footer>
</body>
</html>
`
}

const TASKS = [
  ['Sous-titres automatiques', 'La parole devient du texte, mot par mot, avec le mot prononcé mis en valeur. Vous corrigez, vous choisissez le style.', 'Automatic captions', 'Speech becomes text, word by word, with the spoken word highlighted. You correct it and pick the style.'],
  ['Montage par le texte', 'Effacez une phrase dans la transcription et le passage disparaît de la vidéo.', 'Editing by text', 'Delete a sentence from the transcript and that part leaves the video.'],
  ['Silences coupés', 'Raccord repère les blancs, vous montre combien il y en a et resserre le montage.', 'Silences removed', 'Raccord finds the gaps, shows you how many there are and tightens the edit.'],
  ['Détourage', 'Retirez, floutez ou remplacez le fond derrière une personne, sans fond vert.', 'Background removal', 'Remove, blur or replace the background behind a person, with no green screen.'],
  ['Recadrage vertical', 'Le cadre suit le visage quand vous passez une vidéo large au format téléphone.', 'Vertical reframing', 'The frame follows the face when you turn a wide video into a phone one.'],
  ['Stabilisation', 'Une vidéo tenue à la main tremble moins, sans rien perdre du mouvement voulu.', 'Stabilisation', 'Handheld footage shakes less and keeps the movement you meant.'],
  ['Suivi d’un objet', 'Un texte ou une image reste accroché à ce qui bouge dans le plan.', 'Object tracking', 'A title or an image stays attached to whatever moves in the shot.'],
  ['Son nettoyé', 'Bruit de fond réduit, volume égalisé, musique qui baisse quand quelqu’un parle.', 'Cleaner sound', 'Less background noise, even volume, and music that dips when someone speaks.'],
]
const COUNTS = [[60, 'effets', 'effects'], [55, 'transitions', 'transitions'], [46, 'filtres', 'filters'], [45, 'titres', 'titles'], [58, 'sons et boucles', 'sounds and loops'], [64, 'formes', 'shapes'], [17, 'styles de sous-titres', 'caption styles'], [24, 'polices', 'fonts']]
const FILES = t => [
  ['windows', 'Windows', t('Windows 10 et 11', 'Windows 10 and 11'), [['Raccord-Windows.exe', t('Installateur', 'Installer')]]],
  ['mac', 'Mac', t('Prenez Apple Silicon pour un Mac de 2020 ou plus récent', 'Pick Apple Silicon for a Mac from late 2020 or newer'), [['Raccord-Mac-AppleSilicon.dmg', 'Apple Silicon'], ['Raccord-Mac-Intel.dmg', 'Intel']]],
  ['linux', 'Linux', t('AppImage pour toutes les distributions, deb pour Debian et Ubuntu', 'AppImage for any distribution, deb for Debian and Ubuntu'), [['Raccord-Linux.AppImage', 'AppImage'], ['Raccord-Linux.deb', 'deb']]],
  ['android', 'Android', t('Android 10 ou plus récent', 'Android 10 or newer'), [['Raccord-Android.apk', 'APK']]],
  ['ios', t('iPhone, iPad, Chromebook', 'iPhone, iPad, Chromebook'), t('Ouvrez Raccord dans le navigateur, puis ajoutez-le à l’écran d’accueil. Il fonctionne ensuite sans réseau.', 'Open Raccord in the browser, then add it to the home screen. It works offline after that.'), []],
]
const FAQ = [
  ['C’est vraiment gratuit ?', 'Oui. Il n’y a ni version payante, ni filigrane, ni limite de durée, ni publicité dans le logiciel. Le code est public et chacun peut le vérifier.', 'Is it really free?', 'Yes. There is no paid version, no watermark, no length limit and no advertising in the app. The code is public, so anyone can check.'],
  ['Mes vidéos sont-elles envoyées quelque part ?', 'Non. Le montage, les effets, la reconnaissance vocale et l’export se font sur votre appareil. Si vous choisissez de relier Claude, il reçoit les images et les paroles qu’il consulte pour faire le montage, jamais vos fichiers entiers.', 'Are my videos uploaded anywhere?', 'No. Editing, effects, speech recognition and export all run on your device. If you choose to connect Claude, it receives the frames and speech it looks at to make the edit, never your whole files.'],
  ['Pourquoi mon ordinateur affiche-t-il un avertissement à l’installation ?', 'Signer un logiciel auprès de Microsoft et d’Apple coûte de l’argent chaque année, et Raccord n’en gagne pas. Les étapes pour l’ouvrir sont écrites sous les téléchargements. Si vous préférez éviter cela, la version dans le navigateur fait les mêmes montages.', 'Why does my computer show a warning when I install it?', 'Signing an app with Microsoft and Apple costs money every year, and Raccord makes none. The steps to open it are written under the downloads. If you would rather avoid that, the browser version makes the same edits.'],
  ['Quel appareil faut-il ?', 'Un ordinateur ou un téléphone de ces dernières années, avec un navigateur à jour. Les longs projets en 4K demandent une bonne carte graphique. Sur un appareil modeste, travaillez en 1080p.', 'What device do I need?', 'A computer or phone from recent years with an up-to-date browser. Long 4K projects need a good graphics card. On a modest device, work in 1080p.'],
  ['Où sont enregistrés mes projets ?', 'Sur votre appareil, dans l’espace de l’application. Vous pouvez aussi enregistrer un projet et ses vidéos dans un seul fichier, pour le garder ailleurs ou l’ouvrir sur une autre machine.', 'Where are my projects saved?', 'On your device, in the app’s own storage. You can also save a project and its footage in a single file, to keep it elsewhere or open it on another machine.'],
  ['Dans quels formats puis-je exporter ?', 'MP4, WebM, GIF, MP3 et WAV, jusqu’à 2160p et 60 images par seconde. Le MP4 se lit partout.', 'Which formats can I export?', 'MP4, WebM, GIF, MP3 and WAV, up to 2160p and 60 frames per second. MP4 plays everywhere.'],
]

function homePage(lang) {
  const fr = lang === 'fr', t = (a, b) => (fr ? a : b)
  const body = `
<section class="hero">
<div class="wrap herotext">
<h1>${t('Montez vos vidéos sans filigrane, sans compte et sans payer', 'Edit your videos with no watermark, no account and nothing to pay')}</h1>
<div>
<p class="lead">${t('Raccord est un logiciel de montage complet et libre. Vos vidéos restent sur votre appareil du début à la fin.', 'Raccord is a complete, open video editor. Your footage stays on your device from start to finish.')}</p>
<p class="acts"><a class="btn main" id="dl" href="#${t('telecharger', 'download')}">${t('Télécharger Raccord', 'Download Raccord')}</a><a class="btn" href="/app/" data-app>${t('Ouvrir dans le navigateur', 'Open in the browser')}</a></p>
</div>
</div>
<div class="shot"><img src="/img/editeur-${lang}.webp" width="2160" height="1350" alt="${t('Raccord ouvert sur un film de vacances : l’aperçu d’un phare au crépuscule avec son titre, et dessous les pistes de vidéo, de titres, de sous-titres et de musique', 'Raccord open on a holiday film: a preview of a lighthouse at dusk with its title, and below it the video, title, caption and music tracks')}" fetchpriority="high"></div>
</section>

<section class="wrap split" id="${t('fonctions', 'features')}">
<div class="stick"><h2>${t('Les tâches longues se font toutes seules', 'The slow jobs take care of themselves')}</h2>
<p>${t('Tout se calcule sur votre appareil. La reconnaissance vocale télécharge son modèle au premier usage, puis marche sans réseau.', 'Everything runs on your device. Speech recognition downloads its model the first time, then works offline.')}</p></div>
<dl class="tasks">${TASKS.map(([a, b, c, d]) => `<div><dt>${t(a, c)}</dt><dd>${t(b, d)}</dd></div>`).join('')}</dl>
</section>

<section class="wrap colour">
<div class="strips" role="img" aria-label="${t('La même image de phare avec quatre filtres de Raccord, raccordés en biais', 'The same lighthouse shot with four Raccord filters, joined by slanted cuts')}">
${[['argent', 'Argent', 'Silver'], ['brut', 'Image d’origine', 'Original'], ['lune', 'Clair de lune', 'Moonlight'], ['soixante', 'Années soixante-dix', 'Seventies']].map(([id, a, b]) => `<figure style="--i:url(/img/phare-${id}.webp)"><figcaption>${t(a, b)}</figcaption></figure>`).join('')}
</div>
<div class="under"><h2>${t('Une image, quatre ambiances', 'One shot, four moods')}</h2>
<p>${t('Roues de couleur, courbes, tables LUT et 46 filtres réglables. Les filtres ci-dessus sont sortis tels quels de Raccord.', 'Colour wheels, curves, LUT files and 46 adjustable filters. The looks above came straight out of Raccord.')}</p></div>
</section>

<section class="wrap split rev">
<div><h2>${t('Du premier clip au dernier réglage', 'From the first clip to the last adjustment')}</h2>
<p>${t('Coupez au cutter, posez des images par-dessus, ralentissez un plan au milieu, animez ce que vous voulez avec des images clés. Masques, fond vert, voix off et enregistrement de l’écran sont compris.', 'Cut with the blade, lay pictures on top, slow a shot halfway through, animate anything with keyframes. Masks, green screen, voice-over and screen recording are included.')}</p>
<table class="counts"><tbody>${COUNTS.map(([n, a, b]) => `<tr><td>${n}</td><th scope="row">${t(a, b)}</th></tr>`).join('')}</tbody></table></div>
<img class="phone" src="/img/mobile-${lang}.webp" width="585" height="1266" loading="lazy" alt="${t('Le même projet sur un téléphone, au format vertical', 'The same project on a phone, in vertical format')}">
</section>

<section class="claude" id="claude"><div class="wrap split">
<div><h2>${t('Dites à Claude ce que vous voulez, il fait le montage', 'Tell Claude what you want and it makes the edit')}</h2>
<p>${t('Reliez votre Claude à Raccord. Il regarde vos plans, coupe, pose les titres, les sous-titres et la musique, puis vérifie le résultat. Vous voyez chaque changement arriver et vous pouvez tout annuler.', 'Connect your own Claude to Raccord. It looks at your shots, cuts, adds titles, captions and music, then checks the result. You see each change arrive and can undo any of them.')}</p>
<p>${t('Neuf guides de montage sont inclus : personne face caméra, vidéos courtes, extraits d’un long enregistrement, récit de voyage, sous-titres, son, couleurs.', 'Nine editing guides are included: people talking to camera, short videos, clips from a long recording, travel stories, captions, sound and colour.')}</p>
<p class="acts"><a class="btn main" href="${t('/claude.html', '/en/claude.html')}">${t('Relier Claude', 'Connect Claude')}</a></p>
<p class="note">${t('Il vous faut un compte Claude ou une clé API d’Anthropic. Raccord n’est pas affilié à Anthropic.', 'You need a Claude account or an Anthropic API key. Raccord is not affiliated with Anthropic.')}</p></div>
<div class="crop"><img src="/img/claude-${lang}.webp" width="2160" height="1350" loading="lazy" alt="${t('Le panneau Claude de Raccord, relié, avec trois exemples de demandes', 'The Claude panel in Raccord, connected, with three sample requests')}"></div>
</div></section>

<section class="wrap" id="${t('telecharger', 'download')}">
<h2>${t('Télécharger', 'Download')}</h2>
<div class="files">${FILES(t).map(([id, name, note, files]) => `<div class="row" data-os="${id}"><h3>${name}</h3><p>${note}</p><p class="links">${files.length ? files.map(([f, l]) => `<a class="btn" href="${DL}${f}" data-dl="${f}">${l}</a>`).join('') : `<a class="btn" href="/app/" data-app>${t('Ouvrir Raccord', 'Open Raccord')}</a>`}</p></div>`).join('')}</div>
<div class="warn"><h3>${t('Au premier lancement', 'The first time you open it')}</h3>
<p>${t('Raccord n’a pas de signature payante, votre système vous demandera donc de confirmer.', 'Raccord has no paid signature, so your system will ask you to confirm.')}</p>
<ul>
<li><strong>Windows</strong> ${t('Dans la fenêtre bleue, cliquez sur « Informations complémentaires », puis sur « Exécuter quand même ».', 'In the blue window, click “More info”, then “Run anyway”.')}</li>
<li><strong>Mac</strong> ${t('Ouvrez Raccord une fois, puis allez dans Réglages Système, Confidentialité et sécurité, et cliquez sur « Ouvrir quand même ».', 'Open Raccord once, then go to System Settings, Privacy &amp; Security, and click “Open Anyway”.')}</li>
<li><strong>Android</strong> ${t('Autorisez votre navigateur à installer des applications quand le téléphone le demande.', 'Allow your browser to install apps when the phone asks.')}</li>
</ul>
<p><a href="${REPO}/releases/latest">${t('Toutes les versions et leurs empreintes SHA-256', 'All versions and their SHA-256 checksums')}</a></p></div>
</section>

<section class="wrap split" id="questions">
<h2>Questions</h2>
<div class="faq">${FAQ.map(([a, b, c, d]) => `<details><summary>${t(a, c)}</summary><p>${t(b, d)}</p></details>`).join('')}</div>
</section>`
  return layout({ lang, path: fr ? '/' : '/en/', other: fr ? '/en/' : '/', body, title: t('Raccord, montage vidéo gratuit et sans filigrane', 'Raccord, a free video editor with no watermark'), desc: t('Logiciel de montage vidéo libre pour Windows, Mac, Linux, Android et navigateur. Sous-titres automatiques, 60 effets, 55 transitions. Sans compte.', 'Open video editor for Windows, Mac, Linux, Android and the browser. Automatic captions, 60 effects, 55 transitions. No account.') })
}

function claudePage(lang) {
  const fr = lang === 'fr', t = (a, b) => (fr ? a : b)
  const body = `<article class="wrap prose">
<h1>${t('Relier Claude à Raccord', 'Connect Claude to Raccord')}</h1>
<p class="lead">${t('Une fois la connexion faite, vous décrivez le montage à Claude et il le réalise dans votre projet ouvert. Trois façons de faire, selon ce que vous utilisez déjà.', 'Once connected, you describe the edit to Claude and it makes it in your open project. There are three ways, depending on what you already use.')}</p>

<h2>${t('Avec Claude pour ordinateur', 'With Claude for desktop')}</h2>
<ol>
<li><a href="${DL}Raccord-Claude.mcpb" data-dl="Raccord-Claude.mcpb">${t('Téléchargez l’extension Raccord', 'Download the Raccord extension')}</a></li>
<li>${t('Ouvrez le fichier avec Claude et acceptez l’installation. Si rien ne se passe, allez dans les réglages de Claude, page Extensions, et déposez-y le fichier.', 'Open the file with Claude and accept the installation. If nothing happens, go to Claude’s settings, Extensions page, and drop the file there.')}</li>
<li>${t('Ouvrez Raccord, cliquez sur Claude en haut à droite, puis sur Connecter. Le panneau affiche « Relié à Claude ».', 'Open Raccord, click Claude at the top right, then Connect. The panel shows “Connected to Claude”.')}</li>
<li>${t('Dans Claude, demandez votre montage.', 'Ask for your edit in Claude.')}</li>
</ol>

<h2>${t('Avec Claude Code', 'With Claude Code')}</h2>
<p>${t('Tapez ces deux lignes dans Claude Code, puis cliquez sur Connecter dans Raccord.', 'Type these two lines in Claude Code, then click Connect in Raccord.')}</p>
<pre><code>/plugin marketplace add chattihoudhayfa123-jpg/raccord
/plugin install raccord@raccord</code></pre>
<p>${t('Il faut Node.js 18 ou plus récent sur l’ordinateur.', 'You need Node.js 18 or newer on the computer.')}</p>

<h2>${t('Avec une clé API, y compris sur téléphone', 'With an API key, on a phone too')}</h2>
<p>${t('Dans Raccord, ouvrez le panneau Claude, choisissez Clé API et collez la vôtre. La conversation se passe alors dans Raccord. Anthropic facture l’utilisation au compte de la clé, et Raccord affiche une estimation du coût. La clé reste dans votre navigateur et n’est envoyée qu’à Anthropic. N’en mettez pas sur un ordinateur partagé. Le modèle Opus 5.6 demande un compte qui accepte la conservation des données pendant 30 jours.', 'In Raccord, open the Claude panel, choose API key and paste yours. The conversation then happens inside Raccord. Anthropic bills usage to the account that owns the key, and Raccord shows an estimate of the cost. The key stays in your browser and is only sent to Anthropic. Do not enter one on a shared computer. The Opus 5.6 model needs an account that accepts 30-day data retention.')}</p>

<h2>${t('Quoi demander', 'What to ask')}</h2>
<ul>
<li>${t('Importe les vidéos de mon dossier Vacances et fais un film de deux minutes, calme, avec une musique au piano.', 'Import the videos in my Holiday folder and make a calm two-minute film with piano music.')}</li>
<li>${t('Enlève les silences et les phrases ratées, puis ajoute des sous-titres.', 'Remove the silences and failed takes, then add captions.')}</li>
<li>${t('Trouve les trois meilleurs passages de cet entretien et fais-en des vidéos verticales.', 'Find the three best moments in this interview and turn them into vertical videos.')}</li>
<li>${t('Regarde le montage et dis-moi ce qui ne va pas avant que je l’exporte.', 'Look at the edit and tell me what is wrong before I export it.')}</li>
</ul>
<p>${t('Chaque action de Claude s’annule avec Ctrl+Z, une par une. Un export enregistré par Claude va dans le dossier Raccord de vos vidéos et ne remplace jamais un fichier existant.', 'Each thing Claude does can be undone with Ctrl+Z, one at a time. Files Claude exports go to the Raccord folder in your videos and never replace an existing file.')}</p>

<h2>${t('Les neuf guides de montage', 'The nine editing guides')}</h2>
<p>${t('Claude lit ces guides quand il en a besoin. Ils expliquent où couper, comment rythmer une vidéo courte, à quelle hauteur placer des sous-titres ou comment équilibrer une voix et une musique. Ils ont été écrits pour Raccord à partir de projets libres, cités dans le code source.', 'Claude reads these guides when it needs them. They explain where to cut, how to pace a short video, how high to place captions and how to balance voice and music. They were written for Raccord from open projects, credited in the source code.')} <a href="${REPO}/tree/main/claude/skills">${t('Lire les guides', 'Read the guides')}</a></p>

<h2>${t('Si la connexion ne se fait pas', 'If it does not connect')}</h2>
<ul>
<li>${t('Gardez Claude ouvert, puis cliquez à nouveau sur Connecter.', 'Keep Claude open, then click Connect again.')}</li>
<li>${t('Si le navigateur demande l’accès aux applications de l’appareil ou au réseau local, acceptez. Raccord ne parle qu’à votre propre ordinateur.', 'If the browser asks for access to apps on the device or to the local network, accept. Raccord only talks to your own computer.')}</li>
<li>${t('Safari bloque ce type de connexion. Utilisez l’application Raccord, Chrome, Edge ou Firefox.', 'Safari blocks this kind of connection. Use the Raccord app, Chrome, Edge or Firefox.')}</li>
</ul>

<h2>${t('Ce que Claude reçoit', 'What Claude receives')}</h2>
<p>${t('Claude reçoit les images qu’il regarde, les paroles qu’il lit, les noms des fichiers et la description du montage. Vos fichiers vidéo entiers ne sont pas envoyés. Ces échanges suivent les règles d’Anthropic pour votre compte. Sans connexion à Claude, rien ne quitte votre appareil.', 'Claude receives the frames it looks at, the speech it reads, the file names and the description of the edit. Your whole video files are not sent. These exchanges follow Anthropic’s rules for your account. Without a connection to Claude, nothing leaves your device.')}</p>
<p class="note">${t('Raccord est un projet indépendant, sans lien avec Anthropic.', 'Raccord is an independent project with no link to Anthropic.')}</p>
</article>`
  return layout({ lang, path: fr ? '/claude.html' : '/en/claude.html', other: fr ? '/en/claude.html' : '/claude.html', body, title: t('Relier Claude à Raccord', 'Connect Claude to Raccord'), desc: t('Installez l’extension Raccord dans Claude et décrivez votre montage : Claude le réalise dans votre projet.', 'Install the Raccord extension in Claude and describe your edit: Claude makes it in your project.') })
}

function privacyPage(lang) {
  const fr = lang === 'fr', t = (a, b) => (fr ? a : b)
  const body = `<article class="wrap prose">
<h1>${t('Confidentialité', 'Privacy')}</h1>
<p class="lead">${t('Raccord n’a pas de compte et ne reçoit pas vos vidéos. Voici tout ce qui passe par le réseau.', 'Raccord has no accounts and never receives your videos. Here is everything that goes over the network.')}</p>
<h2>${t('Dans le logiciel', 'In the app')}</h2>
<ul>
<li>${t('Vos vidéos, vos sons, vos projets et vos exports restent sur votre appareil. Raccord n’envoie aucune statistique d’usage.', 'Your videos, sounds, projects and exports stay on your device. Raccord sends no usage statistics.')}</li>
<li>${t('Les sous-titres automatiques téléchargent un modèle depuis huggingface.co la première fois, après votre accord. Ce site voit alors votre adresse IP, comme pour tout téléchargement. Votre son ne part pas.', 'Automatic captions download a model from huggingface.co the first time, once you agree. That site then sees your IP address, as with any download. Your audio is not sent.')}</li>
<li>${t('Si vous reliez Claude, les images, les paroles et les noms de fichiers qu’il consulte sont envoyés à Anthropic, selon les règles de votre compte. Rien n’est envoyé tant que vous ne le demandez pas.', 'If you connect Claude, the frames, speech and file names it looks at are sent to Anthropic, under the rules of your account. Nothing is sent until you ask for it.')}</li>
</ul>
<h2>${t('Sur ce site', 'On this site')}</h2>
<p>${t('Le site compte les visites sans cookie et sans service publicitaire. Pour chaque visite, il ajoute un à des totaux par jour : page vue, système, langue, site d’où vous venez, fichier téléchargé. Pour ne compter chaque personne qu’une fois par jour, il calcule une empreinte à partir de l’adresse IP, du navigateur et d’un nombre au hasard qui change chaque jour. L’adresse IP n’est pas enregistrée, et l’empreinte est effacée dès le premier passage du jour suivant.', 'The site counts visits with no cookies and no advertising service. For each visit it adds one to daily totals: page viewed, system, language, the site you came from, file downloaded. To count each person once a day, it computes a fingerprint from the IP address, the browser and a random number that changes daily. The IP address is not stored, and the fingerprint is erased at the first visit of the following day.')}</p>
<p>${t('Si votre navigateur demande à ne pas être suivi (Do Not Track ou Global Privacy Control), la visite n’est pas comptée.', 'If your browser asks not to be tracked (Do Not Track or Global Privacy Control), the visit is not counted.')}</p>
<p>${t('Le site est hébergé par Render, et les fichiers à télécharger par GitHub. Ces deux entreprises tiennent leurs propres journaux techniques.', 'The site is hosted by Render, and the downloads by GitHub. Both companies keep their own technical logs.')}</p>
<h2>${t('Une question', 'A question')}</h2>
<p><a href="${REPO}/issues">${t('Écrivez-la sur la page du projet', 'Ask it on the project page')}</a></p>
</article>`
  return layout({ lang, path: fr ? '/confidentialite.html' : '/en/privacy.html', other: fr ? '/en/privacy.html' : '/confidentialite.html', body, title: t('Confidentialité, Raccord', 'Privacy, Raccord'), desc: t('Ce que Raccord envoie ou non sur le réseau.', 'What Raccord does and does not send over the network.') })
}
const lost = layout({ lang: 'fr', path: '/404.html', other: '/en/', index: false, title: 'Page introuvable, Raccord', desc: 'Cette page n’existe pas.', body: `<article class="wrap prose"><h1>Cette page n’existe pas</h1><p class="lead">L’adresse a peut-être changé. <a href="/">Revenir à l’accueil</a></p><p lang="en">This page does not exist. <a href="/en/">Go to the home page</a></p></article>` })

export const PAGES = {
  'index.html': homePage('fr'), 'en/index.html': homePage('en'), 'claude.html': claudePage('fr'), 'en/claude.html': claudePage('en'),
  'confidentialite.html': privacyPage('fr'), 'en/privacy.html': privacyPage('en'), '404.html': lost,
}
export const SITEMAP = ['/', '/en/', '/claude.html', '/en/claude.html', '/confidentialite.html', '/en/privacy.html']
