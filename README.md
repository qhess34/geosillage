<p align="center">
  <img src="frontend/public/logo.svg" alt="GeoSillage" width="120" />
</p>

<p align="center"><b>Français</b> · <a href="README.en.md">English</a></p>

# GeoSillage

**Préparez et corrigez vos relevés photo 360° pour [Panoramax](https://panoramax.fr).**

Application locale de préparation, correction et publication de séquences [Panoramax](https://panoramax.fr)
à partir de photos 360° ou de smartphone (Open Camera…) (vélo, à pied, en voiture… ; une photo toutes les ~2 s, des milliers de photos par sortie).

Par défaut les fichiers originaux ne sont **pas modifiés** : les projets ne stockent que des références vers les
photos, les métadonnées lues et les corrections, et l'export produit des copies. Sur demande explicite (avec
confirmation), l'export peut aussi modifier les EXIF des photos sources, sur place ou en les déplaçant dans un dossier
par séquence ; les valeurs d'origine sont alors sauvegardées et « Restaurer les photos sources » les remet.

## Documentation

| Pour | Document |
|---|---|
| **Utiliser l'outil** (écran par écran, raccourcis, questions fréquentes) | [doc/GUIDE_UTILISATEUR.md](doc/GUIDE_UTILISATEUR.md) · 🇬🇧 [doc/USER_GUIDE.md](doc/USER_GUIDE.md) (English) |
| Développer (installation, vérifications, recettes, conventions) | [doc/DEVELOPPEMENT.md](doc/DEVELOPPEMENT.md) |
| Agents IA : règles du dépôt | [AGENTS.md](AGENTS.md) |
| Organisation IA : rôles, choix du modèle, cycle d'une demande | [doc/ORGANISATION_IA.md](doc/ORGANISATION_IA.md) |
| Fonctionnement interne (modules, données, algorithmes, pièges) | [doc/GUIDE_CODE.md](doc/GUIDE_CODE.md) |
| Étude GoPro MAX / API Panoramax | [doc/ETUDE_PHASE1.md](doc/ETUDE_PHASE1.md) |

## Préparer une sortie en bref

Un onglet par étape (barre au-dessus du panneau droit) :

1. **Import** : importer les dossiers de la sortie ; le bilan (anomalies GPS, doublons, interruptions) s'y affiche.
2. **Synchro (retard GPS)** : glisser une photo le long de la trace sur la vue satellite.
3. **Doublons et arrêts** : traiter les points à vérifier (doublons, arrêts, grands écarts, caps douteux).
4. **Positions et sens** : corriger les positions (`M` ; `→` reporte la correction sur les suivantes) ; sens de déplacement pour une caméra sur casque, correction du montage.
5. **Séquences** : découper en parcourant les photos (← →) : `D` début, `F` fin (la suivante commence aussitôt), `C` couper, `X` exclure ; ou découpage proposé automatiquement.
6. **Export** : un dossier par séquence (`<projet>_1`, `_2`…) avec EXIF corrigés ; réexporter ce qui a changé.
7. **Envoi** : publier chaque dossier sur Panoramax comme une seule séquence.

Tout est annulable (`Ctrl+Z`) ; `?` affiche les raccourcis. Détails : [guide d'utilisation](doc/GUIDE_UTILISATEUR.md).

## Lancement avec Docker (recommandé)

```sh
cp .env.example .env        # puis indiquer PHOTOS_DIR (vos sorties), et PUID/PGID (commande : id -u ; id -g)
mkdir -p data photos exports  # (ou les dossiers indiqués dans .env) : à créer AVANT le premier lancement
docker compose up -d --build
```

Puis ouvrir http://127.0.0.1:8765 (publié sur cette machine uniquement : l'API donne accès aux dossiers montés).

Dans l'application, les dossiers montés apparaissent ainsi :

| Dans l'application | Sur votre machine (`.env`) | Rôle |
|---|---|---|
| `/photos` | `PHOTOS_DIR` | photos à importer ; modes d'export *Déplacer* / *Sur place* (ex. `/photos/sequences`) |
| `/exports` | `EXPORTS_DIR` | exports en mode *Copier* |
| `/data` | `DATA_DIR` | projets (bases SQLite, miniatures) |

- Le conteneur tourne avec l'utilisateur `PUID:PGID` : les exports et les photos modifiées ou déplacées gardent ce
  propriétaire. Si les dossiers n'existent pas, Docker les crée en root et l'application s'arrête avec un message
  explicite (`docker compose logs`).
- Les chemins enregistrés dans un projet sont ceux vus par le conteneur (`/photos/…`) : un projet créé avec Docker
  s'utilise avec Docker (et inversement pour `run.sh`).
- Mise à jour : voir [Mettre à jour](doc/GUIDE_UTILISATEUR.md#mettre-à-jour). Arrêt : `docker compose down` (les projets
  restent dans `DATA_DIR`).

## Installation sans Docker (Linux)

Prérequis : Python ≥ 3.11, Node.js ≥ 20, ExifTool, jpegtran (floutage / logo au nadir).

```sh
sudo apt install libimage-exiftool-perl libjpeg-turbo-progs
./run.sh          # 1re fois : crée .venv, construit l'interface ; puis http://127.0.0.1:8765
```

Les projets sont stockés dans `~/.local/share/panoramax-studio/projects/<id>/` (`project.sqlite` + `thumbs/`),
ou dans `$PSS_DATA_DIR/projects`.

## Développement

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
cd backend && ../.venv/bin/uvicorn app.main:app --reload --port 8765   # API
cd frontend && npm ci && npm run dev                                     # interface (proxy /api → 8765)
cd backend && ../.venv/bin/python -m pytest -q                           # tests
```

Vérifications avant commit, tests de bout en bout et recettes : [doc/DEVELOPPEMENT.md](doc/DEVELOPPEMENT.md).
Agents IA : [AGENTS.md](AGENTS.md).

## Licence

© 2026 qhess34 et les contributeurs de GeoSillage. Logiciel libre sous
[Licence publique de l'Union européenne (EUPL) v1.2](LICENSE) (texte officiel en français :
[joinup.ec.europa.eu](https://joinup.ec.europa.eu/collection/eupl/eupl-text-eupl-12)). Compatible notamment avec la
GPL v3 et l'AGPL v3. Les bibliothèques utilisées gardent leur propre licence (MIT, BSD, Apache…) ; ExifTool est un
programme distinct (licence Perl).
