# Raccord

Un logiciel de montage vidéo gratuit et libre. Pas de filigrane, pas de compte, et vos vidéos restent sur votre appareil.

**[Site et téléchargements](https://raccord.onrender.com)** · **[Ouvrir dans le navigateur](https://raccord.onrender.com/app/)** · [English below](#english)

![Raccord ouvert sur un film de vacances](site/img/editeur-fr.webp)

## Ce qu'il fait

- Montage sur plusieurs pistes : coupe, rampes de vitesse, images clés, masques, fond vert, recadrage
- Sous-titres automatiques avec mise en valeur mot par mot, et montage par le texte
- Coupe des silences, recadrage qui suit le visage, stabilisation, suivi d'objet, détourage sans fond vert
- 60 effets, 55 transitions, 46 filtres, roues de couleur, courbes et tables LUT
- 45 titres, 64 formes, 24 polices, 58 sons et boucles créés pour Raccord
- Voix off, enregistrement de l'écran et de la caméra, réduction du bruit, volume égalisé
- Export MP4, WebM, GIF, MP3 et WAV, jusqu'à 2160p et 60 images par seconde
- Connexion à Claude : vous décrivez le montage, Claude le fait dans votre projet ouvert ([guide](https://raccord.onrender.com/claude.html))

Windows, Mac, Linux et Android ont leur installateur. Sur iPhone, iPad et Chromebook, Raccord s'installe depuis le navigateur.

## Développer

Il faut Node.js 22.18 ou plus récent.

```sh
npm ci
npm run dev                     # application sur http://localhost:5190
npm test                        # tests du moteur
npm run build                   # application dans dist/
node scripts/build-site.mjs     # site complet dans public-site/
```

Les tests dans un vrai navigateur (`tests/browser/*.mjs`) utilisent Microsoft Edge. Les installateurs sont construits par GitHub Actions à chaque étiquette `v*`.

| Dossier | Contenu |
| --- | --- |
| `src/engine` | décodage, rendu WebGL, son, export, analyse d'image et de parole |
| `src/ui` | interface |
| `src/claude`, `claude/` | connexion à Claude, extension et guides de montage |
| `site/`, `stats/` | site et compteur de visites sans cookie |
| `desktop/`, `mobile/` | applications de bureau (Electron) et Android (Capacitor) |

## Licence

[MIT](LICENSE). Les composants tiers et leurs licences sont dans [THIRD-PARTY.md](THIRD-PARTY.md). Raccord n'est pas affilié à Anthropic.

## English

Raccord is a free, open source video editor for Windows, Mac, Linux, Android and the browser. No watermark, no account, and your footage stays on your device. It has multitrack editing, automatic captions, text-based editing, background removal, reframing, stabilisation, 60 effects and 55 transitions. You can also connect Claude, which then edits in your open project from your description. See the [English site](https://raccord.onrender.com/en/) and the [Claude guide](https://raccord.onrender.com/en/claude.html).
