# planning-ml — notes pour Claude Code

Planning mensuel d'un service hospitalier à postes de 12 h, demandé par une cadre de santé (« ML ») qui gère
plusieurs équipes. Démo publiée sur GitHub Pages : https://m-igor90.github.io/planning-ml/ (branche `main`, dossier
racine). Dérivé de `m-igor90/planning-test` (même style d'interface), mais le moteur est propre à ce service.
Tout en français : interface, code, commentaires, messages de commit.

## Organisation

- `index.html` : page unique (styles, interface). Pas de dépendance ni d'étape de build.
  En bas de page (après équipe, règles, contrôles, légende), panneau « Indicateurs » (`renderKpi`, `statsMois`, `suiviMois`) : couverture, heures, cumul TTE,
  vacataire, renforts, absences, équité nuits/week-ends, suivi des mois planifiés. Saisie par glisser (`paintRange`),
  largeur des jours ajustée à l'écran (`ajusterLargeur`).
  Thème Auto / Clair / Sombre dans l'en-tête (`theme`, clé localStorage `planning-ml-theme`, propre à l'appareil).
- `planner.js` : moteur (`window.Planner` / `module.exports`) : `generate`, `evaluate`, `candidates`
  (« Qui peut venir ? »), `theoretical`, `holidaysDefault` (France), `cyclePrevu` (cycle du prévisionnel). Cycle posé
  d'abord, retraits de ce qui enfreint une règle bloquante, construction gloutonne puis recuit simulé, 2 s par mois.
  Bouton « Générer l'année » (`genererAnnee` dans `index.html`) : du mois affiché à décembre, mois après mois ;
  « Annuler » juste après remet tous ces mois (`state.avantAnnee`).
- `exemple.json` : janvier 2027 tiré des documents du service, chargé au premier lancement ; `team.cycles` (5 cycles,
  codes seulement) et, par personne, `cycle`, `cycleSem`, `cycleDate`. `completerCycles()` les ajoute à une équipe
  enregistrée avant la V1.8.0.
- `tests/planner.test.js` : `node --test tests/*.test.js` (16 tests). `node tests/bench.js [graines] [v|-] [mois]` : mesure du moteur
  (3 mois par défaut, 12 = l'année).
- Clé localStorage `planning-ml-v1` (distincte de `planning-test`, même origine GitHub Pages).
- Version affichée dans l'en-tête (`Démo · V1.8.3`) et `?v=ml-1.8.3` sur `planner.js` : les augmenter ensemble.

## Service modélisé

- Deux unités, nommées « Néo » (`NEO`) et « Kang » (`KAN`) pour l'anonymat. Fonctions : IDE/PDE (groupe `inf`) et AP
  (groupe `ap`) ; cadre hors planning.
- Besoins par jour, réglables : NEO 2 IDE/PDE de jour et de nuit ; KAN 1 IDE/PDE et 1 AP de jour et de nuit.
- Codes : J (7h-19h, 12 h), N (19h-7h, valeur 12h50), CA (congé, 7 h × taux), FC (formation 7 h), RsA, Rtp, RH, RC,
  RPV, JF, Ext (en prêt dans un autre service, 0 h ici, compte comme travaillé pour les règles). `J@KAN` = renfort
  dans une autre unité. B (B100 du prévisionnel) n'est plus généré : c'est une case provisoire, à transformer en J, N
  ou repos (gardé pour les anciennes données, 7 h × taux).
- Cycles du prévisionnel (roulements validés, V1.8.0) : NEO12 (12 IDE/PDE de Néo), KAN_PDE6 et KAN_AP6 (6 agents
  chacun), NUIT8 (So), KAN_APN6 (Ely). Une personne par semaine de cycle : 2 J + 2 N à Néo, 1 J + 1 N par fonction à
  Kang. Semaine de cycle = `cycleSem` pendant la semaine qui contient `cycleDate` (fichiers « Affectation des
  roulements » au 1er janvier 2028), déroulé sans interruption ; pas de cycle avant `team.cyclesDepuis` (2027-01-04,
  avant : desiderata des fêtes). Vérifié : So et Ely retombent jour pour jour sur leur trame de janvier. Cycles faits
  pour des temps pleins : les temps partiels perdent d'abord les B100 (Rtp). B100 = case souple (J, N ou repos).
  Coûts : poste prévu non tenu 250, poste sur un repos prévu 400, B100 libre. Sa (sans nuit) : nuit du vendredi →
  samedi + dimanche de jour, autres nuits → jours. Trame fixe avec cycle : les jours non saisis suivent le cycle.
- Nature des repos (`reposLabels`, calculée à l'affichage, jamais enregistrée) : samedi et dimanche libres = RH
  (jamais RC), 2 RH par semaine lundi-dimanche (ceux du cycle d'abord, puis dimanche et samedi, jamais le lendemain
  d'une nuit), Rtp = (100 − taux) % des jours ouvrés du mois, en semaine, d'abord sur les B100 du cycle,
  JF = férié non travaillé, RC = le reste ; codes posés à la main gardés et comptés ; rien pour la vacataire.
  Préfixe `!` = case fixée. CA, FC, RsA, Rtp, JF et les lignes « trame fixe » ne sont jamais modifiés, sauf une trame
  fixe sans aucune case dans le mois : `plan.trameAuto[id]`, ligne générée et signalée « à vérifier » (bouton « Garder
  comme trame »). Un agent de nuit ne reçoit que des nuits.
- Règles (documents « Réglementation planning ») : repos de veille après une nuit puis repos (jamais de CA le lendemain
  d'une nuit, 30 novembre 2026 : la nuit s'échange contre un jour ; la réparation du cycle essaie d'abord N → J), 12 h entre deux
  postes, 48 h sur 7 jours glissants (heures après minuit sur le lendemain ; la nuit y compte 12 h effectives,
  `hNuit48`, les 50 min étant une compensation comptée dans les heures du mois), 36 h de repos par semaine, 4 repos
  sur 2 semaines dont 2 consécutifs avec un dimanche, au plus 2 postes d'affilée (`maxSuite`, `maxSuite12` = 2 ; FC et
  Ext comptent). Renfort entre unités, puis vacataire, puis heures supplémentaires (coût 40 par heure au-delà de la
  cible en plus de l'écart au carré).
- Week-ends (27 et 29 novembre 2026, désactivables dans « Règles » : `weEntier`, `weUnSurDeux`) : week-end = nuit du
  vendredi + samedi + dimanche. Formes permises : nuit du vendredi seule (nuit du jeudi permise), ou samedi + dimanche
  du même poste ; autre forme = alerte, coût 12000 (plus qu'un week-end ajouté, moins qu'un poste vide).
  Deux de suite : nuit du vendredi seule ajoutée = alerte légère (`warn`, 3000), sinon alerte forte (9000) ; trames
  fixes non contrôlées. Week-end entre deux semaines de CA (vendredi et lundi) : bloquant. Le recuit change aussi la
  forme d'un week-end et échange des week-ends entiers entre collègues.
- Temps théorique : 7 h par jour ouvré au prorata du taux (agent de nuit : 32h30/35), surchargeable par mois.
- Équilibre des heures : cible = théorique corrigé du cumul TTE (rattrapage 24 h par mois au plus) vers le
  « solde visé » de la personne.
- Vacataire : 50 par heure (moins qu'une heure sup d'une autre), `maxPostes` (9) bloquant, `heuresAn` (1 000) suivi
  dans les indicateurs (heures de l'année sur les mois planifiés).
- « Tous les week-ends travaillés » (`weekendsTous`, Sa) = un week-end sur deux, samedi et dimanche de jour. Week-end
  de référence : `weTravailRef` de la fiche, sinon dernier week-end travaillé du mois précédent, sinon la parité qui
  heurte le moins les congés posés ; ces week-ends sont posés avant la construction gloutonne.

## Données et confidentialité

- Les documents d'origine (Word et Excel du service) ne sont pas dans le dépôt et ne doivent pas y être ajoutés.
- Prénoms réduits aux 2 premières lettres ; en cas de doublon, 3 lettres choisies pour rester reconnaissables par la
  cadre (Mar, Mae, Mat, Emi, Eme, Ann, Ank, Elo, Ely). Aucun prénom complet, nom ni matricule dans le dépôt ; cadre exclue.
- Unités : seulement « Néo » et « Kang » dans l'interface et la documentation, jamais le nom complet du service.
- Anciens identifiants (Ma1…El2, V1.1.0) : `migrer()` dans `index.html` renomme les données déjà enregistrées dans le
  navigateur (personnes dans `cells`, `theo`, `adjust` ; noms d'unités).

## Résultat de référence (janvier 2027)

Prévisionnel du service : 14 postes non couverts, 41 alertes, écart moyen à la cible 39 h.
V1.8.3 (cycles, couverture d'abord, `node tests/bench.js`, 6 graines, 1,8 s par mois), janvier → mars : non couverts
0 / 0 / 0, alertes 1,3 / 0,3 / 0 (deux week-ends de suite surtout), écart moyen à la cible 17, 6 et 12 h, dispersion
des cumuls (hors vacataire et trames fixes) 19, 19 et 14 h, écarts au cycle 79 / 60 / 47, vacataire 104 / 12 / 0 h.
Année 2027 (`node tests/bench.js 2 - 12`) : 0 poste non couvert, 0 à 2 alertes par mois, dispersion des cumuls entre
12 et 19 h. Sur une année (autre graine) : 13 nuits du vendredi ajoutées (alerte légère), 3 week-ends samedi +
dimanche de suite, 2 week-ends coupés. Cumul de So +245 h et d'Ely +432 h en fin d'année (trames fixes, question 1).
V1.8.0 à V1.8.2 : 0,2 à 0,8 poste non couvert par mois en moyenne, presque sans alerte.
Plannings de la V1.7 contrôlés avec les règles de la V1.8.0 : 33 à 65 alertes par mois (dont 26 à 44 fois plus de
2 postes d'affilée), 277 à 327 écarts au cycle.
Avant (V1.7.0, sans cycles) : non couverts 4 / 0,5 / 0,7, alertes 1,3 / 1,7 / 1,5, écart 19, 4 et 6 h.

## Réponses de la responsable (27 novembre 2026)

- AP de Néo : planning à part (1 AP de jour en 12 h, plus des renforts en biberonnerie selon les besoins) : hors de
  cette application.
- 48 h sur 7 jours : la nuit compte 12 h effectives ; les 50 min sont une compensation (gardées dans les heures).
- B100 : case provisoire, transformée en jour de 12 h, nuit de 12h50, RC ou Rtp selon les manques : plus générée.
- Eme : garder 65 h au compteur (solde visé 65) : confirmé.
- Alternance des week-ends d'Ank et Is : respecter celle du prévisionnel de janvier (`weRef`) : confirmé.
- « R » gris au-dessus de Lo du 1er au 3 janvier : prêt au SAU ; affectée à Kang à partir du 4 (code Ext du 1er au 3).
- Postes de 7 h de la légende : obsolètes. RC, Rtp et RH doivent être différenciés sur le planning rendu (dimanches,
  arrêts maladie) : `reposLabels`.
- Renforts vers les autres services : non gérés, confirmé.
- « Tous les week-ends travaillés » = tous ceux à travailler, soit un week-end sur deux.
- Règle ajoutée : ne pas couper les week-ends et au plus un week-end sur deux travaillé ; la nuit du vendredi compte
  comme week-end.

## Réponses de la responsable (29 novembre 2026), codées en V1.8.0

- Règles incontournables : 48 h sur 7 jours, RPV puis récup après les nuits, au plus 2 postes d'affilée (FC et Ext
  compris), un week-end sur deux. Heures sup acceptées mais à limiter, jamais pour la vacataire.
- Ordre pour combler un manque : renfort Néo ↔ Kang, vacataire (9 postes par mois, 1 000 h par an), heures sup.
- Week-end : nuit du vendredi seule (nuit du jeudi permise), ou samedi + dimanche de même poste. Week-end ajouté :
  de préférence une nuit du vendredi seule, à quelqu'un dont ce n'est pas le week-end (deux de suite acceptés).
  Week-end entre deux semaines de CA : non travaillé. RC jamais le samedi ni le dimanche (RH).
- Sa : jamais de nuit (médecine du travail) ; Do : 3 jours après des nuits, RPV compris ; trames de So et Ely à
  respecter telles quelles (les deux vendredis de suite de So sont un choix de l'équipe). Lo du 1er au 3 janvier :
  en récupération (et non en prêt). Rattrapage 24 h par mois, inchangé ; Eme garde 65 h. Agents de nuit jamais de
  jour sur un planning généré. Pas de compensation de férié. Arrêts maladie, 4e équipe, impression, sécurité : plus
  tard. Congés de l'année pas encore validés : l'année générée est provisoire.
- Agents absents de l'application (fichiers d'affectation) : remplaçantes d'autres secteurs, hors roulement.

## Réponse de la responsable (30 novembre 2026), codée en V1.8.1

- Pas de nuit la veille d'un congé annuel : le lendemain d'une nuit est toujours un RPV. Il faut échanger la nuit
  contre un jour (avec la collègue de jour) ; sur janvier → mars, 5 cas en V1.8.0, 0 en V1.8.1, couverture inchangée.
- Après le RPV, un CA est possible. RsA le lendemain d'une nuit : au cas par cas ; V1.8.2 : le générateur l'évite
  (alerte légère, coût 300), une nuit posée à la main est acceptée sans alerte (7 cas sur 9 mois en V1.8.1, 1 en V1.8.2).

## Réponse de la responsable (30 novembre 2026, suite), codée en V1.8.3

- Impératif n° 1 : 100 % des postes couverts, aucune alerte « poste à couvrir ». Poste vide = 40000 (`MANQUE`), plus
  que toute règle souple (forme du week-end 12000, deux week-ends de suite 9000, nuit du vendredi ajoutée 3000, cycle,
  heures), moins qu'une règle bloquante (HARD) ; jusqu'à 4 calculs de plus tant qu'un poste reste vide
  (`essaisManque`). Janvier, 12 graines : 6 sur 12 avec 1 ou 2 postes vides en V1.8.2, 0 en V1.8.3.

## Questions en attente pour la responsable

1. So et Ely : leurs trames donnent plus d'heures que leur temps théorique d'agent de nuit (32h30 × taux, nuit à
   12h50) : environ +20 h par mois pour So (+245 h sur 2027) et +36 h pour Ely (+430 h) ; la trame d'Ely (16 nuits en
   6 semaines) est celle d'un temps plein. Comment se comptent les heures d'un agent de nuit ? Ely est-elle à 80 % ?
2. Al (« pas 2 postes de jour d'affilée ») : son cycle lui donne des week-ends samedi + dimanche de jour ; la règle
   des week-ends l'emporte-t-elle sur sa préférence ?
4. Le 30 novembre, la responsable a dit qu'après le RPV « le jour suivant peut être n'importe quel horaire, CA, nuit,
   jour, Rtp », alors que le 29 elle demandait RPV puis récup avant de retravailler, et que les 5 cycles ont toujours
   un RH ou RC après le RPV. Codé : RPV puis un repos avant un poste (inchangé), CA permis après le RPV. À confirmer.
3. Do perd des heures à cause de ses 3 jours après les nuits (−55 h sur 2027) : faut-il lui donner plus de jours ?

## Points ouverts

- Interface testée dans Chromium (Playwright) : PC de 1280 à 2560 px, téléphones et tablette simulés (iPhone 13, Pixel 7,
  iPad Mini), mode sombre, impression PDF. Le geste au doigt (appui long puis glisser) reste à vérifier sur un vrai
  téléphone, surtout un iPhone.
- Pistes : import direct des exports Excel du logiciel du service, distinction RH/RC, postes de 7 h.

## Méthode de travail souhaitée

- Mesurer avant et après chaque changement du moteur sur janvier 2027 (postes manquants, alertes, écart aux
  cibles, dispersion des cumuls).
- Publier sur `main` sans demander, dès qu'un changement est testé (tests Node + essai dans Chromium) : commit sur la
  branche de travail, puis `git push origin HEAD:main`, puis vérifier le déploiement GitHub Pages (check-runs du commit
  ou `repos/m-igor90/planning-ml/deployments`). La responsable ne veut pas qu'on s'arrête pour demander l'autorisation.
