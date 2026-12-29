# GTO Trainer

Site statique pour étudier le poker avec CFR : heads-up, 6-max et 9-max, en darija, français et anglais. En mode darija, l'interface reste en anglais et seules les explications sont en darija (écriture arabe, de droite à gauche).

- **Drill** : une situation, votre réponse, puis l'EV de chaque action et l'explication.
- **Charts** : toutes les ranges, main par main.
- **CFR live** : l'algorithme qui apprend le push/fold, itération par itération.

## Lancer

Ouvrir `index.html`, ou servir le dossier : `python -m http.server 8000`.
Pour publier, déposer le dossier tel quel sur GitHub Pages, Vercel ou Netlify. Il n'y a rien à compiler.

## Recalculer les données

```
pip install numpy eval7
cd solver
python equity.py 150000   # équités préflop 169x169
python pushfold.py        # push/fold 2, 6 et 9 joueurs
python preflop.py         # modèle préflop 100bb et 40bb
```

## Design

Tout est dans `css/style.css` : les couleurs sont les variables en haut du fichier, chacune sous la forme `light-dark(clair, sombre)`. Le site suit le thème du système, et le bouton soleil/lune permet d'en changer. Les polices Gabarito, Atkinson Hyperlegible Next et Readex Pro (arabe) viennent de Google Fonts ; hors ligne, le site utilise une police système.

## Limites

- Push/fold 6-max et 9-max : un seul call possible, tapis égaux, pas d'ICM.
- Préflop 100bb et 40bb : modèle approché. L'après-flop est estimé avec des constantes réglées à la main (`GAMES`, `playability` et `realize` dans `solver/preflop.py`).
- River : résolue en direct dans le navigateur (`js/river.js`), avec flop et turn supposés checkés.
- Turn : résolue en direct avec toutes les rivers (`js/turn.js`, dans un Web Worker), avec flop supposé checké. Une seule taille de mise à la river (75 %).
- Flop : non couvert.
