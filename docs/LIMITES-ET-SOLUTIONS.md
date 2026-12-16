# Limites du data center orbital : revue, solutions et usure dans le temps

*Revue du 15 décembre 2026, moteur `main` 5a0c7bb. Chiffres du moteur pour le satellite de référence (`ref_100kw`, 600 km, 5 ans) et la station (`station_100mw`, 700 km, 5 ans). Les taux d'usure viennent des sources en fin de document ; quand c'est une estimation, c'est écrit.*

> **Mis en œuvre le 16 décembre 2026.** Les propositions du §5 sont dans les deux moteurs (TypeScript et Python, identiques). Voir « Ce qui a été fait » à la fin et `docs/MODEL.md`, section 15. Les chiffres de cette revue restent ceux du moteur du 15 décembre.

## Résumé

1. **Le moteur vérifie 22 limites, toutes « à neuf ».** Seules trois tiennent compte du temps : les panneaux solaires (perte par an), la batterie (perte par cycle) et la dose totale (oui ou non en fin de vie). Les GPU, eux, sont supposés tous vivants pendant 5 ans.
2. **La plus grosse usure oubliée, c'est la mort lente des GPU.** Hypothèse de travail : on perd de 3 à 12 % des accélérateurs par an (fourchette déduite des interruptions mesurées au sol et des hypothèses de conception publiées, pas un taux de remplacement mesuré). Au sol, des techniciens les remplacent. En orbite, personne ne les remplace. Sans pièces de rechange, il reste 53 à 86 % de la puissance de calcul au bout de 5 ans, soit 74 à 93 % en moyenne sur la vie.
3. **Les radiations usent peu le silicium du GPU lui-même.** La logique FinFET tient plus de 100 krad. La faiblesse, c'est la mémoire HBM : des défauts apparaissent vers 2 krad, et il faut 7 à 14 ans pour atteindre cette dose à 600 km derrière 8 mm d'aluminium. Les radiations font surtout des erreurs (plantages, calculs faux), et c'est déjà modélisé. Le vrai trou du modèle, ce sont les ions lourds du rayonnement cosmique, qui peuvent griller une puce d'un coup (« latch-up »).
4. **Ce qui casse avec le temps n'est souvent pas le GPU.** Pompes, roues d'inertie, terminaux laser, revêtements des radiateurs, et à 400-450 km (là où l'optimiseur aime descendre) l'oxygène atomique qui ronge les films des panneaux.
5. **Il y a trois parades, à combiner :** des GPU en réserve (+10 à +80 % selon le taux de panne), un réglage plus doux (jonction plus froide, tension plus basse, ce qui double la durée de vie tous les ~10 °C) et la maintenance robotisée par modules interchangeables, qui ne devient rentable qu'à partir de ~1 MW. Le simulateur devrait juger chaque design **en fin de vie** et donner le **coût par MW utile**, pas par MW installé.

---

## 1. Méthode

- Liste des limites lue dans le moteur de référence (`web/src/engine/scenario.ts`, fonction `lim(...)`), avec la valeur et le seuil du satellite de référence et de la station de 100 MW.
- Pour chaque limite : ce qui la fixe physiquement, les solutions connues, leur maturité, et ce qu'elles déplacent.
- Pour l'usure : chaque équipement, son mécanisme, un taux chiffré, ce que le moteur fait aujourd'hui et ce qu'il devrait faire.

## 2. Les 22 limites actuelles et leurs solutions

Marge = valeur / seuil (au-dessus de 1, la limite est dépassée). « Réf. » = satellite de 100 kW, « Station » = 100 MW.

### 2.1 Énergie

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `power_supply` : panneaux en fin de vie | dimensionné auto | Panneaux silicium qui perdent ~2,5 %/an | Cellules GaAs triple jonction (30 % de rendement, ~0,5-1 %/an de perte, 5-10× plus chères) ; verre de protection plus épais ; **surdimensionnement adapté** : si des GPU meurent, il faut moins de puissance, les deux usures se compensent en partie (voir §4.9) ; recuit des cellules (réchauffage, récupère une partie des dégâts de déplacement sur certaines cellules) |
| `battery_energy` : batterie | dimensionné auto | ~30 000 cycles à 30 % de décharge | Orbite aube-crépuscule (presque pas d'éclipse, donc presque pas de cycles) ; délester les GPU pendant l'éclipse au lieu de tout garder allumé (pas de batterie de calcul, seulement de survie) ; cellules LTO ou LFP (plus de cycles, moins d'énergie par kg) |

### 2.2 Chaleur

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `junction_temp` : jonction GPU | 92 / 105 °C | T⁴ du radiateur contre le maximum de la puce | Pompe à chaleur (radiateur plus chaud que la puce, au prix de 20-40 % d'électricité en plus) ; refroidissement diphasique direct sur la puce (moins d'écart puce-radiateur, ~5 K au lieu de 15) ; GPU « bridés » à 70-80 % de leur puissance (perte de calcul bien plus faible que la perte de puissance) ; puces plus tolérantes (SiC/GaN pour l'électronique de puissance) |
| `body_radiator_area` : radiateur sur la caisse | seulement si choisi | Surface de la caisse | Radiateurs déployables (déjà le choix par défaut) ; radiateurs à gouttelettes (concept, 10× plus léger, TRL 3) |

### 2.3 Structure et attitude

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `solar_wing_stiffness` : rigidité des ailes solaires | ~0,03 Hz / 0,010 Hz sur le satellite de référence (mur vers ~3,3 MW avec 2 ailes ; ~140 kW avec l'ancienne loi, corrigée le 16 déc.) | Fréquence ∝ 1/L (loi calée sur ROSA en vol, 0,40 Hz à 4,8 m, et vérifiée sur une aile de l'ISS, 0,060 Hz mesurés) | Plus d'ailes, plus courtes ; mâts plus rigides ; contrôle d'attitude plus doux ; **le vrai doute est le plancher** : 0,01 Hz retenu, alors que les ailes de l'ISS volent à 0,06 Hz (avec ce plancher, le mur retomberait vers ~90 kW) |
| `radiator_stiffness` | 0,148 / 0,010 Hz | Idem | Même leviers ; large marge aujourd'hui |
| `deployed_area` : surface jamais déployée | 852 / 3 000 m² | Héritage (ailes de l'ISS ≈ 3 000 m²) | Assemblage en orbite de plusieurs modules (le choix « station ») ; c'est une limite d'expérience, pas de physique |
| `adcs_momentum` : roues d'inertie | dimensionné auto | Couples de traînée, pression solaire, gradient de gravité | Plus de roues ; **gyroscopes à moment de contrôle** (CMG, comme l'ISS, 10-100× plus de capacité) ; magnéto-coupleurs pour vider les roues ; voler la station dans une attitude stable au gradient de gravité |
| `station_span` : envergure de la station | 931 / 800 m (**mur ~72 MW**) | Rigidité et attitude d'une structure de près d'un km | Grappe de stations en formation reliées par laser au lieu d'une seule (le moteur le fait déjà) ; structure tendue par rotation (gyrostat, concept) ; contrôle d'attitude réparti dans chaque module |

### 2.4 Orbite

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `propellant` : fraction d'ergols | 0,015 / 0,2 | Traînée | Propulsion électrique (déjà) ; ravitaillement en orbite ; orbite plus haute (mais plus de radiations au-delà de ~700 km) |
| `debris_sat` : impacts ≥1 cm | 0,02 / 1 | Flux de débris × surface × années | Boucliers Whipple sur les blocs critiques (arrêtent ~1 cm) ; **caloducs segmentés** dans les radiateurs (un trou ne tue qu'un segment) ; manœuvres d'évitement des débris suivis (≥10 cm) ; rester sous ~600 km (débris qui retombent vite) |
| `station_debris` : modules perdus par an | 0,19 / 1 (mur ~530 MW) | Nombre de remplacements possibles par an | Plus de vols de remplacement ; modules plus petits (un impact tue moins) ; orbite plus basse (mur ~2,7 GW à 420 km) |
| `cluster_spacing` : écart en formation | seulement en grappe | Les nœuds se gênent s'ils sont trop près | Formation pilotée (Suncatcher vole à ~100-200 m) |

### 2.5 Radiations

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `tid_lifetime` : dose totale ×2 | 1,44 / 2 krad · **1,95 / 2 krad (station, presque au mur)** | Mémoire HBM (défauts vers 2 krad, test Suncatcher) | Blindage (rendement décroissant, protons durs) ; orbite plus basse (beaucoup moins de protons piégés : le mur des redémarrages passe de ~18 MW à 700 km à ~140 MW à 420 km) ; **recuit** : chauffer les puces quelques heures récupère une partie des dégâts de dose (connu en CMOS, pas mesuré sur HBM) ; HBM avec ECC plus fort ou « scrubbing » ; remplacer la mémoire en premier via des modules interchangeables |
| `radiation_restarts` : temps perdu aux redémarrages | 0,03 / 1 · **4,4 / 1 à la station (mur ~18 MW à 700 km, ~140 MW à 420 km)** | Une erreur HBM non corrigible fait tout redémarrer depuis la dernière sauvegarde | Sauvegardes en mémoire (secondes au lieu de dizaines de secondes) ; **ne relancer que le GPU touché** (redondance de calcul, « hot spare ») au lieu du groupe synchrone ; groupes synchrones plus petits + DiLoCo entre eux ; ECC plus fort sur HBM (chipkill) ; vérification croisée pour les calculs faux silencieux (SDC, 1 par 17 rad) |

### 2.6 Réseau et charge de travail

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `isl_bandwidth` : débit laser par nœud | 0,4 contre 28 Tbit/s nécessaires en constellation synchrone | Terminaux de ~100-200 Gbit/s | Multiplexage en longueurs d'onde (DWDM, 1-10 Tbit/s démontrés en espace libre au sol) ; plusieurs terminaux par nœud ; **DiLoCo** (échange des gradients 100-500× moins fréquent, déjà dans le moteur) ; nœuds plus gros (moins de trafic entre nœuds) |
| `isl_range` : portée laser | seulement en grappe | Divergence du faisceau | Optiques plus grandes ; relais |
| `model_fit` : le modèle tient dans un nœud | 334 GPU nécessaires contre 35 dans le satellite de réf. | HBM par GPU | Station (assez de GPU) ; découpage du modèle entre nœuds (coûte du débit laser) ; précision plus basse (FP4) |

### 2.7 Lancement et argent

| Limite | Réf. / Station | Ce qui la fixe | Solutions possibles |
| --- | --- | --- | --- |
| `launch_mass` | 4 / 17,5 t | ~40 kg/kW | Panneaux et radiateurs plus légers (la moitié de la masse : 44 %) ; Starship (100-150 t) |
| `launch_volume` | 16 / 145 m³ | ~165 L/kW rangé | Ailes enroulables (déjà), radiateurs pliés |
| `launch_cadence` | 1,9 / 3 ans (station) | Cadence des lanceurs | Plus de lanceurs réutilisables ; chiffre à suivre avec Starship |
| `budget` | 23 / 100 G$ (station) | Coût du matériel et des lancements | Baisse du coût de lancement ; GPU moins chers ; **coût par MW utile** à intégrer (voir §5) |
| `station_mass` : expérience d'assemblage | 4 487 / 420 t (mur ~9 MW) | Masse de l'ISS = record humain | Ce n'est pas une limite physique : assemblage robotisé (Rendezvous Robotics + Starcloud, 2026) ; garder ce mur comme « maturité », pas comme impossibilité |

## 3. Limites absentes du moteur

| Manque | Pourquoi c'est important | Ordre de grandeur | Piste |
| --- | --- | --- | --- |
| **Ions lourds cosmiques (GCR) et éruptions solaires** | Peuvent provoquer un « latch-up » (court-circuit qui grille une puce si on ne coupe pas l'alimentation en quelques ms). L'orbite SSO passe près des pôles, peu protégée par le champ magnétique | Le modèle actuel n'a que les protons et électrons piégés (AP8/AE8). Pas de mesure publique sur Rubin/Blackwell | Ajouter un taux de latch-up par GPU et par an (paramètre approximatif) ; parade : détecteur de surintensité qui coupe en <1 ms (classique en spatial « COTS ») |
| **Oxygène atomique** (≤500 km) | Ronge le Kapton des ailes solaires, les colles, les peintures. L'optimiseur descend à 400-450 km | Kapton : ~30-300 µm/an à 400 km selon le cycle solaire | Films protégés (SiOx, polyimide chargé) ; limiter l'altitude basse ou ajouter une masse de protection |
| **Maintenance** | Sans réparation, la capacité baisse ; avec réparation il faut des robots, des pièces et des vols | Turyshev : ~400 opérations par MW et par an, 3-4 robots pour 1 MW | Mode « réparable » dans le simulateur (§5) |
| **Obsolescence** | Un GPU de 2026 est 2-3× moins efficace par watt qu'un de 2029 | Rafraîchissement des calculateurs tous les 3-5 ans au sol | Durée de vie économique séparée de la durée de vie physique |
| **Panne en cascade thermique** | Une pompe qui s'arrête : un module de 5 kW chauffe de ~0,4 K/s, 25 K de marge en ~1 min | Turyshev 2026 | Pompes redondantes, coupure automatique des GPU |

## 4. L'usure dans le temps, équipement par équipement

### 4.1 GPU : pannes définitives (le plus gros oubli)

- **Au sol** : Meta a vu 419 interruptions imprévues en 54 jours sur 16 384 H100 (Llama 3), soit ~0,17 par GPU et par an, dont environ la moitié à cause du GPU ou de sa HBM. Ce sont des interruptions, pas des GPU perdus : une bonne partie se règle par un redémarrage, et Meta ne publie pas le nombre de cartes remplacées. L'étude « Story of Two GPUs » (Delta, 11,7 M heures-GPU) recommande **~5 % de GPU en réserve**. Un architecte de Google parle d'une vie utile de 1 à 3 ans à forte charge (contesté).
- **En orbite** (Turyshev, JPL, août 2026) : 0,12 panne par an pour chaque cartouche de calcul de 5 kW, soit ~12 % par an. C'est une **hypothèse de conception** à valider, pas un taux mesuré en vol (il n'en existe pas encore).
- **Donc** : la fourchette 3-12 %/an ci-dessous est un scénario, pas une mesure.
- **Ce qu'en fait le moteur** : rien. 100 % des GPU vivent 5 ans.
- **Effet** (taux de perte p par an, sans réparation) :

| p / an | Reste après 5 ans | Moyenne sur 5 ans | Réserve pour garder 95 % en fin de vie |
| --- | --- | --- | --- |
| 3 % | 86 % | 93 % | +11 % |
| 5 % | 77 % | 88 % | +23 % |
| 9 % | 62 % | 80 % | +52 % |
| 12 % | 53 % | 74 % | +80 % |

- **Pour un entraînement de 60 jours**, la perte est faible (0,8 à 2 %). L'usure pèse sur la **rentabilité sur 5 ans** et sur la réutilisation de la flotte pour plusieurs entraînements, pas sur un seul.
- **Solutions** : GPU en réserve froide (éteints, ils s'usent moins) ; logiciel qui continue avec moins de GPU (entraînement élastique) ; modules de calcul interchangeables par robot ; abaisser la température (§4.3).

### 4.2 GPU et mémoire : dose de radiation cumulée

- **Mesures** : TPU Trillium sous protons de 67 MeV (Suncatcher) : défauts HBM dès ~2 krad, aucune panne définitive jusqu'à 15 krad. Transistors FinFET 12 nm (Sandia) : fuites seulement à partir de ~200 krad.
- **Dose** : 144 rad/an (réf., 600 km, 8 mm) et 195 rad/an (station, 700 km, 17 mm). 2 krad atteint en 14 ans et en 10 ans ; le moteur prend une marge ×2 (7 et 5 ans).
- **Ce qui s'use progressivement** : la HBM (temps de rétention plus court, donc rafraîchissement plus fréquent, plus d'erreurs corrigibles, puis non corrigibles) ; les composants analogiques et de puissance (convertisseurs DC-DC, références de tension), souvent bien plus sensibles que le GPU, surtout les bipolaires à faible débit de dose (effet ELDRS).
- **Ce qu'en fait le moteur** : limite oui/non à 2 krad ×2. Pas de hausse progressive du taux d'erreur ou de la consommation.
- **Solutions** : blindage localisé sur la HBM et les convertisseurs plutôt que tout le bloc ; convertisseurs durcis (disponibles, peu chers par rapport au GPU) ; recuit thermique périodique ; orbite plus basse.

### 4.3 GPU : vieillissement électrique (chaleur)

- Électromigration et dérive des transistors suivent la loi d'Arrhenius : **la vie est divisée par ~2 tous les 10 °C**. Référence TI : 10 ans à 105 °C, ~24 ans à 90 °C, 2 ans à 125 °C.
- Le moteur met la jonction à 92 °C (radiateur 350 K + 15 K). C'est bien. Mais l'optimiseur aime pousser les radiateurs à 363 K (jonction ~105 °C) pour gagner de la surface : on y perd ~2× de durée de vie des puces.
- **Solution** : coût de durée de vie dans l'optimiseur ; derating (tension et fréquence plus basses : environ -20 % de puissance pour -10 % de calcul, estimation).

### 4.4 Cyclage thermique

- En orbite basse classique : ~16 cycles jour/nuit par jour, ~5 800 par an, qui fatiguent les soudures (loi de Coffin-Manson).
- En SSO aube-crépuscule (le choix du projet) : presque pas d'éclipse, donc peu de cycles. Mais chaque arrêt d'un GPU (panne, redémarrage, délestage) fait un cycle de ~60 K.
- **Solution** : garder les GPU chauds même au repos (charge de maintien), éviter les éclipses ; dans le moteur : compter les cycles par an selon la fraction d'éclipse.

### 4.5 Panneaux solaires

- Silicium ~2,5 %/an (déjà modélisé, avec l'effet de la dose). Plus l'oxygène atomique sous 500 km (non modélisé) et les micro-impacts (quelques % sur 15 ans).
- **Solutions** : GaAs (0,5-1 %/an), verre de protection plus épais, films anti-oxygène.

### 4.6 Radiateurs

- **Revêtements** : leur absorption du soleil augmente avec les UV, l'oxygène atomique et la contamination. Exemples NASA en orbite basse : Ag/FEP 0,08 → 0,20, silicate blanc 0,14 → 0,26, silicone blanc 0,18 → 0,40 en fin de vie. Dans une orbite aube-crépuscule, radiateurs vus par la tranche depuis le Soleil, cela ajoute ~15-30 W/m² sur ~1 000 W/m² : peu. Si un radiateur voit le Soleil, c'est +160 à +300 W/m², ce qui est énorme.
- **Perforations** : centaines d'impacts ≥1 mm par an sur une grande boucle (revue débris du 12 déc.). Une boucle unique perd tout son fluide.
- **Ce qu'en fait le moteur** : absorption fixe (250 W/m² par face), aucune perte de radiateur.
- **Solutions** : caloducs segmentés, réflecteurs solaires optiques (OSR, très stables), absorption « fin de vie » dans le calcul, 10 % de surface en réserve.

### 4.7 Batteries

- ~0,33 % de capacité perdue tous les 1 000 cycles (déjà modélisé, plancher 50 %). En aube-crépuscule, très peu de cycles.

### 4.8 Mécanique et autres équipements

Taux de pannes **supposés** par Turyshev (2026, tableau VI), par unité et par an. Ce sont des hypothèses de conception à valider, pas des mesures en vol :

| Équipement | Panne / an | Remarque | Solution |
| --- | --- | --- | --- |
| Cartouche de calcul (5 kW) | 0,12 | Voir §4.1 | Réserve, robot |
| Commutateur réseau | 0,08 | Un commutateur coupe un groupe de GPU | Réseau redondant |
| Terminal de communication | 0,05 | Pointage mécanique, laser | Terminaux en plus (déjà 1 de réserve possible) |
| Batterie, pompe | 0,04 | La pompe arrête tout le refroidissement d'une boucle | 2 pompes par boucle |
| Unité de distribution électrique | 0,035 | | Redondance |
| Transceiver optique | 0,025 | Les fibres noircissent sous radiations | Fibres durcies |
| Attitude, avionique, propulsion | 0,025 | Roues d'inertie : panne classique (Kepler, Hubble) | Une roue de réserve (déjà dans le moteur) |
| Robot de maintenance | 0,10 | | 4 robots quand 2 suffisent |
| Panneau de radiateur | 0,001 | Perte d'un panneau = -10 % de chaleur rejetée | Caloducs segmentés |

### 4.9 Effets croisés

- **Moins de GPU vivants, moins de chaleur, moins d'électricité** : la panne des GPU compense en partie la perte des panneaux et le vieillissement des radiateurs. Une batterie de GPU en réserve demande, elle, plus de panneaux si on veut tous les allumer.
- **Plus de blindage**, moins de dose, mais plus de masse, donc moins de satellites par lancement.
- **Plus bas**, moins de radiation, mais plus de traînée et d'oxygène atomique.
- **Plus chaud** (radiateurs plus petits), mais des puces qui vivent 2× moins.

## 5. Ce qu'il faudrait ajouter au simulateur

1. **Une durée de vie « par équipement »** dans `catalog.json` : taux de panne de base, sensibilité à la dose, à la température (énergie d'activation 0,7 eV) et aux cycles.
2. **Capacité au cours du temps** : *N(t) = N₀ · exp(−λ t)*, avec *λ = λ₀ · AF_T · (1 + k · dose(t))* et *AF_T = exp(Eₐ/k_B · (1/T_ref − 1/T_j))*. Donner la capacité en fin de vie et la moyenne sur la vie.
3. **Nouvelles limites** : « Capacité en fin de vie ≥ X % », « Latch-up par an », « Érosion par oxygène atomique », « Revêtement du radiateur en fin de vie ».
4. **Chaque limite contrôlée à t = 0 et en fin de vie** (puissance, chaleur, jonction, dose), avec un curseur temps sur la page « Tester en orbite ».
5. **Un levier « GPU en réserve »** (0-100 %) dans le constructeur, et un mode « réparable » (robots, pièces, vols de ravitaillement, coût) contre « jetable ».
6. **Coût par MW utile** : coût total / (MW × capacité moyenne sur la vie), au lieu de coût / MW installé. Avec 9 %/an de pertes, le vrai coût est ~25 % plus haut que ce qu'affiche le site aujourd'hui.
7. **Obsolescence** : durée de vie économique (3-5 ans) distincte de la durée physique.

Paramètres de départ proposés (à marquer « approx. ») : GPU 5 %/an à 92 °C et 150 rad/an (fourchette 3-12 %), pompes 4 %/an, terminaux laser 5 %/an, commutateurs 8 %/an, latch-up 0,01-0,1 par GPU et par an sans détecteur (estimation à confirmer, aucune mesure publique sur GPU récents).

## Ce qui a été fait (16 décembre 2026)

Fichiers : `web/src/engine/reliability.ts` et son jumeau `engine/src/orbitalsim/reliability.py`, bloc `reliability` de `data/catalog.json`, tests `engine/tests/test_reliability.py`.

| Proposition (§5) | Fait | Détail |
| --- | --- | --- |
| 1. Durée de vie par équipement | Oui | GPU (taux de base 4 %/an, 0,7 eV, sensibilité à la dose), latch-up, terminaux laser (5 %/an), robots, revêtements, soudures, oxygène atomique. Pompes, commutateurs et distribution supposés redondants |
| 2. Capacité au cours du temps | Oui | λ(t) = λ₀ · AF_T · (1 + dose(t) / 2 krad) + latch-up, intégré en 240 pas ; capacité en fin de vie, moyenne sur la vie, courbe jusqu'à 1,5× la vie |
| 3. Nouvelles limites | Oui | `eol_capacity` (≥ 75 % des GPU en fin de vie), `latchup` (≤ 1 %/an), `ao_erosion` (≤ moitié d'un film de 25 µm), `thermal_cycling` (Coffin-Manson, somme de Miner ≤ 1), `obsolescence` (souple) |
| 4. Limites en fin de vie | Oui | Radiateurs dimensionnés avec le revêtement vieilli (+16 W/m² par face en aube-crépuscule, +41 ailleurs), jonction vérifiée en fin de vie, débit laser avec les terminaux encore vivants. Sur la page Orbite, le curseur temps montre les GPU perdus mois par mois, avec un événement « Trop de GPU morts » |
| 5. GPU en réserve, mode réparable | Oui | Curseur « GPU de réserve à bord » (éteints, s'usent 4× moins, pas de latch-up), choix « Entretien : robots » (tout est remplacé à chaque ravitaillement, 2 par an ; 3,5 robots par MW, au moins 2 par nœud), protection contre le latch-up. L'optimiseur cherche aussi ces deux leviers |
| 6. Coût par MW utile | Oui | `cost_usd.per_useful_mw_20y` = coût par MW installé / part moyenne de GPU vivants. Le « coût par MW vs sol » du site l'utilise |
| 7. Obsolescence | Oui | Durée de vie économique de 5 ans : le coût n'est jamais amorti sur plus longtemps ; limite souple si la vie prévue la dépasse |

Ce que ça change :

- **Satellite de référence** (600 km, 92 °C, 5 ans) : 79 % des GPU encore en service au bout de 5 ans, 89 % en moyenne. Le coût par MW utile est ~12 % au-dessus du coût par MW installé. Cette limite est à 95 % : c'est la plus serrée de ses limites physiques.
- **L'ancien optimum de l'optimiseur** (radiateurs à 363 K, jonction 105 °C) perdait ses GPU ~2× plus vite : 64 % restants après 5 ans, sous la limite. La nouvelle recherche refroidit les radiateurs ou embarque des GPU de réserve. Résultats, dans les limites de l'expérience (ISS) : 60 jours pour ~26,9 G$ (25 × 4,8 MW, contre 25,7 G$ avant), 100 jours pour ~14,8 G$ (10 × 6,5 MW), 180 jours pour ~7,9 G$ (8 × 4,4 MW).
- **GPU de réserve contre robots** : 25 % de GPU en réserve gardent ~99 % des emplacements remplis pour ~6 % de coût en plus, et baissent le coût par MW utile de ~6 %. Avec les chiffres de Turyshev (3,5 robots par MW), l'entretien robotisé coûte ~+40 % sur un nœud de 5 MW et ~+180 % sur un satellite de 100 kW : sur 5 ans, il ne bat jamais les réserves. Il ne se justifie que pour allonger la vie ou installer des GPU plus récents. C'est une correction de la piste du §5 (« rentable à partir de ~1 MW »).
- **Oxygène atomique** : près de la limite seulement vers 400-420 km (air du maximum solaire).
- **Cyclage thermique** : faible en aube-crépuscule (~700 éclipses par an à 600 km, aucune à 700 km) ; une orbite inclinée qui coupe les GPU à chaque éclipse (~5 800 cycles par an) atteint la limite en quelques années.
- **Banc de validation** : le flux des radiateurs de l'ISS passe de « proche » à « pessimiste » (-36 %) : à 280 K, le revêtement vieilli enlève un quart du flux net. Les 250 W/m² absorbés du moteur sont donc prudents.

## Sources

- Meta, Llama 3 (419 interruptions en 54 jours sur 16 384 H100) : [Tom's Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/faulty-nvidia-h100-gpus-and-hbm3-memory-caused-half-of-the-failures-during-llama-3-training-one-failure-every-three-hours-for-metas-16384-gpu-training-cluster), [Epoch AI, « Hardware failures won't limit AI scaling »](https://epoch.ai/blog/hardware-failures-wont-limit-ai-scaling)
- Résilience H100/A100, ~5 % de réserve : [arXiv 2503.11901](https://arxiv.org/abs/2503.11901v3)
- Vie utile des GPU de data center (1-3 ans, Google) : [Tom's Hardware](https://www.tomshardware.com/pc-components/gpus/datacenter-gpu-service-life-can-be-surprisingly-short-only-one-to-three-years-is-expected-according-to-unnamed-google-architect)
- Google Suncatcher, tests TPU sous protons : [arXiv 2511.19468](https://arxiv.org/pdf/2511.19468) ; état des preuves en orbite (Starcloud, Suncatcher) : [Orbital Compute Radiation, Thermal, and Telemetry Evidence](https://theinnovationattorney.substack.com/p/orbital-compute-radiation-thermal)
- Turyshev (JPL), « Operations, Maintenance, and Industrial Scaling of MW-Class Orbital Data Centers », août 2026 : [arXiv 2608.27499](https://arxiv.org/pdf/2608.27499) ; résumé : [Robots, not astronauts](https://newspaceeconomy.ca/2026/11/27/robots-not-astronauts-will-have-to-fix-space-data-centers/)
- Assemblage robotisé (Rendezvous Robotics + Starcloud) : [Tom's Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/self-assembling-data-centers-in-space-are-becoming-reality-as-rendezvous-robotics-partners-with-starcloud-elon-musk-chimes-in-that-spacex-will-be-doing-this)
- Dose totale sur FinFET 12 nm (Sandia/ASU) : [OSTI 2001871](https://www.osti.gov/servlets/purl/2001871)
- Revêtements thermiques, absorption début et fin de vie : [NASA GSFC, TFAWS 2023](https://tfaws.nasa.gov/wp-content/uploads/17.TFAWS-2023-Nithin-Abraham-GSFC-Coatings-Committee-Technical-Course.pdf)
- Température et durée de vie (Arrhenius, 0,7 eV) : [Texas Instruments SPRABX4](https://ti.com/lit/SPRABX4)
- Débris, oxygène atomique, cyclage : revue débris du projet (12 déc. 2026) et [NASA NEPP](https://ntrs.nasa.gov/api/citations/20000060832/downloads/20000060832.pdf)
- Érosion du Kapton : rendement ~3×10⁻²⁴ cm³/atome (valeur classique LDEF/MISSE), fluence à 400 km 10²¹-10²² atomes/cm²/an selon l'activité solaire (estimation).
