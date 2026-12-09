# tt-render

Transforme un storyboard JSON en vidéo MP4 verticale (1080x1920, 30 images/s, piste audio silencieuse).

## Fonctionnement

1. Le workflow n8n envoie un fichier `jobs/<id>.json` dans ce dépôt.
2. GitHub Actions (`.github/workflows/render.yml`) rend la vidéo et la dépose dans `videos/<id>.mp4`.
3. En cas d'échec, le motif est déposé dans `videos/<id>.error.txt`.
4. Le workflow n8n envoie ensuite la vidéo à Buffer.

Aucun code écrit par l'IA n'est exécuté : le moteur (`index.html`) est fixe, seul le texte du storyboard change. La page de rendu n'a pas accès au réseau.

## Mise en place (une seule fois)

1. Créer un dépôt **public** sur GitHub (par exemple `prevencia-tt-render`) et y déposer tous ces fichiers, branche `main`.
   Le dépôt doit être public : Buffer télécharge la vidéo depuis un lien direct sans connexion.
2. Dépôt > Settings > Actions > General > Workflow permissions : choisir **Read and write permissions**.
3. GitHub > Settings > Developer settings > Fine-grained tokens : créer un jeton limité à ce seul dépôt, avec la permission **Contents : Read and write**.
4. Dans n8n, créer un identifiant « Header Auth » nommé `GitHub token` : nom `Authorization`, valeur `Bearer <le jeton>`.
5. Dans n8n, créer un identifiant Anthropic avec la clé API (et fixer une limite de dépense dans la console Anthropic).

## Test local

```
npm install
npx playwright install chromium
node render.mjs sample.json sample.mp4
```

## Format du storyboard

```json
{ "scenes": [
  { "dur": 4.5, "bg": "night", "pose": "think", "caption": "Texte affiché", "emphasis": ["mot"], "card": { "label": "proprio/depot", "stars": 1234 } }
] }
```

- 3 à 14 scènes, 2 à 9 secondes chacune, 60 secondes au maximum.
- `bg` : night, dawn, sky, mint, dusk. `pose` : idle, point, shrug, celebrate, think.
- `card` est facultatif et affiche le nom du dépôt et son nombre d'étoiles.
