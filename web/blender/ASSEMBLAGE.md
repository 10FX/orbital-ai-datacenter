# Revue des assemblages 3D d’Orbital AI

## Lire le modèle

Dans Station, choisir **Vue en coupe** pour examiner les équipements internes, puis **Extérieur** pour retrouver la configuration de vol. Dans l’atelier local, choisir **Satellite complet** pour cette même inspection. Sur **Station assemblée**, ramener **Modules installés** à zéro puis avancer d’un cran à la fois. La poutre apparaît d’abord, puis le cœur et les modules par distance croissante au cœur. Les tronçons de distribution apparaissent quand leurs deux extrémités sont en place.

La scène montre des états d’assemblage. Les modules arrivent équipés, leurs appendices apparaissent déployés et les interfaces sont représentées verrouillées. Les mouvements du bras robotisé, la chronologie de mise sous tension et la cinématique de déploiement restent hors du modèle.

## Satellite autonome

| Ensemble | Implantation et contrôle visuel |
| --- | --- |
| Châssis et protection | Les longerons relient les huit angles du bus. Les parois isolées, le toit et les panneaux de visite ferment le volume en vol. La coupe dégage deux parois et le toit. |
| Calcul | Les pieds de chaque baie reposent sur deux rails. Les traverses bloquent la base. Le premier plateau sorti en coupe montre les GPU, les CPU et les plaques froides. |
| Énergie | Un mât contreventé porte les entraînements de chaque façade. Les départs électriques desservent chaque aile et rejoignent la distribution sur la paroi de service. Les rangées de baies disposent de dérivations. |
| Panneaux solaires | L’entraînement rotatif est suivi du support du tambour, puis des longerons déployables, de la membrane et de la barre d’extrémité. Vérifier que les cellules regardent le Soleil, y compris sur une cellule retournée à l’amarrage. |
| Thermique | Les collecteurs chaud et froid partent des baies. La pompe est sur la première platine. Les traverses portent les joints rotatifs, les flexibles suivent les charnières et la boucle revient en bout de panneau. |
| Batteries, avionique, orientation | Les boîtiers et roues sont répartis par couches avec des plateaux et des entretoises. L’avionique est placée en dernier pour dégager les viseurs. La visibilité des étoiles reste à vérifier selon l’attitude et la configuration. |
| Propulsion | Les réservoirs sous le plancher reposent sur des selles et restent écartés du joint thermique. Les conduites rejoignent une distribution arrière. Les propulseurs sont implantés de part et d’autre du mât. La démonstration de mise à feu reste disponible dans l’atelier. |
| Communications | Les terminaux optiques occupent deux rails en toiture avec un espace central pour le mât. Le nombre de liaisons sol suit le réglage de la conception, zéro compris. La parabole est portée par une console côté Terre. |

## Stations et cellules

| Interface | Choix de montage |
| --- | --- |
| Poutre primaire et traverse | Chaque travée transversale se termine sur quatre sabots par extrémité. Des manchons et jambes de force relient les longerons aux faces des poutres primaires. |
| Amarrage | Les modules cylindriques s’accouplent par leur extrémité. Les brides, verrous et boulons restent visibles. Les raccords de servitude sont déportés à côté du mécanisme. |
| Calcul | Les grandes coques conservent le montage radial. Si la corde disponible ne suffit pas, les baies passent dans l’axe du module, dos à dos, avec une gaine centrale et des plateaux transversaux. |
| Cœur | Les gyroscopes occupent des ponts reliés à la coque. Deux emplacements en diagonale sont occupés en premier. Le réservoir et l’avionique utilisent les espaces latéraux. Les propulseurs reposent sur un bâti au-delà du fond bombé. |
| Télécommunications | Les terminaux prennent appui sur la couronne transversale avec des pieds boulonnés et des départs de câbles. |
| Palettes | Les batteries, convertisseurs et pompes sont sur la face de service. Les mâts prennent appui sur les deux longerons. Les départs électriques et thermiques restent distincts. |
| Cellules autonomes | La face de service est orientée vers l’extérieur de la poutre. Dans la grille de cellules, les raccords déportés relient des angles de châssis et possèdent des colliers aux jonctions. |
| Passage en orbite | La loupe réutilise la conception d’origine pour les stations automatiquement réparties en plusieurs lancements. Les conceptions explicitement enregistrées en grille gardent leur grille. |

## Hypothèses et limites

Les principes de support du bus s’inspirent de [la structure de MetOp décrite par l’ESA](https://www.esa.int/Applications/Observing_the_Earth/Meteorological_missions/MetOp/Structure). La séparation entre poutres, palettes et modules s’appuie sur [la présentation des éléments de l’ISS par la NASA](https://www.nasa.gov/international-space-station/international-space-station-assembly-elements/). Pour les ailes, la [séquence NASA de pose d’une aile déroulable](https://www.nasa.gov/blogs/spacestation/2021/06/20/nasa-tv-is-live-as-astronauts-get-ready-for-spacewalk-3/) distingue les fixations, le raccordement électrique et le déploiement. Ces références guident les choix visuels.

Les dimensions des interfaces, le détail des faisceaux et certains équipements sont illustratifs. Les petits raccords ne constituent pas une nomenclature et ne modifient pas les budgets du moteur. Une seule bouteille représente le stockage du cœur. Le nombre de gyroscopes visibles dépend de la place dans le module. Les ensembles répétitifs disposent de plafonds de représentation, notamment 12 poutres parallèles affichées, 24 batteries par palette et 16 réservoirs par satellite. À distance, les détails sont simplifiés. Le modèle ne valide ni les efforts, ni les cônes d’éjection, ni toutes les collisions pendant un mouvement.

## Vérification après modification

Depuis le dossier web, lancer `npm run 3d:check`, `npm test` puis `npm run build`. Les contrôles comparent les dimensions des dix pièces aux deux niveaux de détail avant et après transformation des coordonnées. Les autres essais couvrent les dégagements des propulseurs, terminaux et réservoirs, les baies, les gyroscopes, les traverses et l’ordre de montage. Compléter par une inspection en coupe et en vue extérieure, puis ouvrir la loupe d’Orbite.
