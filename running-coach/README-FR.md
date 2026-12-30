# Running Coach : widget iPhone pour Scriptable

Un tableau de bord course à pied sur ton écran d'accueil, en trois tailles : prochaine séance, dernière course, allures, historique, objectifs de la semaine et conseils.

![Aperçu avec données fictives](docs/apercu-exemple.png)

*Rendu simulé sur ordinateur à partir du vrai script, avec des données fictives. Les polices et espacements peuvent différer un peu sur l'iPhone.*

## Les fichiers

| Fichier | Rôle |
|---|---|
| `RunningCoach.js` | Le widget et son aperçu dans l'app |
| `RunningCoach-Entry.js` | Ajouter, modifier, supprimer et importer des séances |
| `RunningCoach-Settings.js` | Initialisation, réglages, sauvegarde |
| `RunningCoach-Core.js` | Module commun, **indispensable** aux trois autres (ne se lance pas) |
| `sample-workouts.json` | Dix séances fictives (facultatif) |

## Installation

### 1. Importer les scripts dans Scriptable

Installe [Scriptable](https://apps.apple.com/app/id1405459188) depuis l'App Store (gratuit) et ouvre l'app une fois.

**Méthode A : iCloud Drive (la plus simple)**

1. Télécharge les quatre fichiers `.js` sur l'iPhone.
2. Ouvre **Fichiers** › **iCloud Drive** › dossier **Scriptable**.
3. Déplace-y les quatre fichiers. Ils apparaissent dans Scriptable.

**Méthode B : copier-coller (sans iCloud)**

1. Dans Scriptable, touche **+**.
2. Colle le contenu complet d'un fichier.
3. Touche le nom du script en haut et renomme-le **exactement** comme le fichier, sans `.js` : `RunningCoach-Core`, `RunningCoach`, `RunningCoach-Entry`, `RunningCoach-Settings`.
4. Recommence pour les trois autres.

> Les noms comptent : majuscules, tiret, pas d'espace ni de « 2 » à la fin.

### 2. Lancer l'initialisation

1. Dans Scriptable, touche **RunningCoach-Settings**.
2. Choisis **Commencer sans exemple**, ou **Charger les exemples** pour voir tout de suite le rendu.
3. Renseigne ton **temps récent sur 5 km** : il sert à calculer tes allures. Laisse vide si tu ne le connais pas.
4. Touche **Enregistrer**, puis **Retour**.

Pour vérifier, lance **RunningCoach** › **Aperçu grand**.

### 3. Ajouter le widget à l'écran d'accueil

1. Appuie longuement sur une zone vide de l'écran d'accueil.
2. Touche **Modifier** (ou **+**) en haut à gauche, puis **Ajouter un widget**.
3. Cherche **Scriptable**.

### 4. Choisir la taille

Fais glisser jusqu'à la bonne taille, puis touche **Ajouter le widget**.

| Taille | Contenu |
|---|---|
| Petit | Prochaine séance, distance, allure |
| Moyen | Dernière course, allure, VO2 max, semaine, prochaine séance |
| Grand | Tableau de bord complet, historique et conseils |

### 5. Sélectionner le script

1. Appuie longuement sur le widget, puis **Modifier le widget**.
2. Dans **Script**, choisis **RunningCoach**.
3. Touche à côté pour fermer.

### 6. Saisir et modifier tes séances

- **Ajouter** : touche le petit widget, ou la carte « Prochaine séance » des deux autres. Tu peux aussi lancer **RunningCoach-Entry**.
- **Durée** : `25:10` ou `25,10` veut dire 25 min 10 s. `1:02:03` veut dire 1 h 2 min 3 s.
- **Modifier ou supprimer** : touche la carte « Historique » du grand widget, puis la séance.
- **Type « Course / test »** : à utiliser pour un 5 km couru à fond. Il devient ta référence de forme.

iOS décide du moment où un widget se met à jour. Après une saisie, compte de quelques minutes à quelques heures. L'aperçu dans l'app est toujours à jour.

## D'où vient chaque donnée ?

| Badge | Signification |
|---|---|
| Vert **GARMIN** | Mesure importée de Garmin Connect |
| **GARMIN MODIFIÉ** | Import dont tu as corrigé une mesure |
| Contour gris **MANUEL** | Valeur que tu as saisie |
| Ambre **EXEMPLE / DÉMO** | Donnée fictive |
| **réf.** | Valeur déclarée dans les réglages (par exemple VO2 max 55) |

Dans l'historique du grand widget, un point de la même couleur indique la source. Les exemples ne comptent plus dès ta première vraie séance.

## Comment le coach décide

- **Allure cible** : tes temps visés divisés par la distance (24 à 25 min sur 5 km = 4:48 à 5:00/km).
- **Fractionné** : 6 × 400 m, 8 × 400 m, 5 × 800 m, 4 × 1000 m, 5 × 1000 m, puis 3 × 1600 m. Tu avances d'un cran par séance, sauf si l'allure des répétitions dépasse ta cible de plus de 8 s/km.
- **Endurance** : ton allure de référence sur 5 km + 60 à 100 s/km. La distance monte d'environ 10 %, d'1 km au plus, jusqu'à 12 km.
- **Séance allégée** : après 10 jours sans courir, un ressenti de 9 ou 10 (ou deux fois 8), ou une charge sur 7 jours supérieure de 40 % à ta moyenne.
- **Forme** : ton meilleur « Course / test » des 120 derniers jours, sinon le temps déclaré. Si la distance diffère de l'objectif, le temps est estimé (formule de Riegel).

Ce sont des règles générales d'entraînement, pas un avis médical. En cas de douleur ou de gêne inhabituelle, arrête et consulte.

## Récupérer tes données Garmin

Il n'y a **pas de synchronisation automatique**. Trois possibilités :

1. **Saisie manuelle.** Toujours disponible.
2. **Fichier CSV.** Dans Garmin Connect **web**, ouvre la liste des activités et choisis **Export CSV**. Mets le fichier dans l'app Fichiers, puis **RunningCoach-Entry** › **Importer un CSV Garmin**. Un aperçu te permet de vérifier avant d'enregistrer. Réimporter le même fichier ne crée pas de doublon.
3. **API personnelle Garmin (expérimental).** Garmin propose une API officielle, en lecture seule, pour ses propres données. Crée une clé sur la page *Personal API Key* de Garmin Connect web, enregistre-la dans **RunningCoach-Settings** › **Clé API Garmin**, puis lance l'import depuis **RunningCoach-Entry**.

L'option 3 n'a **pas été testée avec un vrai compte**. L'adresse et l'authentification viennent des documents Garmin, mais le nom des champs de la réponse n'a pas pu être vérifié. Le script refuse donc tout ce qu'il ne reconnaît pas. Si l'import échoue, utilise le CSV.

Sources : [FAQ Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-faq/), [client officiel Garmin](https://github.com/garmin/connect-personal-api-python).

Une séance saisie à la main puis importée est fusionnée : les mesures Garmin remplacent les tiennes, ton ressenti et tes notes restent.

## Tes données

- Elles restent sur l'iPhone, dans le stockage local de Scriptable, en JSON. Une copie de secours est gardée à chaque enregistrement.
- **Supprimer Scriptable efface tout.** Pense à **RunningCoach-Settings** › **Exporter une sauvegarde**.
- La clé Garmin est dans le trousseau iOS. Elle ne figure ni dans les fichiers ni dans les sauvegardes.

## En cas de problème

| Symptôme | Solution |
|---|---|
| « Module RunningCoach-Core manquant » | Vérifie le nom exact du script. S'il est dans iCloud, ouvre-le une fois pour le télécharger. |
| « Select script in widget configurator » | Refais l'étape 5. |
| Le widget n'est pas à jour | Attends, ou retire-le et ajoute-le à nouveau. |
| « Colonnes introuvables » | Utilise l'export de la **liste** d'activités, pas celui d'une seule activité. |
| « Données restaurées depuis la sauvegarde » | Un fichier était abîmé. Vérifie ta dernière séance. |

## Pour les développeurs

```sh
node --test tests/run.js   # logique, parcours de saisie et widgets, sur un faux Scriptable strict
node tests/render.js       # régénère les aperçus et détecte les textes tronqués (nécessite Playwright)
```

Pour ajouter une source de données : déclare-la dans `SOURCES`, convertis ses activités avec `validateRun`, puis passe-les à `mergeRuns` (tout est dans `RunningCoach-Core.js`).
