# GNM Miroir — prototype

Tête 3D GNM (Google), stylisée façon illustration (stylize.js : cheveux à banane, barbe, moustache, lunettes rondes, contour noir, aplats crème/bleu nuit sur fond orange), animée en temps réel par la webcam (PC) ou la caméra
avant/arrière (téléphone). Tout tourne dans le navigateur, rien n'est envoyé à un serveur.

- `index.html` / `app.js` : la page (three.js + MediaPipe Face Landmarker).
- `avatar2d.js` + `head.png` : l'avatar 2D (tête du portfolio ; pupilles, bouche, barbichette et sourcils effacés et redessinés en SVG). `tools/build_head.py kz-head.png head-portfolio.png head.png parts.json` regénère l'image et les tracés.
- `GNMModel.js`, `FaceFit.js`, `FaceCorrespondence.js`, `FaceTracking.js` :
  repris tels quels de github.com/google/xrblocks (samples/avatar_lab/gnm), Apache-2.0
  (voir LICENSE-xrblocks).
- Le modèle (~38 Mo) est chargé depuis github.com/xrblocks/assets-gnm via rawcdn.githack.com.

## Lancer
La caméra exige HTTPS (ou localhost) :

    python3 -m http.server 8080   # puis http://localhost:8080

Pour le téléphone : publier le dossier sur GitHub Pages (ou Netlify, Vercel…), qui sert en HTTPS.

## Utilisation
1. « Démarrer la caméra » (autoriser l'accès).
2. Visage neutre face caméra → « Capturer mon visage » : la forme de la tête s'adapte à toi.
3. Bouge, parle, cligne des yeux : la tête suit (pose, expression, regard).
4. « Changer de caméra » : bascule avant/arrière sur mobile.
5. « Photo… » : ajuste la tête sur une photo.
