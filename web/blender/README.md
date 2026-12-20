# Atelier 3D Orbital AI

Voir la [revue des assemblages](ASSEMBLAGE.md) pour les interfaces, la séquence de montage et les contrôles géométriques.

Depuis Ubuntu ou WSL, dans `web/`, utiliser Node 22.12+ ou 24, npm et uv.

```bash
npm ci
npm run 3d:setup         # installe Python 3.13 et bpy 5.2.6 dans un environnement local
npm run 3d:build -- all  # génère les 10 pièces, chacune en deux niveaux de détail
npm run 3d               # http://localhost:5183
```

Le serveur de l’atelier fonctionne aussi sans Blender pour examiner les GLB existants. Le serveur classique `npm run dev` et le site déployé utilisent uniquement les fichiers de `public/models/`.

## Explorer les 45 vues

Le premier menu contient 10 modèles Blender et 35 vues générées à partir des composants Three.js du projet. Les assemblages utilisent un exemple de satellite de 100 kW et une station à un module de calcul. Les liens **Satellite** et **Station** ouvrent les configurateurs complets.

Sur 39 vues, le lien **Référence** ouvre la photo ou la fiche technique qui a guidé le dessin. Survoler le lien pour lire les détails retenus. Les sources sont regroupées dans `src/studioReferences.ts` et ne sont chargées qu’au clic. Les pièces gardent les dimensions et les interfaces du simulateur. Les vues de l’astronaute, du terminal optique et des baies GPU restent inchangées.

- [Panneau solaire](http://localhost:5183/?part=solar) — régler la longueur et la largeur, puis sélectionner les cellules, le dos, un mât ou le tambour.
- [Poutre carbone](http://localhost:5183/?part=cfrp_3m) et [poutre aluminium](http://localhost:5183/?part=iss_its) — changer le nombre de travées ou le diamètre des longerons. Le second menu donne accès aux longerons, diagonales, traverses et nœuds.
- [Radiateur](http://localhost:5183/?part=radiator), [baie](http://localhost:5183/?part=rack), [satellite](http://localhost:5183/?part=satellite) et [station](http://localhost:5183/?part=station) — double-cliquer sur un maillage pour l’isoler. Pour les ensembles répétés, choisir un exemplaire (0 pour tous). Le menu supplémentaire sépare les éléments géométriquement disjoints. Échap réaffiche l’ensemble.

**Montage** anime le satellite et la station. Pour voir la glissière de la baie, lancer **Tiroir**. Pour examiner les axes du [terminal laser](http://localhost:5183/?part=laser), lancer **Pointage**. Le curseur permet de suspendre la lecture et de choisir une position. Isoler une pièce rétablit la pose finale. La démonstration de pointage dans l’atelier balaie deux axes. Dans Station, la direction dépend des voisins de la constellation.

**Exporter GLB** enregistre la sélection visible, centrée, à l’échelle réelle, dans la pose affichée. Le fichier contient une image 3D fixe de cette étape. Dans Blender, passer par Fichier → Importer → glTF 2.0. Les détails peints dans une texture et les éléments soudés ne disposent pas nécessairement d’une géométrie indépendante.

Les paramètres d’inspection restent locaux à la vue. Pour changer le modèle généré dans le simulateur, modifier le composant correspondant dans `src/components/hardware/parts.tsx`, `Satellite.tsx` ou `src/assembly/Station3D.tsx`. Les fichiers Blender exportés de ces vues servent à la retouche hors ligne. La procédure de réimportation ci-dessous concerne les dix modèles du groupe **Modèles Blender**.

Pour tester les 45 vues, lancer `node e2e/studio.mjs` pendant que le serveur fonctionne, avec Playwright et Chromium installés. Le test vérifie aussi l’isolation, les dimensions du panneau et les téléchargements GLB.

## Première retouche du propulseur Hall

1. Dans l’atelier, sélectionner **Propulseur Hall**. Examiner la référence, puis le fil de fer. Exporter une capture PNG pour garder le cadrage.
2. Modifier la fonction `hall()` dans `blender/build_parts.py` pour une modification paramétrique. Pour sculpter ou déplacer des éléments à la main, ouvrir `blender/raw/hall.lod0.blend` dans Blender 5.2 et **enregistrer sous** `blender/overrides/hall.lod0.blend` (créer le dossier si nécessaire). Depuis Windows, ouvrir le dossier avec `explorer.exe .` depuis WSL. Les fichiers de `raw/` sont régénérés.
3. Dans un second terminal, depuis `web/`, lancer `npm run 3d:build -- hall`. Recharger l’atelier. Basculer **Brouillon** à angle constant et vérifier les deux niveaux. Pour une modification de silhouette, ajuster également `hall.lod1.blend` ou son générateur.
4. Ouvrir **Satellite** et **Station** dans l’atelier. Sélectionner la qualité haute pour le modèle détaillé et moyenne pour le modèle léger. Vérifier les points de fixation, les dégagements et le survol des postes de masse. Ces deux vues utilisent tous les brouillons présents dans `blender/stage/`, quel que soit le bouton dans l’atelier. Recharger après chaque reconstruction. Pour écarter un brouillon, déplacer ses deux GLB hors de ce dossier.
5. Après revue, lancer `npm run 3d:apply -- hall`. Cette commande revérifie puis remplace les deux GLB locaux de la pièce dans `public/models/`. Vérifier `git diff --stat` et conserver ensemble les sources modifiées et les modèles compressés. Aucun envoi automatique.

Plusieurs noms sont acceptés, par exemple `npm run 3d:build -- hall pump`. Une source dans `overrides/` prend toujours la priorité pour son niveau. La déplacer hors du dossier réactive le générateur. L’ancienne commande `npm run models` écrit directement dans les modèles publics.

## Conventions de modélisation

- Unités en mètres, axe vertical +Y, origine au point de montage défini par le générateur. Conserver les axes même si Blender affiche Z vers le haut.
- Garder uniquement les maillages visibles de la pièce dans la scène. Les modificateurs sont appliqués à l’export. Convertir les courbes en maillages avant enregistrement. Conserver les UV et les noms de matériaux `poste|finition`. Les finitions communes se règlent dans `src/components/hardware/kit.tsx`. Le préfixe `_|` conserve le matériau embarqué.
- Sur le terminal, le suffixe de matériau `|azimuth` désigne la fourche et `|elevation` le télescope. Les matériaux du socle restent sans suffixe. La fourche pivote autour de l’axe vertical Y. L’optique bascule autour de l’axe horizontal X, à 235 mm au-dessus du socle. Le hublot et le témoin jaune doivent conserver des UV distincts sur toute leur surface. Conserver les suffixes aux deux niveaux de détail pour éviter que la compression réunisse les pièces mobiles et fixes.
- Sur le tiroir GPU, conserver les UV de la façade et des circuits imprimés. Contrôler les prises et les voyants de face puis les conduites en plongée.
- Réserver les petits détails et chanfreins au LOD 0. Le LOD 1 garde les contours et les interfaces. Le mode bas utilise les primitives de `src/components/hardware/parts.tsx`.
- Les placements du satellite sont dans `src/components/hardware/Satellite.tsx`, ceux de la station dans `src/assembly/Station3D.tsx`. Vérifier séparément les dimensions du moteur avant tout changement physique.

## Contrôles

`npm run 3d:check` décode les GLB publics avec Three.js et Meshopt. Les commandes de construction et d’intégration testent les brouillons sélectionnés avec le reste du catalogue. La CI exécute les mêmes tests via `npm test`.

Seuils initiaux choisis pour les modèles actuels, à réévaluer si nécessaire dans `src/components/hardware/assets.test.ts` : 160 Kio par fichier, 16 000 triangles en LOD 0, 5 000 en LOD 1 et moins de 5 % de la diagonale de différence entre les coins correspondants des boîtes englobantes. Ces tests vérifient aussi les postes, les finitions et la présence de positions et normales finies. Ils ne détectent pas les collisions entre pièces.

## Examiner l’assemblage orbital

Dans [Station assemblée](http://localhost:5183/?part=station), régler **Modules installés** de 0 à 5. À zéro, le treillis est déjà équipé des conduites et câbles prévus pour la station complète. Les cinq modules apparaissent dans leur ordre le long de la poutre. Cette progression illustre l’implantation finale. Elle ne modélise ni les lancements ni une séquence de vol. **Vue en coupe** permet de voir les baies de calcul et les gyroscopes. Dans le simulateur, le même bouton est disponible sur les satellites assemblés en orbite.

La géométrie des appuis et verrous est définie dans `src/assembly/Mounts.tsx`. Les débits et sections utilisés par les liaisons proviennent du moteur. Le tracé, les supports, les détails d’isolant et les jeux de montage ajoutés pour la visualisation sont illustratifs. Le nombre de batteries, de gyroscopes et de propulseurs affichés est limité pour le rendu. Les couleurs rouge et bleue servent à suivre les conduites. Les tests de `src/assembly/interfaces.test.ts` couvrent les trois préréglages sur deux treillis, sans vérification exhaustive des collisions, trajectoires de déploiement, charges, étanchéité ou compatibilité avec une norme d’amarrage.

Pour recréer le lot de GLB avec le serveur démarré et Playwright installé, utiliser `STUDIO_EXPORT=blender/raw/catalogue node e2e/studio.mjs` depuis `web/`. Chaque fichier représente une vue à ses dimensions par défaut. Les GLB sont centrés pour inspection. Les dix sources Blender du générateur conservent leurs axes de montage, avec +Y vers le haut. Les vues de la station en GLB reprennent les brouillons locaux disponibles.

### Références de conception

- Le [treillis intégré de l’ISS décrit par la NASA](https://www.nasa.gov/international-space-station/integrated-truss-structure/) sert de référence pour les points d’attache, les réseaux et les ailes.
- Le [manuel de familiarisation de l’ISS, section 9.4.1](https://ntrs.nasa.gov/api/citations/20250005232/downloads/International%20Space%20Station%20Familiarization.pdf#page=210) illustre la distinction entre anneaux structurels, dispositifs de capture et boulons.
- Le [retour d’expérience thermique de la NASA](https://ntrs.nasa.gov/api/citations/20220003097/downloads/ICES_2022_145_Coolant%20Leak%20from%20ISS%20EATCS_2_21_2022.pdf#page=2) documente les raccords et boucles externes à ammoniac.
