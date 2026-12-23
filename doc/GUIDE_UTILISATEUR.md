# Guide d'utilisation — GeoSillage

🇬🇧 [English version](USER_GUIDE.md)

GeoSillage prépare les photos d'une sortie (vélo — route, gravel, VTT —, à pied, en voiture…), **photos 360° ou photos de smartphone** (Open Camera…), une photo toutes
les ~2 s, souvent des milliers) avant leur publication sur [Panoramax](https://panoramax.fr) :

- découper la sortie en **séquences** et écarter les photos inutiles (arrêts, doublons, photos ratées) ;
- corriger le **retard du GPS** de l'appareil et les **positions** fausses ;
- vérifier les **caps** (sens de déplacement) et l'**orientation** de la caméra (casque, caméra à l'envers) ;
- **exporter** un dossier par séquence, avec des EXIF corrigés et lus correctement par Panoramax ;
- **publier** les séquences sur Panoramax, avec leurs attributs (mode de déplacement…).

La publication se fait depuis l'application (une séquence = un envoi), ou avec d'autres outils (voir
[§ 9](#9-publier-sur-panoramax)). L'interface existe en français et en anglais (⚙ Réglages, *Langue*).

Les captures d'écran de ce guide ont été faites avec une sortie simulée près de Montpellier : les photos sont des
images de test (bandes de couleur), pas de vraies vues.

Sommaire : [1. Installer et lancer](#1-installer-et-lancer) · [2. Projets](#2-projets) ·
[3. L'écran](#3-lécran) · [4. Découper en séquences](#4-découper-en-séquences) ·
[5. Corriger le retard GPS](#5-corriger-le-retard-gps-onglet-synchro) ·
[6. Corriger des positions](#6-corriger-des-positions) · [7. Caps et orientation](#7-caps-et-orientation) ·
[8. Exporter](#8-exporter) · [9. Publier sur Panoramax](#9-publier-sur-panoramax) ·
[10. Raccourcis clavier](#10-raccourcis-clavier) · [11. Questions fréquentes](#11-questions-fréquentes)

---

## 1. Installer et lancer

### Avec Docker (recommandé)

```sh
git clone https://github.com/qhess34/geosillage.git && cd geosillage
cp .env.example .env          # indiquer PHOTOS_DIR (vos sorties) et PUID/PGID (commandes : id -u ; id -g)
mkdir -p data photos exports  # (ou les dossiers indiqués dans .env) : à créer AVANT le premier lancement
docker compose up -d --build
```

Ouvrir ensuite <http://127.0.0.1:8765>. L'application n'est accessible que depuis cette machine (elle donne accès
aux dossiers montés).

| Dans l'application | Sur votre machine (`.env`) | Rôle |
|---|---|---|
| `/photos` | `PHOTOS_DIR` | photos à importer ; destination des modes d'export *Déplacer* / *Sur place* |
| `/exports` | `EXPORTS_DIR` | exports en mode *Copier* |
| `/data` | `DATA_DIR` | projets (bases, miniatures) |

Arrêt : `docker compose down` (les projets restent dans `DATA_DIR`).

### Sans Docker (Linux)

Prérequis : Python ≥ 3.11, Node.js ≥ 20, ExifTool (`sudo apt install libimage-exiftool-perl`).

```sh
./run.sh          # la 1re fois : installe et construit l'interface ; puis http://127.0.0.1:8765
```

Un projet créé avec Docker s'utilise avec Docker, et un projet créé avec `run.sh` avec `run.sh` (les chemins des
photos enregistrés ne sont pas les mêmes).

---

### Mettre à jour

Les projets (`DATA_DIR`) sont conservés : leur base est migrée automatiquement à la première ouverture dans la nouvelle
version. Avant une mise à jour, sauvegarder `DATA_DIR` (par défaut `./data`) ; un retour à la version précédente n'est
pas garanti une fois un projet ouvert avec la nouvelle.

**Avec Docker** :

```sh
git pull
docker compose up -d --build
```

`--build` est nécessaire : sans lui, l'ancienne version continue de tourner. Vérifier : `docker compose ps` (service
`studio` en cours d'exécution) et `docker compose logs --tail 20` (pas d'erreur au démarrage).

**Sans Docker** :

```sh
git pull
.venv/bin/pip install -r backend/requirements.txt   # dépendances Python
(cd frontend && npm ci && npm run build)            # interface
./run.sh
```

`run.sh` ne réinstalle pas les dépendances et ne reconstruit pas l'interface lorsque `.venv` et `frontend/dist` existent
déjà : après un `git pull`, lancer les deux commandes intermédiaires, puis `./run.sh`.

Si l'interface semble ancienne après la mise à jour, vider le cache du navigateur ou forcer le rechargement (Ctrl+F5).

Les nouveautés se trouvent dans l'historique des commits : `git log --oneline` ou
<https://github.com/qhess34/geosillage/commits/main>.

## 2. Projets

**Type de photos.** Une sortie contient un seul type de photos : **360°** ou **plates** (smartphone…). Le type est
reconnu au premier import grâce aux balises XMP de panorama de chaque photo ; on ne peut pas importer ensuite l'autre
type dans le même projet (un message l'indique : créez une autre sortie). Une image 2:1 sans balise XMP vous est
demandée : photo 360° ou plate ? Dans un projet de photos plates, la visionneuse affiche l'image à plat (pas de vue
sphère) et l'orientation devient la **direction de la caméra** (0° = avant, 180° = arrière, ±90° = côté). Le tangage
et le roulis lus dans la photo sont affichés (lecture seule). Un projet Panoramax suit la même règle (type d'après le
champ de vision des photos publiées). L'onglet **Import** indique l'intervalle médian entre photos et vous avertit, avec un
lien vers *⚙ Réglages*, s'il est trop grand pour les seuils (réglés pour environ 1 photo toutes les 2 s).
Il compare aussi l'heure de prise de vue à l'heure GPS des photos : si l'écart est constant, la ligne *Horloge de
l'appareil* donne le décalage (ex. « +1 h 15 min 07 s ») et le fuseau déduit de la position (c'est l'horloge de
l'appareil qui est fausse, pas les positions) ; si l'écart varie, ou si l'heure GPS de certaines photos est
bloquée (position périmée), la ligne le signale.

Un **projet** = une sortie (ou plusieurs). Page d'accueil : saisir un nom puis *Créer le projet* ; ouvrir un projet en cliquant son nom ; *Supprimer*
(avec confirmation).
Le nom du projet sert à nommer les dossiers exportés (`<nom>_1`, `<nom>_2`…).

![Page d'accueil : liste des projets](images/01-projets.webp)
*Page d'accueil : création et liste des projets.*

**Les photos ne sont pas copiées** : le projet garde le chemin de chaque photo, les métadonnées lues et vos
corrections. Supprimer un projet ne touche pas aux photos.

**Importer** (bouton de la barre d'outils) : une **arborescence avec cases à cocher**. Cocher un dossier prend toutes ses
photos (sous-dossiers compris : `100GOPRO`, `101GOPRO`…) ; le déplier (▸) liste ses photos (nom, date, taille) pour en
cocher ou décocher une à une. Un dossier dont seule une partie est cochée apparaît à l'état « partiel ». On peut cocher
dans plusieurs dossiers à la fois (une séquence répartie dans plusieurs dossiers). *Tout cocher* / *Tout décocher* (un seul
bouton) agit sur le dossier affiché ; ↑ ou un chemin saisi puis *Ouvrir* changent de dossier sans perdre la sélection. Le
nombre de photos sélectionnées est toujours affiché, et sur le bouton *Importer N photos*. Le contenu d'un dossier n'est
lu qu'à son dépliage. Le glisser-déposer de photos n'est pas disponible (à venir). Une photo déjà importée n'est pas importée deux fois. L'import lit les EXIF puis crée les
miniatures en tâche de fond : la carte est utilisable avant la fin.

![Fenêtre Importer : arborescence à cases à cocher, dossier partiel, photos dépliées](images/13-import.webp)

Onglet **Import** (statistiques de la sortie) : nombre de photos, période, anomalies détectées :

| Anomalie | Signification |
|---|---|
| sans GPS | pas de position (début de sortie, tunnel) |
| saut GPS | position aberrante par rapport aux voisines (vitesse impossible) |
| doublon | même photo importée deux fois (même contenu) |
| interruption | trou de plus de 10 s dans la prise de vue (pause, changement de batterie) |
| illisible / introuvable | fichier abîmé, ou déplacé depuis l'import (*Vérifier les fichiers*) |


Sous le tableau, **Lecture des photos** explique ce qui n'a pas pu être lu, avec la raison et la liste des photos
concernées (cliquer sur un nom ouvre la photo) : fichier illisible (message d'ExifTool), pas de date de prise de vue,
pas de position GPS (aucune balise GPS dans le fichier · bloc GPS sans latitude/longitude · sans référence N/S ou E/O ·
position 0,0 · coordonnées seulement en XMP), pas d'heure GPS, pas de projection 360° (balises XMP-GPano absentes).
Si aucune photo n'a de position, un bandeau rouge s'affiche dès l'ouverture du projet. Les fichiers ne sont jamais modifiés.

![Onglet Import (statistiques)](images/09-bilan.webp)
*Onglet *Import* : statistiques et anomalies de la sortie (surlignées), vérification des fichiers. Les réglages de toute la sortie sont dans l'onglet *Positions et sens* (*Sens de déplacement et orientation*).*

Les photos sans GPS, sans date, en doublon, illisibles ou introuvables ne peuvent pas entrer dans une séquence.
L'onglet *Import* contient aussi *Vérifier les fichiers* et, s'il y en a, *Relancer les miniatures en échec*.

---

## 3. L'écran

```
┌ barre d'outils : ← projets · Importer │ Annuler · Rétablir · Historique │ Début · Fin │ Mode Positions … ⚙ Réglages · ?
├ onglets = étapes : Import · Synchro · Doublons et arrêts · Positions et sens · Séquences · Export · Envoi
├──────────────────────────────────────────────┬──────────────────────────────┐
│ carte                                        │ contenu de l'onglet ouvert   │
│ (Panoramax · fond · Centrer · Suivre · …)    │ (liste « À corriger » en     │
├──────────────────────────────────────────────┤  tête quand l'étape en a)    │
│ timeline (toute la sortie)                   │                              │
└──────────────────────────────────────────────┴──────────────────────────────┘
```

**⚙ Réglages** (barre d'outils) : les réglages généraux, dans une fenêtre — source de la surcouche Panoramax et
fonds de carte ajoutés (pour toutes les sorties ; *Retirer* supprime un fond ajouté, après confirmation), calcul du cap (distance
minimale et fenêtre de temps, pour ce projet ; *Enregistrer et recalculer*) et **Langue** de l'interface (français ou
anglais ; par défaut celle du navigateur ; s'applique aussi aux messages du serveur).

**Nadir : floutage ou logo** (⚙ Réglages, photos 360°) : *Aucun*, *Floutage* (couleurs du sol autour étirées vers le
centre puis floutées) ou *Logo* (une image PNG propre au projet, transparence conservée), avec la *Taille* (rayon en
degrés, de 5 à 75) et, pour le logo, la *Rotation* (0 à 359°, sens horaire vu de dessus). La zone couverte est centrée sur le
**pôle bas de l'image**, sous la caméra (perche, casque), sans tenir compte du tangage. L'**aperçu** montre la vue vers
le bas sur la photo affichée (sinon la première, ou une image d'exemple). *Enregistrer* vaut pour ce projet (le choix
du logo et le dessin sont enregistrés aussitôt) ; `Ctrl+Z` annule. Appliqué **seulement à l'export en mode Copier**
(§ 8). Grisé dans un projet Panoramax, pour des photos plates, ou si `jpegtran` (paquet `libjpeg-turbo-progs`) est absent.

Le nadir fonctionne sur les photos 360° réelles de la GoPro MAX (fichiers JPEG avec aperçu intégré, dits MPO) : métadonnées (EXIF, XMP, GoPro) et aperçu intégré sont conservés à l'identique ; seule la bande du bas est réécrite, le reste de la photo n'est jamais recompressé. Une photo qui ne peut pas être traitée est copiée sans nadir et signalée dans l'historique des exports.

**Profils de nadir** (un par matériel : casque, perche…) : un profil réunit mode, forme, taille, rotation, logo et zone,
pour toutes les sorties. *Profil* en choisit un : ses réglages sont copiés dans le projet et restent modifiables.
*Enregistrer comme nouveau profil* (avec un nom) ou *Écraser le profil* (confirmation) partent des réglages affichés ;
*Renommer* prend le nom saisi ; *Supprimer le profil* (confirmation) ne change aucun projet. Un nouveau projet part du
profil **Par défaut**, qui ne peut être ni renommé ni supprimé (il reprend vos anciens réglages par défaut).

![Réglages, section Nadir : floutage et aperçu](images/12-reglages-nadir.webp)

Pour le floutage, **Zone dessinée** remplace le disque : sur l'aperçu, *Pinceau* (taille réglable), *Gomme* et
*Polygone* (clic sur les sommets, glisser un sommet pour le déplacer, double-clic pour fermer) ; *Effacer* vide la zone, *Revenir au disque* rétablit le
disque. Le dessin est limité à **75° du nadir** (cercle pointillé), il est fixe dans le repère de la caméra (même
endroit sur toutes les photos), enregistré avec le projet et avec les profils. La zone
est remplie depuis les couleurs de son bord, floutée, avec un fondu de quelques degrés ; seule la bande du bas, jusqu'au
point le plus haut de la zone, est réencodée. Une zone vide ne change rien. La zone dessinée est montrée en couleur (contour et voile léger) ; *Voir le résultat* la
masque pour voir l'aperçu flouté seul, *Modifier la zone* la rétablit. Le logo reste un disque.

**Onglets = étapes** (sous la barre d'outils) : une seule navigation, dans l'ordre de travail ; l'onglet ouvert est
encadré, `1` … `7` y vont au clavier. Chaque étape affiche son état : **✓ vert** (rien à faire), **! orange** (à
reprendre, résumé court dessous, détail au survol) ou **numéro gris** (pas commencée).

| Onglet | Contenu | Orange quand… |
|---|---|---|
| Import | statistiques de la sortie (ex-*Bilan*) : anomalies, durée, distance, horloge, dossiers sources | — (gris tant qu'aucune photo) |
| Synchro | retard GPS ([§ 5](#5-corriger-le-retard-gps-onglet-synchro)) | — (gris tant qu'aucun décalage n'est appliqué) |
| Doublons et arrêts | liste *À corriger* des arrêts à trier ([§ 7](#points-à-vérifier-avant-de-publier)) | des arrêts restent à trier |
| Positions et sens | liste *À corriger* (sans position, sauts GPS, points à vérifier), puis pour la photo courante : visionneuse, *Sens de déplacement et orientation* ([§ 7](#7-caps-et-orientation)), *Position* ([§ 6](#6-corriger-des-positions)) | il reste quelque chose à corriger |
| Séquences | photos non classées (s'il y en a), découpage ([§ 4](#4-découper-en-séquences)) | photos ni dans une séquence, ni exclues |
| Export | dossiers et EXIF ([§ 8](#8-exporter)) | séquences pas exportées, ou à réexporter |
| Envoi | publication sur Panoramax ([§ 9](#9-publier-sur-panoramax)) | pas encore publiées, modifiées depuis, envoi interrompu |

Les sous-titres restent courts pour tenir sur une ligne à 1280 px (« 5 à vérifier ») ; sous ~1150 px, les pastilles
rondes disparaissent (✓ devant le nom). Dans l'onglet *Import*, les lignes orange qui ont une liste (positions,
anomalies GPS, sens incertain, doublons, exclues) sont des liens vers l'onglet de l'étape (exclues : *Afficher les
exclues* est coché).

**Astuces du premier lancement** : au premier projet ouvert, un bandeau de quelques phrases résume le parcours, les
gestes de base (clic droit, `Ctrl+Z`, `?`) et le sens de *Début* (commence une sélection) et de *Fin* (coupe la
sélection et pose un nouveau début). *Compris* le ferme pour de bon (mémorisé dans le navigateur).

Dans un projet Panoramax : Import Panoramax · Synchro · Doublons et arrêts · Positions et sens · Envoi (orange quand des
séquences ont été corrigées depuis leur import ou leur dernier envoi). *Séquences* et *Export* sont masquées : une
mention « sans objet » dans la barre, le badge **Projet Panoramax** et l'onglet *Import* expliquent pourquoi (pas de
découpe ni d'export, les photos restent sur l'instance).


![Écran principal](images/02-ecran.webp)
*Écran principal : carte (pastilles colorées par séquence, flèches de cap, photo courante en jaune), timeline en bas (une couleur par séquence, gris = non classées), visionneuse 360° et cap à droite.*

- **Carte** : une pastille par photo, colorée selon sa séquence (gris = non classée). À partir du zoom 15, une
  flèche montre le cap de chaque photo ; la photo courante est en jaune, et sa flèche tourne avec la direction
  regardée dans la visionneuse. Clic sur une pastille : aller à la photo ; Maj+clic : sélectionner une plage.
  - *Suivre* (coché par défaut) : la carte suit la photo courante ; décoché, elle reste fixe, *◎ Centrer* recentre.
  - *Afficher les exclues* : afficher les photos exclues sur la carte et dans la timeline (masquées par défaut).
- Les **réglages d'affichage de la carte** sont dans ses contrôles, en haut à droite : *Panoramax* (couverture
  déjà publiée, ci-dessous), fond de carte, *Centrer*, *Suivre*, *Afficher les exclues*.
- **Fond de carte** (liste des contrôles de la carte) : OpenStreetMap, Esri (satellite), **Satellite IGN Ortho** (France,
  ~20 cm, souvent le plus net), *IGN Ortho zoom max* (jusqu'au zoom 21 là où l'IGN a de la très haute résolution,
  vide ailleurs aux plus forts zooms), OpenTopoMap, ou un fond XYZ ajouté par vous (*+ Ajouter un fond XYZ…*).
- **Timeline** (libellée, avec un bouton **?** vers l'aide des raccourcis) : toute la sortie, une case par photo, colorée par séquence ; trous = photos exclues, marques rouges
  = anomalies. Clic : aller à la photo ; **glisser** (au moins quelques pixels) ou Maj+clic : sélectionner une
  plage (en jaune). Une **pastille** en bas de la carte rappelle la sélection (« Photos a → b (n) · clic droit :
  actions », ou le début de séquence en cours) ; **désélectionner** : `Échap` ou son bouton ✕. **Survol** : bulle
  avec la miniature, le numéro, l'heure, la séquence et ce qui est à vérifier sur la photo. **Zoom** : molette sur la timeline (autour du curseur) ou boutons `−` / `+` /
  *Tout* à droite de la timeline ; la barre sous la
  timeline (ou Maj+molette, ou un glissement horizontal du pavé tactile) fait défiler ; la photo courante reste
  visible quand on navigue.
- **Légende** (bas gauche de la carte, repliable) : signification des couleurs et marques de la carte et de la
  timeline.
- **Barre d'outils** : trois groupes nommés — *Projet* (retour, nom, import), *Édition* (annuler/rétablir, *Début*/*Fin*), *Mode* (*✥ Positions*, bascule : un bandeau violet « Mode Positions actif – Échap » reste affiché tant qu'il est actif).
- **Onglet Positions et sens** = l'onglet de la photo courante, dans cet ordre : en-tête (visionneuse 360° : glisser
  pour regarder, molette pour zoomer, *À plat* pour l'image brute, *⟲ Recentrer* ; numéro n / N, *Exclure* /
  *Réintégrer*, séquence, *Informations*), liste *À corriger* de l'étape, réglages *Toute la sortie*, puis les sections
  de cette photo (sens de déplacement et orientation, position), repliables, état mémorisé. Cliquer une photo sur la
  carte ou la timeline depuis une autre étape ne change pas d'onglet. *Début*/*Fin* ne sont que dans la barre d'outils.

### Surcouche Panoramax

Bouton **Panoramax** (contrôles de la carte, en haut à droite) : affiche les photos 360° **déjà publiées**, pour voir ce qui manque ou ce qui est ancien.
Couleur selon l'âge : vert moins d'un an, orange 1 à 3 ans, rouge plus de 3 ans (rappelé dans la **Légende** de la
carte, groupe *Couverture Panoramax*, quand la couverture est affichée). Séquences visibles à partir du zoom 7,
photos à partir du zoom 15. Au survol : date, appareil, **auteur**.

Source (bouton **⚙ Réglages** de la barre d'outils) : **toutes les instances** (par défaut, méta-catalogue de panoramax.fr), OpenStreetMap
France, IGN, ou l'adresse d'une autre instance.

![Surcouche Panoramax](images/10-panoramax.webp)
*Surcouche Panoramax (données réelles) : rouge = photos de plus de 3 ans, orange = 1 à 3 ans ; au survol, date, appareil et auteur.*

En rouvrant un projet, on retrouve la même photo, le même onglet et le même zoom de la timeline. La barre du bas
affiche les tâches en cours avec leur temps restant ; *🔔 Me prévenir à la fin des tâches* active une notification
du système quand un export, une publication ou un import se termine pendant que vous êtes dans une autre fenêtre.
Les actions importantes (exclure une plage, publier, envoyer des corrections) demandent une confirmation dans la
page : `Entrée` confirme, `Échap` annule.

---

## 4. Découper en séquences

Une séquence = un passage continu que l'on publiera d'un bloc. On parcourt la sortie photo par photo
(`←` `→`, Maj : par 10) dans la visionneuse ; plusieurs méthodes, combinables :

**Début / Fin (le plus simple)**
1. Sur la première photo de la séquence : `D` (*⏵ Début*).
2. Avancer avec `→` : la plage suit en jaune.
3. Sur la dernière photo : `F` (*⏹ Fin*) → la séquence est créée.
4. La photo suivante devient **aussitôt le début de la séquence suivante** : on continue d'avancer et on refait `F`
   à la fin de chaque séquence. `Échap` annule le début en cours.


![Début et Fin en cours](images/03-debut-fin.webp)
*Début* posé sur la photo 341 : la plage suit la navigation (en jaune sur la timeline), le bouton *Fin* indique le nombre de photos de la future séquence.*

**Couper** : `C` (bouton *✂ Couper* de l'onglet *Séquences*) sur la première photo de chaque nouvelle séquence. Sur une photo non classée, la
séquence est d'abord créée autour d'elle, puis coupée : il suffit d'appuyer sur `C` à chaque coupure.

**Automatique** (onglet *Séquences*) :
- *Tout en séquences* : une séquence par bloc de photos non classées, à redécouper ensuite avec `C` ;
- *Découpage proposé* : coupe aux interruptions (> N s) et aux sauts de position (> N m), en ignorant les blocs
  trop courts ; cocher / décocher puis *Créer*.

**Depuis une plage** de la timeline : *Créer une séquence avec la plage* (ou `F`).

**Exclure des photos** (arrêts, feux rouges, photos ratées) : `X` ou `Suppr` exclut la photo courante et passe à la
suivante ; appuyer plusieurs fois exclut une série. Si la photo exclue était le *Début* en cours, le début passe à
la suivante. Avec une plage sélectionnée (et pas de début en cours), `X` exclut **toute la plage, après
confirmation** (le nombre de photos est indiqué). Les photos exclues :
- sont masquées sur la carte et dans la timeline, et sautées par `←` `→` (case *Afficher les exclues* pour les revoir ; la
  timeline les montre alors comme des trous) ;
- n'entrent dans aucune séquence et ne sont jamais exportées ;
- ne sont pas supprimées du disque. Pour en réintégrer une : cocher *Afficher les exclues*, aller dessus (ou cliquer son trou
  dans la timeline), `Maj+X`. Pour annuler une exclusion récente : `Ctrl+Z`.

**Modifier une séquence** (onglet *Séquences*) : clic sur le nom = aller au début ; double-clic ou *Renommer* ;
*Limites = plage* (la séquence devient la plage sélectionnée) ; *Fusionner avec la suivante* ; *Couper ici* ;
*Supprimer* (les photos redeviennent non classées). Une nouvelle séquence est nommée par défaut `AAAAMMJJ_HHmm` (date et heure de sa première photo) ; les anciennes séquences « Séquence N » sont renumérotées dans l'ordre
de la sortie.


![Onglet Séquences](images/04-sequences.webp)
*Onglet *Séquences* : création, découpage proposé, et pour chaque séquence son état d'export (*exportée*, *à réexporter*), sa durée, sa longueur, ses caps et ses actions.*

`Page ↑` / `Page ↓` passent d'une séquence à l'autre. **Tout est annulable** : `Ctrl+Z` / `Ctrl+Y`. Le bouton **Historique** (à côté de Rétablir) liste les dernières modifications (heure, libellé, photos et colonnes touchées) : *Revenir à cet état* annule d'un coup les actions plus récentes (confirmation, `Ctrl+Y` les rétablit) ; les actions annulées, grisées, se rétablissent avec *Rétablir jusqu'ici*. Le journal garde 200 modifications.

---

## 5. Corriger le retard GPS (onglet Synchro)

Une GoPro enregistre la position avec 0,5 à 3 s de retard : chaque photo est placée un peu derrière l'endroit où elle
a été prise. On mesure ce retard une fois et on l'applique à toute la sortie.

**Trace de référence** (en haut de l'onglet) : par défaut le GPS de la caméra. Une trace **GPX** enregistrée en même
temps (compteur vélo, montre, téléphone), souvent plus précise, peut la remplacer : *Importer un GPX…*, choisir le
fichier (il doit être horodaté). L'application affiche le nombre de points, la longueur, la période, les photos
couvertes, et le **décalage horaire** détecté entre l'heure des photos (heure locale de la caméra) et l'heure UTC du
GPX — d'après les positions de la caméra, sinon l'heure GPS des photos ; *Modifier* pour le corriger (en heures). La
synchro place alors chaque photo sur le GPX à son heure + le décalage réglé ci-dessous (quelques secondes d'écart
d'horloge). Si la caméra n'a ni position ni heure GPS, le décalage ne peut pas être détecté : un avertissement
demande de le saisir (*Modifier*, heure locale de la caméra moins UTC, ex. +2 h en été en France) au lieu de
supposer 0. Les boutons radio repassent au GPS de la caméra ; *Retirer le GPX* l'oublie (les positions déjà
appliquées restent).

1. Choisir un fond satellite (en France : *Satellite IGN Ortho*).
2. Trouver une photo où l'on voit un repère net, visible aussi sur la vue satellite (passage piéton, angle de
   bâtiment, ligne d'arrêt). Agrandir la photo (molette).
3. Faire glisser le **marqueur orange** sur la carte jusqu'à l'endroit réel de la photo : il ne peut aller que
   **le long de la trace**, et le décalage en secondes s'affiche ; les photos se décalent en aperçu (points
   orange) : exactement celles que *Appliquer* déplacerait, selon la portée choisie (toute la sortie, à partir de
   cette photo, séquence, plage) et la case *Garder les positions corrigées à la main*. La flèche jaune du
   marqueur montre la direction regardée dans la visionneuse (sens de la trace à cet endroit + vue) : tourner la
   vue vers un repère et vérifier que la flèche pointe dessus sur la carte.
4. Vérifier sur d'autres photos (`←` `→`). Enregistrer des **points de calage** sur plusieurs repères : la médiane
   est proposée.
5. *Appliquer* à toute la sortie (proposé par défaut pour la première synchronisation), à la séquence, à une plage,
   ou **à partir de la photo courante** jusqu'à la fin de la sortie. Pendant l'application, une barre de chargement s'affiche dans la barre du bas (comme pour les imports) et les boutons de l'onglet sont grisés (pas de double déclenchement).

**Retard qui change pendant la sortie** (par exemple 2 s sur les 100 premières photos, puis 1 s) : synchroniser
d'abord toute la sortie, puis aller là où le retard change et synchroniser à nouveau. Après une première
synchronisation, la portée proposée devient *À partir de cette photo* : les photos d'avant gardent leur décalage et
ne sont pas marquées *à réexporter*. La médiane proposée ne tient compte que des points de calage de la portée
choisie.

**Décalages appliqués** (onglet *Synchro*) : la liste des lots de photos synchronisés avec chaque décalage, par
exemple « Photos 1 → 100 (100) · +1.0 s », « Photos 101 → 700 (600) · +1.9 s », et les photos pas encore
synchronisées. Le lot de la photo courante est surligné ; *Voir* va à sa première photo. Une photo corrigée à la
main dans un lot ne le coupe pas (elle garde sa position) : elle est comptée à part.


![Onglet Synchro](images/05-synchro.webp)
*Onglet *Synchro* sur le fond *Satellite IGN Ortho* : marqueur orange de la photo courante, positions décalées en aperçu (points orange) le long de la trace ; décalage en secondes à droite.*

Chaque photo est alors placée sur la trace à l'instant de prise de vue + décalage ; les photos en saut GPS ou sans
GPS reçoivent aussi une position. Les positions corrigées à la main sont gardées (option). Annulable.

Conseil : caler sur une portion où la trace suit bien la route. Si le GPS est décalé sur le côté (rue parallèle),
la projection sur la trace donne un décalage faux.

---

## 6. Corriger des positions

`M` (ou *✥ Positions*) active le mode Positions :
- **glisser le marqueur violet** de la photo courante à sa vraie place ;
- photo sans GPS : cliquer sur la carte pour la placer.


![Mode Positions](images/06-positions.webp)
*Mode Positions : marqueur violet de la photo courante déplacé ; les pointillés relient chaque photo à sa position d'origine (petits cercles). Case *Reporter la correction (→)* en haut.*

La position d'origine reste visible (cercle violet et pointillés). Une photo en saut GPS corrigée redevient
utilisable (cap, séquences, export).

**Reporter la correction (→)** (case sur la carte en mode Positions, cochée par défaut) : après avoir déplacé un
point à la main, `→` déplace **de la même façon** la photo suivante, puis la suivante… Pratique pour une série de
photos décalées du même écart : on corrige la première, puis on avance. Le report s'applique aussi aux positions
synchronisées, mais jamais à une photo corrigée à la main. `←`, `Maj+→` et les clics ne reportent rien. Chaque
report affiche un message et s'annule avec `Ctrl+Z`. Décocher la case pour corriger les photos une à une.

### Recaler sur les voies OpenStreetMap

Le recalage est **indépendant du découpage des séquences**. Il s'ouvre par le **menu contextuel** (clic droit, ou
appui long sur un écran tactile) :
- sur une photo de la carte ou de la timeline : *Recaler cette photo*, ou *Recaler toute la séquence* de la photo ;
- sur une sélection (plage tracée sur la timeline, ou en cours avec *Début*) : *Recaler ces N photos* ; si aucune
  de ces photos n'est dans une séquence, le menu propose aussi **Créer une séquence avec ces photos** ;
- sur une séquence de l'onglet *Séquences* : *Recaler sur OpenStreetMap*.

Le recalage s'ouvre dans une **fenêtre flottante par-dessus la carte** : la carte reste visible (aperçu) et
utilisable autour ; la fenêtre se déplace par sa barre de titre et se ferme avec ✕ ou `Échap`.

Dans le panneau, choisir les photos à recaler : **la séquence** de la photo, **la plage de la timeline** (glisser
sur la timeline, ou Maj+clic), ou **des photos choisies** : `D` sur la première photo, avancer avec `→`, puis `F`
sur la dernière (ou les boutons *De cette photo* / *Jusqu'à cette photo*). Tant que la fenêtre de recalage est
ouverte, `D` / `F` choisissent les photos à recaler et ne touchent pas aux séquences ; fenêtre fermée, ils
redeviennent *Début* / *Fin* de séquence. Les photos concernées sont surlignées sur la carte (halo jaune et anneau orange) et sur la timeline. L'application récupère toutes les voies d'OpenStreetMap (rues, pistes cyclables, chemins, sentiers…) autour de la sélection (connexion
Internet nécessaire) et la découpe en tronçons :
- **voie évidente** : cochée d'office (« Rue de la Loge (rue) · 2,8 m en moyenne ») ;
- **plusieurs voies possibles** (piste cyclable le long d'une route, rues parallèles) : à choisir dans la liste ;
  survoler un choix surligne la voie en jaune sur la carte ; « Ne pas recaler ce tronçon » le laisse tel quel ;
- **aucune voie à moins de 15 m** : laissé tel quel.

L'aperçu montre les voies retenues en bleu foncé et le déplacement de chaque photo en pointillés. *Recaler N photos*
place chaque photo sur la voie choisie (position la plus proche) ; les photos placées à la main ne bougent pas
(case à décocher pour les inclure). Une seule opération, annulable avec `Ctrl+Z`.

### Recaler sur la ligne GPX

Avec une trace GPX importée (onglet *Synchro*) : *Recaler des photos sur la ligne GPX…* (onglet *Synchro*), ou clic
droit sur une plage / une séquence → *Recaler … sur la trace GPX…*. Chaque photo de la plage choisie (photos N → M,
une séquence ou toute la sortie) est déplacée sur le point le plus proche de la ligne GPX, **sans tenir compte de
l'heure** (contrairement à la synchro) ; celles à plus de la distance maximale (30 m par défaut) ne bougent pas, les
positions corrigées à la main sont gardées (case à décocher). La fenêtre se déplace par sa barre de titre ; la carte
montre la trace GPX en gris et l'**aperçu** des déplacements en pointillés bleus, avec le nombre de photos déplacées,
le déplacement moyen et maximal, recalculés à chaque réglage. *Recaler N photos* applique : une seule opération,
`Ctrl+Z` l'annule.

### Photos sans position

Photos sans GPS (début de sortie, tunnel, perte du signal) : onglet **Positions et sens** (liste *À
corriger*, groupe *Photos sans position*), un élément par trou.
- Un clic sur un trou va à sa première photo : la carte montre, entourées en rouge et reliées en pointillés, la
  photo d'avant et celle d'après ; en mode Positions (`M`), cliquer sur la carte place la photo.
- *Interpoler entre les voisines* (encadré de l'onglet *Positions et sens*) répartit les photos du trou entre la photo d'avant
  et celle d'après, selon l'heure de prise de vue (*Interpoler tous les trous possibles* dans la fenêtre). Impossible
  en début ou en fin de sortie (il manque un voisin) : les placer à la main ou les exclure.
- Une photo placée **rejoint la séquence de ses voisines** quand la photo d'avant et celle d'après sont dans la
  même séquence. Tout est annulable (`Ctrl+Z`).

La synchronisation (§ 5) place aussi les photos sans GPS qui tombent sur la trace ; les positions interpolées ou
placées à la main ne sont ensuite plus modifiées par une nouvelle synchronisation (option *Garder les positions
corrigées à la main*).

Onglet *Positions et sens* : saisie des coordonnées, *Revenir à la position d'origine* ; sur une plage sélectionnée : décalage (m vers
l'est / le nord) ou déplacement le long du trajet.

---

## 7. Caps et orientation

Deux notions distinctes :

- le **cap** = le **sens de déplacement** (EXIF `GPSImgDirection`). Il est calculé automatiquement vers la photo
  suivante ; Panoramax s'en sert pour placer les flèches de navigation ;
- l'**orientation** = l'angle entre le **centre de l'image** et le sens de déplacement (XMP `PoseHeadingDegrees`).
  Elle vaut 0 quand la caméra regarde vers l'avant ; Panoramax s'en sert pour tourner la photo 360°.

Changer l'un ne change jamais l'autre. L'onglet *Positions et sens* les réunit dans **une seule section**, *Sens de déplacement
et orientation* :
- en tête, **Toute la sortie** (repliée par défaut, accessible même sans photo sélectionnée) : *Source du cap*,
  *Décalage du sens de déplacement*, *Montage de la caméra* ;
- dessous, **cette photo** : *sens de déplacement* (cadran, cap calculé et final) et *orientation de la caméra*, avec
  un petit schéma vu de dessus :
le cap en bleu (depuis le nord), le centre de l'image en orange pointillé (décalé de l'orientation), et une phrase
comme « Centre de l'image à −35° du sens de déplacement (vers la gauche) ». *Remettre à 0°* annule l'orientation de
la photo.

**Source du cap** (onglet *Positions et sens*, *Toute la sortie*, ou *⚙ Réglages*) : *Calculé depuis la trace*, ou *Cap de
l'appareil* (boussole, `GPSImgDirection` enregistré par la caméra ou le smartphone). Au premier import, le cap de
l'appareil est choisi s'il est présent, non nul et variable le long de la sortie ; sinon il est calculé. Les photos
sans cap de l'appareil gardent le cap calculé. `Ctrl+Z` annule le changement.

**Photos plates.** Cap et direction de la caméra se règlent comme en 360° (photo, plage, toute la sortie). À l'export
(et dans les corrections envoyées à Panoramax), le `GPSImgDirection` écrit est la direction de la caméra : cap +
direction de la caméra (180° = caméra vers l'arrière) quand le cap est calculé depuis la trace, cap de l'appareil
tel quel sinon. Aucune balise de panorama (XMP-GPano) n'est écrite, et seuls positions et caps sont envoyés à
Panoramax.

### Vérifier les caps

Flèches sur la carte (zoom ≥ 15). À un arrêt (feu rouge, pause), le cap calculé est la direction d'arrivée à
l'arrêt (sinon celle de départ) : la photo gardée d'un arrêt a donc toujours un cap. Onglet *Positions et sens* : cadran, `[` / `]` (±1°, Maj : ±5°), saisie d'un cap manuel, *Revenir au cap calculé*.
**Décalage du sens de déplacement** (ajouté aux caps calculés) : sur **toute la sortie** (onglet *Positions et sens*, *Sens de déplacement et
orientation* › *Toute la sortie*) ou sur **une série de photos** (sélectionnée sur la timeline, puis clic droit *Décalage du sens de déplacement…*, ou
*Décaler* dans les outils de la plage de l'onglet *Positions et sens*). La valeur remplace le décalage déjà posé sur ces
photos ; 0 le retire. Ce réglage ne dépend pas des séquences, qui ne sont qu'un découpage. Le bloc *Décalage du sens de déplacement* de
*Sens de déplacement et orientation* › *Toute la sortie* a deux modes : **Fixer à N°** (le décalage ajouté au cap calculé devient
exactement N° ; le cap lui-même n'est pas fixé ; 0 retire le décalage) et **Tourner de N°** (N° s'ajoute au décalage actuel), et trois portées :
*Toute la sortie*, *Séquence en cours* (celle de la photo affichée) et *Sélection* (plage de la timeline, grisée sans plage).
Confirmation avec le nombre de photos ; `Ctrl+Z` annule. Sur une plage, aussi
*Fixer* (même cap manuel pour toutes) et *Caps calculés*. Les caps manuels ne sont jamais écrasés ; un cap manuel voisin d'une position corrigée est marqué
« à revoir ».

![Sens de déplacement et orientation d'une photo](images/07-cap.webp)
*Onglet *Positions et sens* : cap calculé (avec son décalage éventuel), orientation de la photo par rapport au sens de déplacement, cap final ; position d'origine et position corrigée (ici par la synchro, 8 m).*

### Caméra sur casque

Le centre de l'image suit la tête, pas le sens de déplacement. Dans la visionneuse, tourner la vue vers l'avant
(la route ou le chemin devant soi), puis *🧭 L'avant est ici* (s'applique à la seule photo affichée, même si une plage est
sélectionnée ; pour une plage : *Tourner de N°* ou *Remettre à 0°*). L'angle de la tête est enregistré comme orientation de la photo ; le cap reste le sens de déplacement, et la photo s'ouvre face à la route (dans
l'application comme sur Panoramax).

### Caméra mal orientée sur le casque, ou à l'envers

Bloc *Montage de la caméra* (onglet *Positions et sens*, *Sens de déplacement et orientation* › *Toute la sortie*) :
mode **Tourner de N°** (l'angle s'ajoute à l'orientation actuelle ; grisé à 0°) ou **Fixer à N°** (chaque photo prend exactement N° ;
N = 0 remet à 0°), portée *Toute la sortie*, *Séquence en cours* (celle de la photo affichée) ou *Sélection* (plage de la
timeline ; grisée sans plage), avec confirmation (nombre de photos, `Ctrl+Z`).
Une série de photos : aussi clic droit *Orientation de la caméra…*, ou outils de la plage de l'onglet *Positions et sens*.

Comme le décalage du cap, l'orientation ne dépend pas des séquences.

L'angle est **ajouté** à l'orientation de chaque photo : les angles de tête déjà fixés sont gardés. 180 = caméra
montée à l'envers. L'angle opposé revient en arrière, `Ctrl+Z` aussi. Vérifier le sens dans la visionneuse après
correction. Le fichier JPEG n'est jamais tourné : seule la balise d'orientation change.

Pour **revenir à l'orientation d'origine (0°)**, bouton **Remettre à 0°** à côté (plage, *Toute la sortie*), ou clic droit
*Remettre l'orientation à 0°…* sur une plage ou une séquence ; ✕ sur la photo seule. Une confirmation est demandée, `Ctrl+Z` annule.

### Points à vérifier avant de publier

Les onglets *Doublons et arrêts*, *Positions et sens* et *Séquences* commencent par la liste **À corriger** de leur
étape : problèmes groupés par type avec leur **cause** et la **correction** à apporter. Un clic sur une photo de la
liste centre la carte dessus et affiche au-dessus de la liste, dans le même onglet, l'encadré décrit plus bas.
Les problèmes sont aussi marqués **en orange en haut de la timeline** :

- **Arrêts** : au moins 3 photos de suite au même endroit (moins de 2 m entre elles : feu rouge, pause). Choisir la
  ou les photos à garder — pas forcément la première : la plus nette, la mieux cadrée — et exclure les autres (`X`) ;
- **Grands écarts** : plus de 25 m entre deux photos qui se suivent (vitesse, photos manquantes, position fausse).
  Un trou laissé par des photos que vous avez exclues n'est pas signalé ;
- **Précision GPS faible** : la caméra indique une position peu précise (DOP > 5) ; vérifier la position sur la carte ;
- **Caps à vérifier** : cap saisi à la main à plus de 90° du cap calculé (erreur de saisie ?). Si c'est le cap
  calculé qui est faux (perte du GPS : la trace ne donne plus la bonne direction), **Ignorer** (dans la liste *À
  corriger* ou l'encadré) : le cap saisi est gardé et n'est plus signalé, tant qu'il ne change pas (`Ctrl+Z` annule).
- **Photos sans cap** (étape *Positions et sens*) : photo positionnée sans cap final, ni calculé ni saisi — pas de
  position utilisable autour (voisines sans position ou en saut GPS), ou caméra immobile sur tout le tronçon. Sans
  cap, Panoramax ne peut pas orienter la photo : corriger les positions voisines (le cap est recalculé), saisir le cap
  à la main (onglet *Positions et sens*), ou exclure.

**Ignorer une alerte, la retrouver.** Arrêts, grands écarts, précision GPS, caps loin du calculé, sauts GPS et photos sans
sens de déplacement peuvent être ignorés : bouton **Ignorer** sur l'alerte, **Ignorer toutes** pour tout le type
(confirmation), ou clic droit sur des photos de la carte / de la frise. Une alerte ignorée ne compte plus dans les étapes
ni dans le Bilan (ligne *Alertes ignorées*). **Afficher les ignorées** (case de la liste ou du Bilan) les montre grisées,
avec **Ne plus ignorer**. Une alerte ignorée est reconnue par son type et ses photos : si les photos ou leur nombre
changent, elle réapparaît. Dans le Bilan, les messages de lecture des photos et l'intervalle irrégulier se *masquent* de
même. **Non ignorables** : photos sans position (Panoramax refuse une photo sans GPS : les placer ou les exclure) et
photos non classées (ni exportées ni publiées : les classer ou les exclure). `Ctrl+Z` annule, l'*Historique* le journalise.

Les valeurs ci-dessus sont celles par défaut : elles se règlent pour chaque projet dans **⚙ Réglages**, section
*Points à vérifier* (nombre de photos et distance d'un arrêt, grand écart, DOP, écart de cap).

Les photos concernées sont alors sélectionnées et l'onglet de l'étape affiche en haut un encadré
**« À corriger »** : quel est le problème, comment le corriger, et les boutons utiles (*Corriger la position (M)*,
*Interpoler entre les voisines*, *Revenir au cap calculé*, *Comparer les photos*, *Créer une séquence*, *Exclure*),
plus *Suivant (N)*. L'encadré disparaît quand on quitte ces photos ou avec ✕. **Rien n'est modifié
automatiquement** ; `N` / `Maj+N` passent au point suivant / précédent (avec aussi les sauts GPS, les photos sans
position et les photos non classées). Pour un arrêt, la carte liste d'abord ses photos (avec 3 voisines de chaque côté : heure, distance depuis la
précédente) : *Début* / *Fin* ◀ ▶, *+ Ajouter* ou *− Retirer* ajustent les photos de l'arrêt, toujours contiguës et
sélectionnées sur la carte et la timeline ; un clic sur une ligne montre la photo. **Comparer ces n photos**
affiche ensuite ses photos côte à côte ; un clic sur une vignette l'ouvre dans une visionneuse 360° (la direction
regardée est gardée d'une photo à l'autre, pour comparer le même détail) : cocher celles à garder (*Tout désélectionner* pour partir de zéro, *Tout garder* pour tout recocher ; aucune cochée : toutes sont exclues), puis *Exclure n photos*
(une seule opération, `Ctrl+Z` l'annule) ; la liste se met à jour après chaque correction. `N` ouvre l'onglet de l'étape du point atteint.

---

## 8. Exporter

Onglet **Export** :

1. **Dossier de destination** (*Parcourir…*), prérempli avec celui du dernier export. Avec Docker : sous
   `/exports` pour une copie.
2. **Mode** :
   - *Copier dans un dossier par séquence* (par défaut) : copies, photos sources intactes ;
   - *Déplacer les photos sources…* : les photos sont déplacées et renommées dans un dossier par séquence, EXIF
     modifiés ;
   - *Modifier les EXIF des photos sources sur place* : les fichiers ne bougent pas.

   Les deux derniers modes demandent confirmation. Avant toute modification, les valeurs d'origine des balises sont
   sauvegardées dans le projet : **Restaurer les photos sources** les remet, et ramène les fichiers à leur
   emplacement et à leur nom d'origine.
3. **Séquences à exporter** : sont cochées par défaut celles jamais exportées ou modifiées depuis leur dernier
   export. *Tout cocher* pour tout réexporter ; quand tout est coché, le bouton devient *Tout décocher*.
4. Options : *Compatibilité Panoramax* (cochée : un cap arrondi à 0° est écrit 0,6°, car Panoramax prend 0 pour
   « absent » et le recalculerait), *Exclure les photos en saut GPS non corrigées* (cochée : leur position est
   fausse), *Corriger l'heure de prise de vue* (proposée et cochée si l'horloge de l'appareil est décalée de façon
   constante : l'export écrit `DateTimeOriginal` et `OffsetTimeOriginal` sans le décalage ; la valeur d'origine est
   sauvegardée et rétablie par la restauration des sources).
5. *Exporter*. La tâche s'affiche en bas de l'écran.

**Nadir** (si réglé dans ⚙ Réglages) : en mode *Copier*, chaque copie reçoit le floutage ou le logo ; seule une bande
en bas de l'image est réencodée (mêmes réglages de compression), le reste et les métadonnées restent identiques à
l'original. Jamais en modes *Déplacer* / *Sur place* (l'onglet le rappelle). Si le nadir échoue pour une photo, elle
est copiée sans, et l'historique des exports la signale (*Nadir non appliqué sur N photo(s)*).


![Onglet Export](images/08-export.webp)
*Onglet *Export* : mode, dossier, séquences (la séquence 1, déjà exportée et inchangée, est décochée) et options ; la publication est dans l'onglet *Envoi*.*

Résultat : un dossier par séquence, `<nom du projet>_1`, `_2`… dans l'ordre de la sortie, avec les photos renommées
`0001_GSAC….JPG`, `0002_…`. Chaque photo reçoit :
- la position corrigée (si elle l'a été), le cap (`GPSImgDirection`), la vitesse ;
- l'orientation si elle a été fixée ou corrigée (avec un tangage / roulis de 0,01°, invisible, sans quoi Panoramax
  ignore l'orientation).

Exporter à nouveau dans le même dossier remplace l'export précédent du même projet ; un dossier non vide qui ne
vient pas de l'application est refusé (pour ne rien écraser). Aucune recompression : l'image elle-même n'est
jamais modifiée. Chaque fichier est relu après écriture et les écarts
sont signalés. Chaque dossier contient aussi `photos.csv`, un **rapport pour vous** (fichier source, position et son
origine, cap et son origine, orientation) : Panoramax n'en a pas besoin.

**Réexporter** : toute modification d'une séquence (photos, positions, caps, orientation, nom) la marque
*à réexporter* (onglets *Séquences* et *Export*). *⟳ Réexporter* (onglet *Séquences*) relance l'export de cette
seule séquence avec le dossier, le mode et les options de son dernier export.

**Photos exclues** : onglet *Export*, elles peuvent être déplacées dans un dossier `_exclues` (rien n'est supprimé ;
*Restaurer les photos sources* les remet).

---

## 9. Publier sur Panoramax

### Depuis l'application (onglet *Envoi*)

La publication se fait une fois la séquence exportée (*à exporter d'abord* sinon) : section **Publier sur Panoramax**
sous la liste des séquences pour la connexion et les options, puis bouton **⇪ Publier** sur la ligne de la séquence, ou **⇪ Publier les n séquences
exportées non publiées** pour toutes à la fois.

1. **Instance** : adresse de l'instance Panoramax (par défaut `https://panoramax.openstreetmap.fr` ; IGN ou autre
   possible), puis *Changer*.
2. **Se connecter** : l'application affiche un lien *valider la connexion* ; l'ouvrir, se connecter sur le site de
   l'instance avec son compte habituel, puis revenir et cliquer *J'ai validé, vérifier* : « ✓ Connecté … en tant que
   … ». Aucun mot de passe n'est saisi dans l'application ; l'accès obtenu reste sur votre machine (dans le dossier
   des projets, lisible par vous seul) et n'est jamais affiché. *Se déconnecter* l'efface.
3. Choisir la **visibilité** (*Tout le monde*, ou *Moi seulement* pour un essai, modifiable ensuite sur Panoramax).
4. **Attributs de la séquence** (facultatifs, « sémantique » Panoramax) : le **mode de déplacement** (*À pied*,
   *Vélo*, *Voiture* — attribut `transport`, comme sur le site de Panoramax —, ou *Autre / non précisé* : pas
   d'attribut), et d'autres attributs libres, un par ligne au format `clé=valeur` (ex. `hashtag=gravel`). Ils sont
   copiés sur la séquence Panoramax et reproposés au prochain envoi.
5. Sur la ligne d'une séquence exportée : **⇪ Publier** (*Reprendre l'envoi* s'il a été interrompu, *Republier* si
   elle est déjà en ligne : cela crée une nouvelle séquence Panoramax), puis confirmer.
   Pour en publier plusieurs d'un coup : **⇪ Publier les n séquences exportées non publiées** (section *Publier sur
   Panoramax*) — une seule confirmation, qui liste les séquences, l'instance, la visibilité et les attributs ; elles
   sont envoyées l'une après l'autre (reprise des envois interrompus comprise).

Chaque séquence est envoyée depuis le dossier de son dernier export, comme **une seule séquence Panoramax** (ni
redécoupée, ni dédoublonnée). Une séquence modifiée depuis son export est d'abord réexportée. L'avancement s'affiche
en bas de l'écran ; après l'envoi, Panoramax traite les photos (floutage) : la publication est terminée quand la
séquence est prête. Les coupures passagères (délai dépassé, instance surchargée) sont réessayées automatiquement ; si des fichiers
restent non envoyés, relancer la publication reprend où elle s'était arrêtée, sans renvoyer les fichiers reçus.

Ensuite, onglets *Séquences*, *Export* et *Envoi* : badge *publiée sur Panoramax* et lien *voir* (ouvre la première photo
sur le site de l'instance) ; *modifiée depuis la publication* si la séquence a changé depuis (corrections à
envoyer : voir ci-dessous).

### Corriger une séquence déjà publiée

Après publication, on peut encore corriger ici positions, caps et orientation (caméra mal réglée sur le casque…)
et **envoyer seulement les différences**, sans republier :

1. Onglet *Séquences*, sur la séquence : **Comparer avec Panoramax**. Résumé : « À envoyer : 111 photo(s) —
   2 position(s), 111 cap(s), 111 orientation(s) », photos exclues depuis, photos ajoutées depuis.
2. **Envoyer les corrections**, puis confirmer. Les photos exclues depuis la publication peuvent aussi être
   supprimées de Panoramax (case à cocher, définitif).
3. **Remettre les valeurs d'avant** renvoie les valeurs qu'avait Panoramax avant le dernier envoi (les photos
   supprimées ne reviennent pas).

Une orientation voulue à 0° est envoyée comme 0,01° : la visionneuse Panoramax ignore un lacet nul et retombe sur
l'orientation du fichier ; 0,01° sur l'instance compte comme 0 (pas de renvoi). Une photo à 0° sur l'instance dont le fichier a une autre orientation est aussi corrigée.

Cette comparaison existe pour les séquences publiées **par l'application**. Pour des séquences déjà en ligne
(publiées autrement, ou anciennes), créer un **projet Panoramax** (ci-dessous).

### Projet Panoramax : corriger des séquences déjà en ligne

Un projet à part, sans photo sur le disque : les photos restent sur Panoramax et sont affichées depuis l'instance.

1. Page d'accueil : **Corriger des séquences déjà publiées sur Panoramax…**. Se connecter si besoin (même lien de
   validation que pour publier), cocher ses séquences dans la liste (titre, nombre de photos, date ; filtre par
   titre), ou coller l'adresse de séquences, puis **Créer le projet Panoramax**. Les photos sont chargées
   (positions, caps, orientation tels que sur Panoramax), puis leurs miniatures. La visionneuse affiche les
   photos comme Panoramax : orientation (lacet) et redressement de l'horizon (tangage, roulis) compris.
2. Corriger avec les outils habituels : positions (glisser, report →, synchro, recalage OSM, photos sans
   position), caps (le cap de départ est celui de Panoramax, marqué *Panoramax* ; *Revenir au cap calculé* le
   recalcule depuis la trace), orientation (*L'avant est ici*, *Tourner de N°*), exclusion (`X`).
3. Onglet **Envoi** (pas d'onglet *Export*) : pour chaque séquence, *Comparer avec Panoramax*, *Envoyer les
   corrections* (seules les photos modifiées), *Remettre les valeurs d'avant*. Les photos exclues peuvent être
   supprimées de Panoramax (sur demande).

Dans un projet Panoramax, le découpage des séquences ne change pas (pas de *Début* / *Fin*, *Couper*, fusion…), et
il n'y a ni import de photos du disque, ni export. Le projet porte le badge *Panoramax* dans la liste.

Limites (celles de Panoramax) : les corrections sont enregistrées par l'instance (affichage, carte, données servies)
mais pas dans le fichier d'origine stocké sur Panoramax ; on ne peut ni ajouter de photos à une séquence publiée,
ni la couper ou la fusionner : il faut alors la republier.

### Avec d'autres outils

Envoyer chaque dossier exporté comme **une seule séquence**, sans que le serveur la redécoupe ni la dédoublonne :

- interface web de Panoramax : envoyer le contenu d'un dossier à la fois ;
- [CLI Panoramax](https://gitlab.com/panoramax/clients/cli) : commande `upload` avec `--no-split` et
  `--duplicates-checks disabled`.

Après publication, ne pas utiliser l'onglet « Régler l'orientation » de Panoramax sur ces séquences : il remplace le
cap de chaque photo par « direction de la trace + un angle fixe », et efface les caps et orientations préparés ici.
Si une séquence publiée est mal orientée, la corriger ici, réexporter et republier. Pour des photos déjà publiées sans
l'orientation lisible par Panoramax, l'outil [pan360-fixexif](https://github.com/qhess34/pan360-fixexif) corrige les
fichiers.

---

## 10. Raccourcis clavier

`?` affiche cette liste dans l'application. Les raccourcis ne fonctionnent pas quand un champ de saisie a le focus
(cliquer à côté).


![Aide des raccourcis](images/11-raccourcis.webp)
*Aide affichée par `?`.*

| Touche | Action |
|---|---|
| `←` / `→` | Photo précédente / suivante (Maj : par 10) ; les photos exclues sont sautées |
| `Début` / `Fin` | Première / dernière photo |
| `Page ↑` / `Page ↓` | Séquence précédente / suivante |
| `D` | Début de séquence sur la photo courante |
| `F` | Fin de séquence : crée la séquence ; la photo suivante devient le début de la suivante |
| `C` | Couper la séquence avant la photo courante |
| `X` / `Suppr` | Exclure la photo et passer à la suivante (plage sélectionnée : toute la plage, après confirmation) |
| `Maj+X` | Réintégrer la photo courante |
| `Échap` | Effacer la plage / le début en cours |
| `[` / `]` | Cap −1° / +1° (Maj : 5°) |
| `N` / `Maj+N` | Point suivant / précédent à vérifier (photos concernées sélectionnées) |
| `M` | Mode Positions |
| `1` … `7` | Onglets : les étapes dans l'ordre |
| `Ctrl+Z` / `Ctrl+Y` | Annuler / rétablir |
| `?` | Aide |

---

## 11. Questions fréquentes

**Mes photos n'ont pas de GPS.** Ouvrir l'onglet *Import*, section *Lecture des photos* : la raison est indiquée. Si le
fichier ne contient aucune balise GPS, copiez les photos directement depuis la carte SD (certains logiciels ou
messageries les retirent). Sinon, importez une trace GPX dans l'onglet *Synchro* et saisissez le décalage horaire.

**J'ai exclu des centaines de photos sans le vouloir.** `Ctrl+Z` les réintègre d'un coup (une exclusion de plage
est une seule opération). C'est arrivé avec une plage sélectionnée sans le vouloir sur la timeline ; une
confirmation est désormais demandée.

**Mes photos d'origine sont-elles modifiées ?** Non en mode *Copier*. En modes *Déplacer* et *Sur place*, oui, mais
les valeurs d'origine sont sauvegardées et *Restaurer les photos sources* les remet.

**Les EXIF exportés sont-ils vraiment corrigés ?** Oui : chaque fichier est relu après écriture. Pour vérifier
vous-même :
`exiftool -n -GPSLatitude -GPSLongitude -GPSImgDirection -XMP-GPano:PoseHeadingDegrees fichier.jpg`.

**À quoi sert `photos.csv` ?** C'est un rapport lisible (d'où vient chaque photo, ce qui a été corrigé). Il n'est
pas nécessaire à Panoramax.

**Sur Panoramax, les flèches d'une séquence sont mal orientées alors que tout va bien dans l'application.**
Vérifier que la séquence a été publiée depuis un export récent (les premiers exports n'écrivaient pas l'orientation
comme Panoramax l'attend). Sinon, comparer pour une photo les valeurs `exiftool` ci-dessus avec celles affichées par
Panoramax.

**La surcouche Panoramax n'affiche rien.** Zoomer (séquences à partir du zoom 7, photos à partir du zoom 15) ;
vérifier la source dans **⚙ Réglages** (§ 3).

**Une nouvelle fonction annoncée n'apparaît pas.** Avec Docker : `git pull && docker compose up -d --build`, puis
recharger la page.

**La flèche `→` ne change pas de photo.** Un champ de saisie a le focus : cliquer sur la carte ou à côté.

**« [Violation] 'requestAnimationFrame' handler took … ms » dans la console du navigateur.** Simple avertissement
de performance de Chrome (dessin de la carte), sans conséquence.
