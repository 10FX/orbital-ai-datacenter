# Revue des assemblages 3D d’Orbital AI

## Lire le modèle

Dans Station, choisir **Vue en coupe** pour examiner les équipements internes, puis **Extérieur** pour retrouver la configuration de vol. Dans l’atelier local, choisir **Satellite complet** pour cette même inspection. Sur **Station assemblée**, ramener **Modules installés** à zéro puis avancer d’un cran à la fois. La poutre apparaît d’abord, puis le cœur et les modules par distance croissante au cœur. Les tronçons de distribution apparaissent quand leurs deux extrémités sont en place.

Le bouton **Montage** lance la séquence. **Terminer** replace immédiatement les pièces dans leur position finale. Sur la poutre, les modules approchent par le côté de leur adaptateur, puis les liaisons de service apparaissent. La vue en coupe du satellite fait coulisser un tiroir GPU. La composition de la baie complète reprend les 18 tiroirs de calcul, 9 commutateurs et 8 blocs d’alimentation du [guide matériel NVIDIA](https://docs.nvidia.com/dgx/dgxgb200-user-guide/hardware.html). Le circuit des plaques froides et le dessin de façade sont illustratifs.

Les terminaux orientent leur fourche en azimut et leur télescope en élévation. Les voisins sont recalculés pendant le mouvement orbital. L’émission attend le pointage et respecte le nombre de terminaux, la portée et l’horizon terrestre. Les têtes en attente peuvent balayer lentement le ciel sans émettre. Le trait rouge fugitif rend visible une transmission [infrarouge](https://www.nasa.gov/technology/laser-communications-empowering-more-data-than-ever-before/). La vitesse des moteurs et la cadence visuelle sont des conventions d’animation. Le modèle ne vérifie pas les occultations par chaque appendice du satellite.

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

## Astronaute et raccordements

En **Vue en coupe**, l’astronaute mesure 1,80 m. La main gauche saisit une poignée fixée au montant. Une longe relie l’anneau de ceinture à un autre point d’ancrage, sous la poignée. Sur une station à plusieurs poutres, un seul astronaute apparaît sur la poutre extérieure. La visière, le plastron et le sac de survie s’inspirent de [la combinaison extravéhiculaire présentée par la NASA](https://www.nasa.gov/centers-and-facilities/johnson/spacewalk-spacesuit-basics/). Le choix de la longe suit [le principe d’attache en sortie spatiale](https://www.nasa.gov/learning-resources/for-kids-and-students/what-is-a-spacewalk/).

| Repère visuel | Contrôle en gros plan |
| --- | --- |
| Orange et gris foncé | Suivre les deux prises en façade de chaque batterie, puis la courbe sous le boîtier. Sur la palette, les deux voies longent les bords opposés et desservent les deux bornes du convertisseur. |
| Bleu et rouge | Repérer les raccords du circuit froid et du retour chaud au-dessus des baies, les collecteurs et les sorties de pompe. |
| Bleu grisé | Vérifier le départ des données sur la prise centrale en façade du terminal optique et le raccord au rail. |
| Ivoire | Suivre la longe de sécurité jusqu’aux mousquetons. Les deux tuyaux courts du plastron reviennent au sac dorsal. |

Les coudes, les colliers et les sorties de prise s’inspirent des principes de maintien des faisceaux de la [NASA-STD-8739.4](https://standards.nasa.gov/standard/NASA/NASA-STD-87394). Chaque tracé représente une liaison ou un faisceau. Les couleurs servent à la lecture de la scène. Les rayons sont limités par l’espace disponible. Cette représentation ne valide ni le brochage électrique, ni le rayon minimal d’un câble de vol.

Pour modifier les points de raccordement, ajuster `satelliteRuns.ts` ou `stationRuns.ts` en même temps que les dimensions des pièces. Les coordonnées sont en mètres dans le repère du sous-ensemble. Les tests de `cableGeometry.test.ts` vérifient les trajets, les deux sens de montage des batteries, les rangées incomplètes et le nombre de départs par aile.

## Hypothèses et limites

Les principes de support du bus s’inspirent de [la structure de MetOp décrite par l’ESA](https://www.esa.int/Applications/Observing_the_Earth/Meteorological_missions/MetOp/Structure). La séparation entre poutres, palettes et modules s’appuie sur [la présentation des éléments de l’ISS par la NASA](https://www.nasa.gov/international-space-station/international-space-station-assembly-elements/). Pour les ailes, la [séquence NASA de pose d’une aile déroulable](https://www.nasa.gov/blogs/spacestation/2021/06/20/nasa-tv-is-live-as-astronauts-get-ready-for-spacewalk-3/) distingue les fixations, le raccordement électrique et le déploiement. Ces références guident les choix visuels.

Les dimensions des interfaces, le détail des faisceaux et certains équipements sont illustratifs. Les petits raccords ne constituent pas une nomenclature et ne modifient pas les budgets du moteur. Une seule bouteille représente le stockage du cœur. Le nombre de gyroscopes visibles dépend de la place dans le module. Les ensembles répétitifs disposent de plafonds de représentation, notamment 12 poutres parallèles affichées, 24 batteries par palette et 16 réservoirs par satellite. À distance, les détails sont simplifiés. Le modèle ne valide ni les efforts, ni les cônes d’éjection, ni toutes les collisions pendant un mouvement.

## Vérification après modification

Depuis le dossier web, lancer `npm run 3d:check`, `npm test` puis `npm run build`. Les contrôles comparent les dimensions des dix pièces aux deux niveaux de détail avant et après transformation des coordonnées. Les autres essais couvrent les dégagements des propulseurs, terminaux et réservoirs, les baies, les gyroscopes, les traverses et l’ordre de montage. Compléter par une inspection en coupe et en vue extérieure, puis ouvrir la loupe d’Orbite.
