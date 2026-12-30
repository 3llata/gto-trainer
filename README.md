# GTO Trainer

Site statique pour étudier le poker avec CFR : heads-up, 3-max, 6-max et 9-max, en darija, français et anglais. En mode darija, les boutons et les titres restent en anglais ; les questions et les explications sont en darija (écriture arabe, de droite à gauche).

- **Menu** : à l'ouverture, choix du format, de la position, du type, du tapis, de la difficulté, du nombre de mains et du temps par décision. En fin de session, un résumé montre les erreurs les plus chères.
- **Drill** : une situation, votre réponse, puis l'EV de chaque action et l'explication.
- **Stats** : les leaks, c'est-à-dire les spots où l'on perd le plus d'EV, avec un bouton pour les travailler. L'historique reste dans le navigateur.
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
python pushfold.py        # push/fold 2, 3, 6 et 9 joueurs (python pushfold.py 3 : un seul format)
python preflop.py         # modèle préflop 100bb, 40bb et Spin & Go 25bb
pip install numba
python flop.py 40         # flops : 40 boards par format, en gardant ceux déjà résolus
```

Le flop est trop lourd pour un navigateur (plusieurs Go de regrets). `flop.py` le résout sur l'ordinateur et écrit un petit fichier par board dans `data/flop/`, donc aucun serveur n'est nécessaire. Pour ajouter des boards, relancer avec un nombre plus grand.

## Design

Tout est dans `css/style.css` : les couleurs sont les variables en haut du fichier, chacune sous la forme `light-dark(clair, sombre)`. Le site suit le thème du système, et le bouton soleil/lune permet d'en changer. Les polices Gabarito, Atkinson Hyperlegible Next et Readex Pro (arabe) viennent de Google Fonts ; hors ligne, le site utilise une police système.

## Table et cartes

La table et les jetons sont des images rendues une seule fois en 3D par `art/table.html` (three.js) : `python art/render.py <chemin de msedge ou chrome>` les recrée dans `img/` et affiche les nombres de caméra à copier dans `CAMS` (`js/room.js`). Cartes, noms et mises sont du HTML posé dessus avec la même caméra, donc le site reste léger. Deux jeux de cartes au choix du joueur, « vert et or » et « casino classique », définis dans `css/room.css`.

## Limites

- Push/fold 3-max, 6-max et 9-max : un seul call possible, tapis égaux, pas d'ICM.
- Préflop 100bb, 40bb et 25bb : modèle approché. L'après-flop est estimé avec des constantes réglées à la main (`GAMES`, `playability` et `realize` dans `solver/preflop.py`).
- River : résolue en direct dans le navigateur (`js/river.js`), avec flop et turn supposés checkés.
- Turn : résolue en direct avec toutes les rivers (`js/turn.js`, dans un Web Worker), avec flop supposé checké. Une seule taille de mise à la river (75 %).
- Flop : résolu à l'avance (`solver/flop.py`) avec toutes les turns et rivers, à 0,25 % du pot du GTO de cet arbre. Tailles : 33 % et 75 % au flop, 75 % ensuite, relance 3x au flop et à la turn, pas de relance à la river, pas de rake après le flop.
- Pas de stacks inégaux ni de limp.
