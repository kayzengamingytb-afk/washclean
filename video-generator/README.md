# Generateur de videos verticales (TikTok / Shorts)

CLI locale qui transforme **un simple sujet** en une video verticale 1080x1920 @ 30fps,
pretes a publier : script, voix off, visuels et montage sont generes de bout en bout.

```bash
npm run generate -- --topic="Pourquoi le sommeil profond change tout"
# -> dist/pourquoi-le-sommeil-profond-change-tout.mp4
```

## Le pipeline

| Etape | Service | Ce qui est produit |
| --- | --- | --- |
| **A** Script & storyboard | Anthropic (`claude-sonnet-5`) | JSON structure : `title` + 5 a 7 scenes (`voiceover_text`, `image_prompt`) |
| **B** Voix off & timestamps | ElevenLabs (`/with-timestamps`) | `voiceover.mp3` + alignement caractere par caractere -> timing de chaque mot et de chaque scene |
| **C** Visuels | Replicate (FLUX.1) | Une image 9:16 par scene, telechargee localement |
| **D** Montage | Remotion | Ken Burns par scene, sous-titres mot a mot, voix off synchronisee |
| **E** Rendu | `@remotion/renderer` | `dist/<slug>.mp4` (H.264) |

Le contrat entre le pipeline et Remotion tient dans un seul objet, le **manifest**
(`public/assets/<job>/manifest.json`) : chemins d assets, duree, scenes minutees et
timings de mots. Il est ecrit sur le disque a chaque run, ce qui permet de rejouer
un montage sans redepenser un centime d API.

### Pourquoi un seul appel de synthese vocale

Toute la narration est envoyee a ElevenLabs en **une requete**. L API renvoie alors
l alignement temporel de la piste complete : les frontieres de scenes et les timings
de mots sont *mesures* sur l audio final, jamais estimes. C est ce qui evite la derive
progressive que produit la concatenation de plusieurs MP3.

## Installation

```bash
cd video-generator
npm install
cp .env.example .env   # puis renseignez vos trois cles API
```

Prerequis : **Node.js 20+**. Au premier rendu, Remotion telecharge automatiquement
Chrome Headless Shell (~150 Mo). Sur un Linux minimal, installez au prealable les
dependances systeme de Chrome (`libnss3`, `libatk1.0-0`, `libgbm1`, `libasound2`).

## Cles API

| Variable | Obtenir la cle |
| --- | --- |
| `ANTHROPIC_API_KEY` | https://console.anthropic.com/settings/keys |
| `ELEVENLABS_API_KEY` | https://elevenlabs.io/app/settings/api-keys |
| `REPLICATE_API_TOKEN` | https://replicate.com/account/api-tokens |

Toutes les autres variables de `.env.example` sont facultatives (modele Claude, voix,
modele d image, concurrence de rendu). L environnement est valide **avant** le premier
appel API : une cle manquante echoue immediatement, sans rien consommer.

## Commandes

```bash
npm run generate -- --topic="..."   # pipeline complet
npm run smoke                       # rendu de test, sans aucun appel API
npm run studio                      # editeur Remotion (retouche du design)
npm run typecheck                   # verification TypeScript
```

### Options de `generate`

| Option | Defaut | Role |
| --- | --- | --- |
| `--topic="..."` | *obligatoire* | Sujet de la video |
| `--scenes=6` | `6` | Nombre de scenes (3 a 10) |
| `--lang=francais` | `francais` | Langue de la voix off (les prompts d image restent en anglais) |
| `--out=chemin.mp4` | `dist/<slug>.mp4` | Fichier de sortie |
| `--job=nom` | `<slug>-<horodatage>` | Nom du dossier d assets |
| `--skip-render` | - | S arrete apres les assets (utile pour iterer sur le montage) |

Iterer sur le design sans regenerer les assets :

```bash
npm run generate -- --topic="..." --skip-render
npm run studio -- --props=public/assets/<job>/manifest.json
```

## Arborescence

```
video-generator/
  src/
    cli/
      generate.ts        # orchestrateur des etapes A -> E
      args.ts            # parsing et validation des options
      smoke.ts           # rendu de test hors ligne
    config/
      env.ts             # validation des variables d environnement (zod)
      paths.ts           # chemins du projet
    services/
      script.ts          # etape A : Anthropic, sortie structuree
      voice.ts           # etape B : ElevenLabs + alignement mot a mot
      images.ts          # etape C : Replicate, 3 generations en parallele
      render.ts          # etape E : bundle + renderMedia
    remotion/
      Root.tsx           # composition 1080x1920 @ 30fps, duree calculee
      VerticalVideo.tsx  # etape D : montage
      components/
        KenBurnsImage.tsx  # zoom + panoramique alternes
        Subtitles.tsx      # sous-titres mot a mot
    lib/                 # http (retries), erreurs, logger, encodeur PNG
    types.ts             # contrat partage Node <-> Remotion
  public/assets/<job>/   # images, voix off et manifest (ignore par git)
  dist/                  # videos rendues (ignore par git)
```

## Gestion des erreurs

- Chaque appel HTTP a un timeout, rejoue les erreurs transitoires (429, 5xx, reseau)
  avec un backoff exponentiel, et remonte immediatement les erreurs definitives.
- Les echecs sont convertis en `PipelineError` portant l etape fautive et une piste
  de resolution (`Cle ElevenLabs refusee -> verifiez ELEVENLABS_API_KEY`).
- Le storyboard renvoye par Claude est revalide au-dela du schema : nombre de scenes
  exploitables et budget de caracteres pour la synthese vocale.
