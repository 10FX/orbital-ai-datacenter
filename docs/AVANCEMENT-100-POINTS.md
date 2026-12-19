# Avancement des 100 points : Orbital AI Datacenter

Inventaire du 18 décembre 2026, fait sur le commit `8bbd9a3` (`main` avant le lot 1), puis mis à jour à la fin du lot 1 (branche `claude/project-thread-7fe6hc`).

Chaque point est classé d'après le code actuel :

- **Couvert** : fait comme Thomas le demande.
- **Partiel** : une base existe, il en manque une partie.
- **À faire** : rien d'utilisable, ou seulement une amorce.

Les points 1, 2, 3, 5, 6 et 55 forment le lot 1 (PR 52, fusionnée). Le lot 2 (PR 53) termine 3 et traite 4, 8, 9, 10 et 56. Les autres points restent classés sur le code d'avant ces lots.

## Décision du 19 décembre 2026 : 15 points clés

Faire les 100 points coûtait trop de temps et de calcul. Thomas a choisi de garder 15 points clés et d'abandonner les autres.

**Les 15 points gardés** : 1, 2, 3, 5, 6, 55 (lot 1) ; 4, 8, 9, 10, 56 (lot 2) ; 13 (modes propres des stations), 11 (radiateurs), 25 (accélérateurs face aux radiations), 33 (temps d'entraînement).

**Points abandonnés** (non traités, sauf demande contraire de Thomas) : 7, 12, 14 à 24, 26 à 32, 34 à 54, 57 à 100. Leurs lignes ci-dessous restent comme inventaire.

## État d'avancement (lot 2, 19 décembre 2026)

**Terminés** : 1, 2, 3, 4, 5, 6, 8, 9, 10, 55, 56 (PR 53), puis 13, 11, 25, 33 (PR 54). **Les 15 points gardés sont tous faits.**

**Fait dans le lot 2** :

- 3 : le constructeur d'assemblage applique la règle des 8 ailes par segment d'énergie, raccourcit les poutres et ouvre chaque choix publié sans contrôle bloquant (test `assembly/consistency.test.ts`). Nouveau repère non bloquant `cross_truss_mode` (choix de Thomas).
- 9 : statut mesuré, annoncé, extrapolé, estimé ou spéculatif pour chaque valeur du catalogue (`rules.provenance`), affiché dans Composants (MODEL.md §22).
- 10 : catalogue 2.1, empreinte SHA-256 écrite dans les exports JSON/CSV, les liens partagés, les références et le front ; une ligne signale un fichier ou un lien calculé avec un autre catalogue ; `docs/ASSUMPTIONS-CHANGELOG.md` (MODEL.md §23).
- 8 : Monte-Carlo sur les 13 hypothèses incertaines, loi log-triangulaire, deux groupes corrélés, quantiles, taux de réussite, paramètres dominants (Spearman), graine ; mêmes tirages en TS et Python (MODEL.md §24, `orbitalsim montecarlo`).
- 4 : plages P5–P95 à côté de la durée, du coût et des pertes radiation dans le panneau de résultats, sur l'accueil et dans le README.
- 56 : choix robustes (MODEL.md §25, `orbitalsim robust`) : le moins cher qui finit à temps dans 80 % des tirages communs. Les choix centraux ne réussissent que dans 6 à 9 % des tirages. Aucun design n'atteint 80 % en 60 ou 100 jours. 180 jours : 1 × 59,1 MW, ~17 G$ (84 %) ; un an : 2 × 15,7 MW, ~8 G$ (89 %). Affichés dans l'optimiseur et sur l'accueil.

**Fait dans le lot 3 (PR 54, catalogue 2.2)** :

- 13 : l'envergure maximale d'une station vient du premier mode de flexion de ses poutres CFRP (plancher 10 mHz, facteur de liaison 0,8 estimé) : ~750 m au lieu de 800 m fixés à la main. Mur d'envergure de la station de 100 MW : 72 → 63 MW (MODEL.md §26).
- 11 : flux absorbé par face calculé (IR terrestre et albédo CERES, soleil, facteur de vue d'un panneau vu de profil, structure) : ~117 W/m² neuf à 500 km au lieu de 250. Rendement de panneau 0,76 calé sur l'ISS (le cas ISS devient « calé »). Les deux effets se compensent presque : radiateurs du satellite de référence 105 → 116 m², 42 kg/kW inchangé (MODEL.md §27).
- 25 : valeurs centrales inchangées, mais le bouton Monte-Carlo des erreurs radiation est pondéré par puce (TPU v6e mesuré ~0,7-1,5, puces extrapolées 0,33-3) (MODEL.md §28).
- 33 : MFU qui baisse de 3 % par doublement du groupe synchrone au-delà de 6 144 GPU (Llama 3, MegaScale) (MODEL.md §29).
- Front recalculé : il est plat. Les choix moins chers changent (60 j : 24 × 4,7 MW 26,0 G$ au lieu de 5 × 21,2 MW 25,5 G$), mais les anciens ne coûtent que 0-3 % de plus. Détail dans `docs/ASSUMPTIONS-CHANGELOG.md`.

**Vérifications** : pytest 118, vitest 272, tsc, ruff, e2e (13 pages + téléphone), `orbitalsim reference` et `npm run figures` régénérés, front et choix robustes recalculés avec le catalogue 2.2.

**Vérifications faites** : voir la description de la PR 53 (pytest, vitest, tsc, ruff, e2e, références régénérées, front recalculé avec le catalogue 2.1).

## État d'avancement (fin du lot 1, historique)

**Terminés** : 1, 2, 5, 6 et 55. **Avancé, reste une partie** : 3 (le constructeur d'assemblage n'applique pas encore la règle des 8 ailes).

**Vérifications faites** (sur le dernier commit du lot) :

- vitest : 20 fichiers, 164 tests OK (87 au départ). Nouveaux tests : `engine/__tests__/rules.test.ts` (natures des contraintes, modes de maturité, fenêtre d'entraînement, plafond d'ailes), `optimiser/verdict.test.ts` (même verdict pour le moteur, la grille et NSGA-II TS sur 53 cas écrits par Python), `components/pareto.test.ts` (notes de l'optimiseur sans chiffre tapé à la main, `frontPick` sans repli silencieux), `optimiser/grid.test.ts` (prix de lancement 2030 dans les trois modes).
- pytest : 66 tests OK (51 au départ), dont `tests/test_docs.py` (sorties CLI du README identiques à la vraie CLI, nombre de variables NSGA-II, fichiers `data/*.json` cités qui existent).
- `tsc -b` et `ruff` propres. `orbitalsim reference` régénéré : les deux moteurs concordent à 1e-6, ordre des limites compris.
- `npm run figures` : README, GUIDE et MODEL sans valeur périmée.
- Test e2e (13 pages, plus 8 en format téléphone) sans erreur. Notes de l'optimiseur relues dans le navigateur en anglais et en français, pour les quatre études.
- Relecture indépendante : 7 constats, 6 corrigés. Le 7e (constructeur d'assemblage) est en tête du prochain lot.

**Prochain lot à reprendre** :

1. **D'abord, la contradiction du constructeur d'assemblage** (points 3, 13 et 55). Le choix 60 jours de l'accueil (5 × 21,2 MW) ouvert dans l'onglet Satellites devient un design assemblé (10 modules sur 10 poutres, « 62 ailes » par segment d'énergie) que la flexion de la poutre bloque à 1,2×. Le moteur le déclare pourtant faisable. Le problème existait avant le lot 1, mais il contredit la règle d'ailes et le verdict commun.
2. Puis le lot 2, incertitudes et provenance : points 9, 10, 4, 8 et 56.

## Bilan (après le lot 1)

| Section | Couvert | Partiel | À faire |
|---|---|---|---|
| 1. Fiabilité scientifique (1–10) | 4 | 5 | 1 |
| 2. Simulation physique et mécanique (11–20) | 0 | 6 | 4 |
| 3. Orbites et environnement (21–30) | 0 | 6 | 4 |
| 4. IA et performances de calcul (31–43) | 0 | 6 | 7 |
| 5. Coûts et viabilité (44–54) | 0 | 6 | 5 |
| 6. Optimiseur (55–63) | 1 | 6 | 2 |
| 7. Interface (64–74) | 0 | 7 | 4 |
| 8. Visualisation 3D (75–85) | 0 | 7 | 4 |
| 9. Qualité du code (86–95) | 0 | 10 | 0 |
| 10. Fonctionnalités distinctives (96–100) | 0 | 1 | 4 |
| **Total** | **5** | **60** | **35** |

Le dépôt a une base dans presque tous les domaines : catalogue sourcé, deux moteurs jumeaux, trois optimiseurs, modèle d'assemblage, mission mois par mois et banc de validation. Avant le lot 1, aucun point n'était traité jusqu'au bout tel que la liste le formule.

**À confirmer avec Thomas** : la mémoire du projet dit qu'il ne veut ni visite guidée, ni infobulles, ni mode simple/expert. Les points 64, 65 et 71 vont contre cette préférence et sont donc mis de côté.

## 1. Fiabilité scientifique et corrections du moteur

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 1 | Maturité appliquée à tous les composants | **Couvert · lot 1** | Règle `catalog.rules.readiness` : trois modes, « volé » (pièces qui ont volé), « volé ou annoncé » (par défaut) et « prospectif » (tout), appliqués à **chaque** liste de pièces (GPU, solaire, radiateurs, lasers, lanceurs, PMAD, propulsion, batteries…) dans la grille, NSGA-II TS et NSGA-II Python (`rules.ts`/`rules.py`, `allowedIds`/`search_parts`). Deux pièces qui ont volé ajoutées : bus 100 V Airbus PSR 100V (`pmad_100v`) et propulseur Hall XR-5 au xénon (`xr5_xenon`), avec sources. Front publié pour les pièces volées et annoncées, dans les deux verdicts. L'accueil ne dit plus « tout a volé » : la phrase dépend de la maturité réelle des pièces du design (`scenarioReadiness`). Sélecteur à trois positions dans l'optimiseur. | Le mode prospectif n'est pas publié dans le front (il reste disponible dans la grille et la recherche en direct). Les 7 presets sortent « prospectifs » à cause du radiateur nid d'abeille `honeycomb_2s` (concept, TRL 5). |
| 2 | Entraînement terminé pendant la vie de la flotte | **Couvert · lot 1** | Limite `training_window` (programme, bloque dans les deux verdicts) : durée requise contre 365,25 × (vie × (1 + renouvellements) − années de lancement). Champ optionnel `renewals` (0 par défaut) qui multiplie le coût total et la durée d'amortissement. Front régénéré : 0 design publié au-delà de la fenêtre (64 avant), 0 gagnant de la grille sur 259 (4 sur 263 avant). Cible d'un an ajoutée au front. | Le nombre de renouvellements n'est pas encore réglable dans l'interface (champ du scénario seulement). |
| 3 | Règle unique sur le nombre d'ailes | **Couvert · lots 1 et 2** (l'assemblage applique la règle depuis le lot 2) | Limite `solar_wing_count` : au plus `limits.max_solar_wings` = 8 ailes par satellite et par module d'un satellite assemblé ; pas de plafond sur le total d'une station. Atteindre 8 est permis (`cap`) : un satellite à 8 ailes n'apparaît plus « près d'une limite ». Les murs de croissance utilisent exactement 8 ailes, les deux NSGA-II 2 à 8 (au lieu de 2 à 12), le curseur s'arrête au maximum du catalogue. Preset `biggest_starship` passé de 12 à 8 ailes. Règle et exception écrites dans MODEL.md §20. | Le constructeur d'assemblage (Satellites, mode assemblage) pose les ailes le long de chaque segment d'énergie sans appliquer la règle (« 62 ailes » par segment). À traiter en premier au prochain lot. |
| 4 | Afficher les incertitudes | **Couvert · lot 2** (plages P5–P95 dans les résultats, l'accueil et le README) | `Range {low, mid, high}` dans `explain.ts`, rendu par `RangeBar` (`LimitSheet.tsx`). Tornade dans `Sensitivity.tsx` (mur, coût, masse) sur les 13 boutons d'`assumptions.ts`. MODEL.md §16 donne des bandes : 221 jours → 176 à 441 jours, premier mur 60 à 490 kW. | Les plages ne sont pas affichées à côté des résultats clés (durée, coût, puissance maximale, effet des radiations). Les paramètres dominants ne sont pas cités près du verdict. |
| 5 | Qualifier chaque contrainte | **Couvert · lot 1** | `catalog.rules.constraint_kinds` : relation physique, seuil de conception, repère d'expérience de vol, programme ou économie. `catalog.rules.limits` donne pour chaque limite sa nature et les modes où elle bloque (« dans l'existant » ou « au-delà de l'existant »). Les deux moteurs recopient ces champs dans chaque limite, la fiche de limite les affiche, et le verdict commun s'en sert. MODEL.md §17. | Deux exceptions à confirmer avec Thomas : les débris restent un repère (bloquent seulement « dans l'existant »), et l'obsolescence ne bloque plus nulle part (elle bloquait avant en mode existant). |
| 6 | Synchroniser les chiffres publiés | **Couvert · lot 1** | `npm run figures` réécrit README, GUIDE et MODEL : marqueurs en ligne (`f:`, `c:`, jumeaux `_fr`), blocs générés (`g:`), sorties CLI du README. Dans les sections `<!--results-->`, tout nombre doit venir d'un marqueur ou d'une liste d'exceptions motivées, sinon le test échoue. `tests/test_docs.py` compare les blocs CLI à la vraie CLI et vérifie que les fichiers `data/*.json` cités existent. Les notes de l'optimiseur calculent tous leurs chiffres à partir du front publié. | Pas encore générés : l'image et les légendes des radiations, le paragraphe sur la dose, quelques exemples de MODEL.md et les sections datées §16 à §21 (instantanés). |
| 7 | Hypothèses explicites sur les modèles IA | Partiel | 14 modèles au catalogue (params_t, active_fraction, tokens_t, bytes_per_param, mfu, fp4_fraction, context_k, notes). Les notes de frontier_closed_2026 et fable_5_class disent « Speculative ». Ils sont modifiables comme pièces perso (`custom.ts`). | L'interface dit « GPT-6-class » sans l'étiquette « scénario hypothétique ». La mémoire requise n'est pas détaillée. `context_k` n'est pas utilisé par le moteur. |
| 8 | Simulation Monte-Carlo | **Couvert · lot 2** (MODEL.md §24) | `engine/tools/sensitivity.py` donne des élasticités et une bande par quadrature log (MODEL.md §16). | Pas de tirage ni de dépendances entre hypothèses. Pas de quantiles, de taux de réussite ou de graine. |
| 9 | Provenance par mesure | **Couvert · lot 2** (MODEL.md §22) | Statut `evidence` par pièce, drapeaux `approx` par champ, sources datées. | Pas de statut mesuré, annoncé, extrapolé, estimé ou spéculatif par valeur. Pas de source ni de date par valeur. |
| 10 | Versionner les hypothèses | **Couvert · lot 2** (MODEL.md §23) | `"version": "2.0"` dans `catalog.json`, `catalog_version` dans le front Pareto, tableau avant/après dans MODEL.md §16. | Pas d'historique des changements. Pas de version dans les liens partagés ni dans les exports (`exportJson` n'écrit que `version: 1` du format). |

## 2. Simulation physique et mécanique

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 11 | Modèle des radiateurs | **Couvert · lot 3** (MODEL.md §27) | Flux absorbé fixe de 250 W/m² par face (`satellite.ts`, `satellite.py`), plus `coatingDelta` (fraction de vue du Soleil) et le bouton `absorbed_flux`. Au banc : radiateur ISS −36 %, AI1 +39 %. | Pas de calcul selon l'orientation, l'éclairement, l'albédo et l'IR terrestre. Les écarts au banc restent grands. |
| 12 | Modèle de rigidité | Partiel | Loi d'aile f = f_ref (L_ref/L)^n calée sur ROSA et l'aile ISS 2A (MODEL.md §4, bancs `rosa_first_mode` et `iss_wing_first_mode`). EI du treillis calculé à partir des longerons. | Pas de modèle de poutre (sections, matériaux, masses réparties, articulations). Le calage et la validation portent sur les mêmes cas. |
| 13 | Modes propres des stations | **Couvert · lot 3** (MODEL.md §26) | Mode du treillis par Rayleigh dans l'assemblage, seuil `min_truss_mode_hz` 0,01 (`assembly/model.ts:545`). | Le moteur de scénario garde une envergure fixe de 800 m (`station_span`, envergure = √aire). Pas de lien avec la géométrie, les modules ou les liaisons. |
| 14 | Dilatation thermique | À faire | `thermal_cycling` ne traite que la fatigue des soudures. | Déformations entre soleil et éclipse, effets sur la structure et l'alignement. |
| 15 | Contraintes au lancement | Partiel | `launch_loads` au catalogue (6 g axial, 2 g latéral), effort axial reporté (`assembly/model.ts:596`). | Pas de vérification des pièces repliées et de leurs fixations. Pas de vibrations. |
| 16 | Ombres entre composants | À faire | Rien. | Masquage des ailes, champ de vue réduit des radiateurs. |
| 17 | Circuit de refroidissement | Partiel | L'assemblage calcule par segment le débit, l'alésage, la perte de charge et la pompe (`assembly/model.ts:404-409`). | Le moteur de scénario n'utilise que 12 W de pompe par kW de chaleur et des kg/kW. Pas de longueurs ni de calcul par architecture dans les moteurs. |
| 18 | Pannes thermiques en cascade | À faire | MODEL.md suppose les pompes redondantes. | Arrêt de pompe, montée en température, réponse des redondances, baisse de puissance. |
| 19 | Contrôle d'attitude dynamique | Partiel | `adcs_model` (moment cinétique sur un quart d'orbite). L'assemblage vérifie l'attitude et l'amarrage. | Pas de couplage avec la souplesse de la structure, pas de dynamique. |
| 20 | Déformations en 3D | À faire | Rien. | Animation des modes et facteur d'amplification. |

## 3. Orbites et environnement spatial

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 21 | Propagation orbitale | Partiel | J2 sert seulement à l'inclinaison héliosynchrone (`orbit.ts`, `ssoInclinationDeg`). Décroissance d'altitude `reentryDays` dans `mission/simulate.ts`. | Pas de dérive J2 (« Known simplifications » de MODEL.md). Pas d'effet sur l'éclairage ni sur le maintien en formation. |
| 22 | Orbites excentriques | À faire | Orbites circulaires seulement. | Périgée, apogée, bilans le long de l'orbite. |
| 23 | Cycle solaire | Partiel | Table NRLMSIS à F10.7 = 200, bouton atmosphère ×0,1 à 1,7. | Pas de scénarios d'activité. Les radiations ne varient pas avec le cycle. |
| 24 | Événements solaires | À faire | MODEL.md : « no solar flares ». | Épisodes communs à plusieurs satellites et effet sur la disponibilité. |
| 25 | Accélérateurs face aux radiations | **Couvert · lot 3** (MODEL.md §28) | Valeurs par pièce : `see` (sdc, uecc, crash, host) et `tid`. | Tous les GPU ont les mêmes valeurs, mesurées sur TPU (sdc 17, uecc 44, crash 5000, host 212, tid 2 krad). Pas de plages pour les extrapolations. |
| 26 | Rapprochements orbitaux | Partiel | Budget fixe `extra_dv_m_s` pour la désorbitation et l'évitement. | Pas de conjonctions simulées, d'interruptions ni d'ergol par manœuvre. |
| 27 | Modèle de débris | Partiel | Table par altitude (400 à 1 200 km), létalité en d^-1,5 à 40 J/g, bouton `debris_flux` ×0,33 à 3. | Pas d'inclinaison ni de classes de taille. Pas de comparaison à une référence (ORDEM, MASTER par exemple). |
| 28 | Désorbitation | Partiel | `extra_dv` fixe. `reentryDays` sans poussée (~15 mois pour la référence, ~6 pour Starcloud-1). | Réserve de fin de mission non dimensionnée. Pas de comparaison avec et sans manœuvre. |
| 29 | Import d'objets réels | À faire | La source `celestrak_iss` ne sert qu'à la validation. | Import TLE, date des données, comparaison avec la flotte. |
| 30 | Autres environnements orbitaux | À faire | LEO seulement. Tables de radiations de 400 à 2 000 km. | MEO, GEO, Lune, points de Lagrange. |

## 4. Intelligence artificielle et performances de calcul

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 31 | Latence réseau | À faire | Rien. | Délais de propagation, de traitement et d'attente. |
| 32 | Topologie intersatellite | Partiel | `orbit/constellation.ts` : `contacts()` échantillonne la portée laser entre groupes et `combine()` les regroupe (union-find, `MIN_CONTACT` 0,25). Bande passante all-reduce en anneau. | Pas de graphe qui évolue, ni de routes, congestions ou interruptions. |
| 33 | Temps d'entraînement | **Couvert · lot 3** (MODEL.md §29) | MFU 0,3 par modèle et facteurs d'efficacité. Bancs Solar Open (moteur 2,6× trop optimiste) et MFU 2026. | L'efficacité ne dépend pas du matériel, du nombre de GPU, de la mémoire ou du parallélisme. |
| 34 | Convergence de DiLoCo | Partiel | Pénalité 1/(1 + 0,011 log2(M)²), `diloco_sync_steps` 10, `diloco_bits` 4, `diloco_efficiency` 0,95. | Pas de balayage des répliques, de la fréquence ou de la compression. Pas de lien avec un objectif de qualité. |
| 35 | Budget mémoire | Partiel | Un seul `bytes_per_param` (12 ou 16). GPU minimum = paramètres × octets / HBM. | Poids, gradients, états d'optimiseur, activations et temporaires séparés. |
| 36 | Modes de parallélisme | À faire | Seulement `sync_gbps_per_gpu` 533 quand le modèle est découpé. | Parallélisme de données, de tenseurs, de pipeline et d'experts, avec mémoire et communication. |
| 37 | Stockage embarqué | À faire | Rien. | Capacité, débit, masse, puissance. |
| 38 | Transferts Terre–orbite | À faire | Pièces de liaison descendante (ka_band, optical_ground) avec masse, puissance et Gbit/s. | Temps d'envoi et de récupération selon les fenêtres de contact. |
| 39 | Sauvegardes distribuées | Partiel | Checkpoint optimal de Young dans `restartWaste` (`radiation.ts:115`, checkpoint 30 s, redémarrage 300 s). | Réplication, restauration, travail perdu par type de panne. |
| 40 | Inférence | À faire | Amorces : `restartWaste` accepte `inference`, et `networking.inference_gbps_per_gpu` vaut 0,5. La charge n'est que `training` (`scenario.ts:22`). | Tokens/s, latence, capacité simultanée, coût par million de tokens. |
| 41 | Fine-tuning | À faire | Rien. | Entraînement complet, fine-tuning classique, LoRA. |
| 42 | Charges IA personnalisées | Partiel | Modèles perso dans `custom.ts`, sauvés en localStorage (`orbital.custom.v1`) : paramètres, fraction active, tokens, précision. | Le contexte et le nombre d'experts ne sont pas utilisés par le moteur. |
| 43 | Calcul scientifique | À faire | Rien. | Profils traitement d'images, simulations, calcul distribué. |

## 5. Coûts et viabilité économique

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 44 | Coût de l'assemblage orbital | À faire | MODEL.md : pas de coût d'assemblage au-delà des 12 % de structure. L'assemblage chiffre le matériel seulement (treillis à 20 000 $/kg, câbles, tuyaux). | Rendez-vous, amarrage, robots, essais, mise en service. |
| 45 | Calendrier de construction | Partiel | Durée des lancements = lancements / cadence (falcon9 170/an, starship_v3 25/an), limite `launch_cadence`. | Pas de calendrier par lot. Tout le matériel vieillit depuis la même date. |
| 46 | Échecs de lancement | À faire | Rien. | Probabilité de perte ou de retard, coûts, remplacements, délais. |
| 47 | Comparaison Terre–orbite équitable | Partiel | Un seul chiffre, `ground_usd_per_mw_20y` = 265 M$, qui donne `vs_ground`. | Scénario terrestre détaillé à charge et service égaux. |
| 48 | Métriques de coût séparées | Partiel | capex, opex (3 %/an), total, `per_mw_20y`, `per_useful_mw_20y`, maintenance, `run_cost` de la grille. | Horizons et unités non séparés à l'écran. Pas de coût attribué à un entraînement. |
| 49 | Seuil de rentabilité | Partiel | Boutons prix du lancement, W/kg solaire, prix des GPU. Tornade sur le coût. | Carte des conditions où l'orbite devient compétitive. |
| 50 | Analyse financière | À faire | Rien. | VAN, délai de retour, revenus, utilisation, actualisation. |
| 51 | Renouvellement des GPU | Partiel | Maintenance robotisée (`reliability.maintenance`), limite `obsolescence`. | Comparaison entre remplacer les modules et remplacer la station. |
| 52 | Infrastructures au sol | À faire | Seulement une part de l'opex. | Antennes, stations, contrôle, équipes, communications. |
| 53 | Impacts environnementaux | À faire | Rien. | Périmètre commun fabrication, lancements, exploitation, remplacements. |
| 54 | Scénarios prospectifs | Partiel | Lanceur `future_200`, option « 2030s launch prices » de la grille, jeu `near_term` en Python. | Jeux 2030, 2035 et 2040 modifiables (coûts, performances, maturités). |

## 6. Optimiseur et recherche de configurations

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 55 | Mêmes règles pour les trois recherches | **Couvert · lot 1** | Un seul verdict (`verdict(r, mode)` dans `rules.ts`/`rules.py`) pour la grille, NSGA-II TS et NSGA-II Python : faisable s'il n'y a aucune limite bloquante au-dessus de 1 et si l'entraînement peut avoir lieu. Mêmes listes de pièces (mode de maturité, puces en vente seulement). `orbitalsim reference` écrit les verdicts Python de 53 cas, et un test TS vérifie le même verdict et les mêmes limites bloquantes dans le moteur, la grille et NSGA-II. Différences d'objectifs écrites dans MODEL.md §21. | Les objectifs restent différents, et c'est voulu : la grille classe sur une métrique, NSGA-II TS sur 2 objectifs, NSGA-II Python sur 3. |
| 56 | Optimiser sous incertitude | **Couvert · lot 2** (MODEL.md §25) | Rien. | Recherche robuste et compromis coût central / conditions défavorables. Dépend du point 8. |
| 57 | Objectifs personnalisés | Partiel | Grille : puissance de flotte [3, 10, 30, 100, 300] MW, heritage, marchands seuls, lanceurs futurs, TRL. | Budget, délai, limites de déploiement et tolérance au risque non réglables. |
| 58 | Expliquer les résultats | Partiel | Carte de la grille : mur ou limite la plus proche, « Ruled out » avec le design le plus proche. Front Python : `closest_limit` et `soft_over`. Fiches d'explication. | Compromis, et raison d'écarter une architecture de référence. |
| 59 | Corrections minimales | À faire | Textes « leviers » statiques dans `explain.ts`. | Recherche et classement de trois modifications réalisables. |
| 60 | Architectures hétérogènes | Partiel | La page Orbite combine des groupes de designs différents. | Les optimiseurs restent homogènes. Pas de modules de tailles différentes. |
| 61 | Calcul utile sur la mission | Partiel | `capacity_mean` et `per_useful_mw` existent. Les objectifs sont les jours et le coût. | Objectif de calcul cumulé avec déploiement, usure et interruptions. |
| 62 | Historique des recherches | Partiel | Le JSON Python garde paramètres, graines, `catalog_version` et historique d'hypervolume. | La recherche en direct (`LiveSearch`) n'exporte rien. Pas de version du moteur. |
| 63 | Recherches lourdes hors navigateur | Partiel | CLI `orbitalsim optimise` (~2 min par mode, 0,29 ms par évaluation). | Reprise d'exécution, import des résultats dans l'application. |

## 7. Interface et expérience utilisateur

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 64 | Modes débutant et expert | À faire · à confirmer | Rien. | Va contre la préférence notée en mémoire (pas de mode simple/expert). |
| 65 | Tutoriel interactif | À faire · à confirmer | Rien. | Va contre la préférence notée en mémoire (pas de visite guidée). |
| 66 | Tableau de bord de mission | Partiel | Tuiles `Stat` et onglets de `ResultsPanel`, graphiques de mission. | Vue unique puissance, masse, coût, durée de vie, thermique et calcul. |
| 67 | Résumé de faisabilité | Partiel | Bloc verdict (`blockedBy`, premier mur, ligne mission). | Marges et hypothèses fragiles près du verdict. |
| 68 | Comparaison A/B étendue | Partiel | `CompareTab` : 2 designs (A épinglé contre l'actuel, `orbital.pinned.v1`). Cas côte à côte dans l'optimiseur. | Plus de deux architectures, graphiques, hypothèses identiques garanties. |
| 69 | Bibliothèque personnelle | Partiel | `designs.ts` (`orbital.designs.v1`) : enregistrer, lister, supprimer. | Duplication, favoris, dossiers, versions, miniatures. |
| 70 | Partage reproductible | Partiel | Lien `#s=` avec le JSON du scénario. Redirections d'anciennes URL testées en e2e (`main.tsx`). | Hypothèses, pièces perso et versions absentes du lien. Anciens formats de scénario non testés. |
| 71 | Glossaire contextuel | À faire · à confirmer | Fiches d'explication seulement. | Proche des infobulles que Thomas ne veut pas. |
| 72 | Mode présentation | Partiel | `?embed=1` montre la vue 3D seule (`Lab.tsx:77`). | Indicateurs choisis, navigation de démonstration. |
| 73 | Rapport PDF | À faire | Exports CSV et JSON seulement. | Rapport avec configuration, chiffres, graphiques, contraintes et sources. |
| 74 | Accessibilité | Partiel | `:focus-visible` et `prefers-reduced-motion` (`styles.css:90-107`), ~108 attributs aria ou role, `role="img"` avec `aria-label` sur plusieurs graphiques. | Audit clavier, contrastes et lecteur d'écran. Alternatives textuelles complètes. |

## 8. Visualisation 3D

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 75 | Animer le déploiement | À faire | Rien. | Coiffe, libération, déploiement. |
| 76 | Animer l'assemblage | À faire | Rien. | Arrivée et amarrage des modules selon le calendrier (dépend du point 45). |
| 77 | Vue éclatée | Partiel | Survol par type de pièce (`Hov` du kit matériel). La ligne de résultat allume les pièces concernées. | Vue éclatée, isolement de composants, connexions. |
| 78 | Carte thermique | À faire | `Station3D` affiche la chaleur en kW par ligne. | Températures calculées par zone (dépend du point 18). |
| 79 | Flux d'énergie | Partiel | `Station3D` étiquette chaque segment : puissance, mm², chaleur, alésage. | Production, batteries, GPU et auxiliaires avec légende. |
| 80 | Flux de données | Partiel | Liens colorés selon qu'ils portent la charge (`GlobeView.tsx`, `linkOk`, `linkColor`). | Débit, saturation, routage, interruptions (dépend du point 32). |
| 81 | Radiations | Partiel | `docs/img/radiation.png` et graphique des murs selon l'altitude sur l'accueil. | Superposition 3D, dose au cours du temps. |
| 82 | Pannes interactives | À faire | Rien. | Couper une pompe, une aile, un GPU ou un laser et recalculer. |
| 83 | Repères d'échelle | Partiel | Empreinte de l'ISS (`hardware/scene.tsx:141`). | Personne, voiture, terrain. |
| 84 | Inspection des modules | Partiel | Coupe d'un quart des modules (`Station3D.tsx:80`). Les murs proches du satellite sont coupés pour montrer les baies (`Satellite.tsx:3`). | Repérage nommé des circuits et du refroidissement. |
| 85 | Mode cinématique | Partiel | `showcase/video.mjs` et `scenes.mjs` produisent une vidéo scriptée. | Vues, durée et chiffres réglables depuis l'interface. |

## 9. Qualité du code et développement

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 86 | Concordance des moteurs | Partiel | `crosscheck.test.ts` compare presets, variantes BOM et projets sur 57 clés (`REFERENCE_KEYS`) et l'ordre des limites, à 1e-6 près (`data/reference_results.json`). | Cas générés à graine fixe. Comparaison des verdicts. |
| 87 | Cas extrêmes | Partiel | Quelques tests : solaire ou radiateur à zéro (handset), radiateurs de corps, dose à 1 400 km. | Bornes numériques, données manquantes, très grandes stations, scénarios impossibles. |
| 88 | Parcours de bout en bout | Partiel | `web/e2e/smoke.mjs` charge 13 pages (8 sur mobile) et cherche les erreurs. | Construire, modifier, mettre en orbite, optimiser, exporter puis importer. |
| 89 | Validation des imports | Partiel | `importJson` vérifie la présence du satellite, de la flotte et du nœud, et des valeurs finies. | Schéma versionné, bornes, unités, références aux pièces, erreurs localisées, migration. |
| 90 | Non-régression scientifique | Partiel | `benchmarks.test.ts` fige les verdicts du banc. pytest a des cas de référence (dose Suncatcher, redémarrages Llama 3, ISS). | Distinguer les écarts attendus des régressions. |
| 91 | Mesure des performances | Partiel | Compteur FPS (`GraphicsHud.tsx`). | Scénarios reproductibles : temps, mémoire, chargement, 3D, mobile. |
| 92 | Calculs répétitifs | Partiel | NSGA dans un Web Worker, caches des lanceurs et de `gpuKw`. | Profilage des parcours avant d'ajouter des caches. |
| 93 | Inventaire documentaire automatique | Partiel | Le mécanisme de `figures.ts` peut servir. | Comptes écrits à la main : GUIDE dit « 7 latest AI models » alors qu'il y en a 14. |
| 94 | API publique | Partiel | CLI `evaluate`, `walls`, `explore --json`. | Entrées et sorties JSON versionnées et documentées. |
| 95 | Distribuer le moteur Python | Partiel | `pyproject.toml` (hatchling, script `orbitalsim`, extras dev et optim). | Paquet publié, études d'exemple, notebooks. |

## 10. Fonctionnalités qui distinguent le projet

| N° | Point | État | Ce qui existe (preuves) | Ce qui manque |
|---|---|---|---|---|
| 96 | Assistant d'ingénierie | À faire | Rien. | Tout. Dépend du point 94. |
| 97 | Conception en langage naturel | À faire | Rien. | Tout. Dépend des points 94 et 57. |
| 98 | Galerie communautaire | À faire | Rien. | Tout. Dépend du point 70. |
| 99 | Défis d'ingénierie | À faire | Rien. | Tout. Dépend des points 70 et 86. |
| 100 | Observatoire des projets réels | Partiel | `data/projects.json` (`as_of`, 11 projets avec statut, chiffres publiés, reconstruction et sources) et la galerie `StationGallery`. | Historique des versions, recalcul automatique quand les données changent. |

## Lots proposés

Ordre de Thomas : le lot 1, puis les incertitudes, la validation physique, le réseau d'entraînement et l'économie de mission, puis le reste. Un lot regroupe des points qui touchent les mêmes fichiers. Les lots qui modifient le catalogue et les deux moteurs passent en série. Les lots d'interface, de 3D et d'outillage peuvent avancer en parallèle.

### Lot 1 : verdicts et chiffres publiés (terminé, reste l'assemblage pour le point 3)

- **Points** : 1, 2, 3, 5, 6, 55.
- **Pourquoi** : ce sont eux qui changent les verdicts de faisabilité et les chiffres publiés.
- **Fichiers** : `data/catalog.json`, `web/src/engine/scenario.ts` et `engine/src/orbitalsim/scenario.py`, `web/src/optimiser/grid.ts` et `nsga.ts`, `engine/src/orbitalsim/constellation.py`, `ResultsPanel.tsx`, `CompareTab.tsx`, `ConfigPanel.tsx`, `web/src/site/figures.ts`, README, GUIDE, MODEL.
- **Ensuite** : régénérer `data/pareto_frontier.json` et `data/reference_results.json`.

### Lot 2 : incertitudes et provenance

- **Points** : 9, 10, 4, 8, 56.
- **Pourquoi** : on ne peut tirer au sort que des hypothèses dont la provenance et la plage sont connues.
- **Fichiers** : `data/catalog.json` (statut par valeur), `web/src/engine/assumptions.ts`, `explain.ts`, `Sensitivity.tsx`, `ResultsPanel.tsx`, un nouveau module Monte-Carlo en TS et en Python, `engine/tools/sensitivity.py`, MODEL.md §16.
- **Dépendances** :
  - 8 a besoin de 4 et de 9 ;
  - 10 s'appuie sur 9 ;
  - 56 a besoin de 8 ;
  - 4 réutilise la classification des contraintes du point 5 (lot 1).

### Lot 3 : validation physique

- **Points** : 11, 16, 12, 13, 17, 19, 90, 87, 86.
- **Pourquoi** : ces points corrigent les murs physiques (thermique, rigidité, envergure), là où le banc montre les plus gros écarts (radiateur ISS −36 %, AI1 +39 %).
- **Fichiers** : `web/src/engine/satellite.ts` et `satellite.py`, `orbit.ts` et `orbit.py` (facteurs de vue, albédo), `web/src/assembly/model.ts` (poutres, modes), `web/src/validation/benchmarks.ts`, `crosscheck.test.ts`, `data/reference_results.json`.
- **Dépendances** :
  - 16 complète 11 (champ de vue) ;
  - 12 précède 13 ;
  - 13 reprend le calcul Rayleigh de l'assemblage ;
  - 86, 87 et 90 ferment le lot et supposent que le verdict commun du lot 1 existe.

### Lot 4 : réseau d'entraînement

- **Points** : 35, 36, 7, 42, 31, 32, 33, 34, 39.
- **Pourquoi** : la durée d'entraînement repose aujourd'hui sur un MFU fixe et un seul octets-par-paramètre. Ce lot détaille la mémoire, le parallélisme et le réseau.
- **Fichiers** : `scenario.ts` et `scenario.py` (partie réseau), `web/src/orbit/constellation.ts`, catalogue (`models`, `networking`), `radiation.ts` (`restartWaste`), `custom.ts`.
- **Dépendances** :
  - 35 avant 36 ;
  - 7 et 42 utilisent 35 ;
  - 31 et 32 avant 34 ;
  - 33 a besoin de 35 et 36.

### Lot 5 : économie de mission

- **Points** : 45, 44, 46, 48, 47, 51, 52, 50, 49, 54, 53.
- **Pourquoi** : le coût est aujourd'hui un capex et une opex fixes, sans calendrier.
- **Fichiers** : partie coûts de `scenario.ts` et `scenario.py`, catalogue (`economics`), `mission/simulate.ts`, un nouveau module de calendrier, `ResultsPanel.tsx`.
- **Dépendances** :
  - 45 avant 46, 51 et 61 ;
  - 48 avant 50 ;
  - 49 réutilise le Monte-Carlo (8) ;
  - 54 réutilise les modes de maturité du point 1.

### Lot 6 : orbites et environnement

- **Points** : 21, 23, 25, 27, 26, 28, 24, 29, 22, 30.
- **Fichiers** : `orbit.ts` et `orbit.py`, tables radiations et débris du catalogue, `radiation.ts` et `radiation.py`, `mission/simulate.ts`.
- **Dépendances** :
  - 23 avant 24 ;
  - 21 avant 26 et 28 ;
  - 22 touche tout le code qui dépend de l'orbite ;
  - 30 vient en dernier.

### Lot 7 : optimiseur avancé

- **Points** : 57, 58, 59, 62, 63, 61, 60.
- **Fichiers** : `web/src/optimiser/grid.ts` et `nsga.ts`, `engine/src/orbitalsim/constellation.py` et `optimize.py`, `OptimiserPage.tsx`, `LiveSearch`.
- **Dépendances** :
  - repose sur les contraintes communes du point 55 ;
  - 61 a besoin de 45 ;
  - 59 réutilise 58.

### Lot 8 : nouvelles charges IA

- **Points** : 40, 41, 38, 37, 43.
- **Fichiers** : type de charge dans `scenario.ts` et `scenario.py` (aujourd'hui `training` seulement), catalogue (`models`, liaisons descendantes, stockage).
- **Dépendances** : le lot 4 (35, 36), et le point 32 pour 38.

### Lot 9 : interface et partage

- **Points** : 70, 89, 67, 66, 68, 69, 73, 74, 72.
- **Fichiers** : `web/src/site` (`designs.ts`, lien `#s=`, `importJson`, `exportJson`), `ResultsPanel.tsx`, `CompareTab.tsx`, `Lab.tsx`.
- **Dépendances** :
  - 70 et 89 vont ensemble (schéma versionné) ;
  - 67 utilise 4 et 5 ;
  - 73 reprend 67.
- **À confirmer** : 64, 65 et 71 attendent l'avis de Thomas.

### Lot 10 : physique avancée

- **Points** : 14, 15, 18.
- **Fichiers** : `web/src/assembly/model.ts`, `reliability.ts` et `reliability.py`, catalogue (`launch_loads`, thermique).
- **Dépendances** :
  - après le lot 3 (poutres, circuit de refroidissement) ;
  - 18 a besoin de 17.

### Lot 11 : visualisation 3D

- **Points** : 20, 77, 79, 83, 84, 81, 78, 80, 82, 75, 76, 85.
- **Fichiers** : `Station3D.tsx`, `Satellite.tsx`, `hardware/scene.tsx`, `GlobeView.tsx`, `showcase/`.
- **Dépendances** :
  - 20 après 12 et 13 ;
  - 78 après 18 ;
  - 80 après 32 ;
  - 82 après 18 et 32 ;
  - 76 après 45.

### Lot 12 : qualité et outillage

- **Points** : 88, 93, 91, 92, 94, 95.
- **Fichiers** : `web/e2e/`, `figures.ts`, `pyproject.toml`, `engine/src/orbitalsim/cli.py`.
- **Dépendances** :
  - 88 profite de 70 et 89 ;
  - 92 après 91 ;
  - 94 avant 96 et 97.

### Lot 13 : fonctionnalités distinctives

- **Points** : 100, 99, 98, 96, 97.
- **Fichiers** : `data/projects.json`, `StationGallery`, de nouvelles pages.
- **Dépendances** :
  - 100 a besoin de 9 et 10 ;
  - 98 et 99 ont besoin de 70 et 86 ;
  - 96 et 97 ont besoin de 94 et 57.
