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
  (« Qui peut venir ? »), `theoretical`, `holidaysDefault` (France). Construction gloutonne puis recuit simulé,
  environ 1 s pour un mois.
- `exemple.json` : janvier 2027 tiré des documents du service, chargé au premier lancement.
- `tests/planner.test.js` : `node --test tests/*.test.js` (9 tests). `node tests/bench.js` : mesure du moteur sur 3 mois.
- Clé localStorage `planning-ml-v1` (distincte de `planning-test`, même origine GitHub Pages).
- Version affichée dans l'en-tête (`Démo · V1.7.1`) et `?v=ml-1.7.1` sur `planner.js` : les augmenter ensemble.

## Service modélisé

- Deux unités, nommées « Néo » (`NEO`) et « Kang » (`KAN`) pour l'anonymat. Fonctions : IDE/PDE (groupe `inf`) et AP
  (groupe `ap`) ; cadre hors planning.
- Besoins par jour, réglables : NEO 2 IDE/PDE de jour et de nuit ; KAN 1 IDE/PDE et 1 AP de jour et de nuit.
- Codes : J (7h-19h, 12 h), N (19h-7h, valeur 12h50), CA (congé, 7 h × taux), FC (formation 7 h), RsA, Rtp, RH, RC,
  RPV, JF, Ext (en prêt dans un autre service, 0 h ici, compte comme travaillé pour les règles). `J@KAN` = renfort
  dans une autre unité. B (B100 du prévisionnel) n'est plus généré : c'est une case provisoire, à transformer en J, N
  ou repos (gardé pour les anciennes données, 7 h × taux).
- Nature des repos (`reposLabels`, calculée à l'affichage, jamais enregistrée) : 2 RH par semaine lundi-dimanche
  (dimanche puis samedi d'abord, jamais le lendemain d'une nuit), Rtp = (100 − taux) % des jours ouvrés du mois,
  JF = férié non travaillé, RC = le reste ; codes posés à la main gardés et comptés ; rien pour la vacataire.
  Préfixe `!` = case fixée. CA, FC, RsA, Rtp, JF et les lignes « trame fixe » ne sont jamais modifiés, sauf une trame
  fixe sans aucune case dans le mois : `plan.trameAuto[id]`, ligne générée et signalée « à vérifier » (bouton « Garder
  comme trame »). Un agent de nuit ne reçoit que des nuits.
- Règles (documents « Réglementation planning ») : repos de veille après une nuit puis repos, 12 h entre deux
  postes, 48 h sur 7 jours glissants (heures après minuit sur le lendemain ; la nuit y compte 12 h effectives,
  `hNuit48`, les 50 min étant une compensation comptée dans les heures du mois), 36 h de repos par semaine, 4 repos
  sur 2 semaines dont 2 consécutifs avec un dimanche. Renfort entre unités préféré aux heures supplémentaires.
- Week-ends (règle ajoutée le 27 novembre 2026, désactivables dans « Règles » : `weEntier`, `weUnSurDeux`) : week-end =
  nuit du vendredi + samedi + dimanche. Au plus un sur deux travaillé (bloquant, à cheval sur deux mois compris) ;
  jamais coupé : samedi et dimanche ensemble, sauf nuits du vendredi et du samedi ; la nuit du vendredi seule est un
  week-end entier (alerte, pénalité 4000, non bloquante pendant la recherche). Construction : le dimanche est donné
  avec le samedi quand c'est possible ; le recuit échange aussi des week-ends entiers entre collègues.
- Temps théorique : 7 h par jour ouvré au prorata du taux (agent de nuit : 32h30/35), surchargeable par mois.
- Équilibre des heures : cible = théorique corrigé du cumul TTE (rattrapage 24 h par mois au plus) vers le
  « solde visé » de la personne.
- Vacataire : coût élevé par heure, utilisée le moins possible.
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
Généré (V1.7.0, règles de week-end actives) : 2 à 5 postes non couverts, presque tous des nuits de week-end (AP et
IDE de Kang surtout), 1 alerte (trame de So : nuits des vendredis 1er et 8, deux week-ends de suite), écart moyen 20 h.
Sans les règles de week-end : 0 poste non couvert, 0 alerte (V1.6.0). Avec un calcul 5 fois plus long : 2 à 3 postes
non couverts : le reste est structurel (3 AP par week-end, 6 AP hors trame, un week-end sur deux).
Enchaînement janvier → mars (`node tests/bench.js`, 6 graines, V1.7.0, 120 000 itérations, 2 s par mois) : non couverts
4 / 0,5 / 0,7, alertes 1,3 / 1,7 / 1,5, écart moyen à la cible 19, 4 et 6 h, dispersion des cumuls 20, 19 et 16 h.
V1.6.0 (sans règles de week-end) : 0 poste non couvert, 0 alerte, écart 21, 4 et 6 h. L'écart de mars passe de
2,4 h (V1.4.0) à 6 h car il n'y a plus de B pour compléter les heures : le manque devient du repos (RC, Rtp).
Avant V1.4.0 : So et Ely (trames fixes de nuit) restaient à 0 h dès février, d'où nuits non couvertes et cumuls qui divergeaient.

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

## Réponses de la responsable (29 novembre 2026) : règles à coder, en attente de la trame annuelle

But (29 novembre) : un générateur pour toute l'année, pas seulement janvier : dérouler la trame annuelle mois après
mois, enchaîner les compteurs (cumul, alternance des week-ends, heures annuelles de la vacataire), mesurer sur 12 mois.
Ne pas coder avant d'avoir reçu la trame prévisionnelle annuelle (cycle des week-ends et horaires prévus, validé par
les syndicats, à dérouler sur l'année) : la génération devra coller au mieux à cette trame.

- Règles incontournables : 48 h sur 7 jours glissants ; après des nuits RPV puis une récup avant de retravailler ; au
  plus 2 postes d'affilée (2 J, 2 N ou J puis N ; FC et Ext comptent comme postes), au moins 1 repos ensuite ; un
  week-end sur deux. Heures sup acceptées mais à limiter (jamais pour la vacataire).
- Pour combler un manque : renfort Néo ↔ Kang, puis vacataire, puis heures sup.
- Week-end : la nuit du vendredi seule (compte comme week-end travaillé ; nuit du jeudi + vendredi permise, pas
  vendredi + samedi), ou samedi + dimanche de même nature (2 J ou 2 N). Samedi J + dimanche N interdit.
- Cycle des week-ends : chaque agent travaille les week-ends de semaine paire ou impaire (trame annuelle), à partir
  du 9-10 janvier 2027 (avant : desiderata des fêtes). Week-end ajouté hors cycle quand il manque du monde : de
  préférence une nuit du vendredi seule, à quelqu'un dont ce n'est pas le week-end (deux week-ends de suite acceptés,
  souvent inévitables). Manque samedi + dimanche de nuit : la personne prévue la nuit du vendredi passe en samedi +
  dimanche de nuit ; celle prévue en nuit passe en jour s'il manque le jour.
- Week-end entouré de CA (CA le vendredi et le lundi) : non travaillé, compte comme non travaillé ; reporté avant ou
  après selon les manques. Cas de janvier : Mar et Ta (CA 4-8 et 11), le générateur les faisait travailler les 9-10.
- Repos : samedi/dimanche non travaillé = RH (jamais RC) ; lendemain de nuit = RPV ; Rtp (temps partiel) ; JF ; RC
  pour le reste en semaine. RsA restent affichés (comptés).
- Do : 3 jours non travaillés après des nuits, RPV compris (médecine du travail, déjà codé). Sa : jamais de nuit
  (médecine du travail), week-ends de jour, un sur deux, premier les 9-10 janvier (`weTravailRef`).
- Vacataire (Ann) : Néo seulement, jamais de nuit, jamais 2 postes d'affilée sauf samedi + dimanche, 1 week-end par
  mois, 9 postes par mois au plus, 1 000 h par an ; sert aux manques et à éviter les heures sup des autres. À ajouter :
  plafond de 9 postes et indicateur des heures cumulées sur l'année (sur 1 000 h).
- Trames fixes de nuit (So, Ely) : à respecter telles quelles (cycle de 8 semaines, trame à venir) ; les deux
  vendredis de suite de So sont un choix de l'équipe : pas d'alerte de week-end sur une trame fixe.
- Lo du 1er au 3 janvier : en récup (pas de poste au SAU), à repasser de Ext en repos.
- Rattrapage : 2 postes (24 h) par mois au plus, inchangé ; Eme garde ses heures (solde visé 65).
- Temps théorique : 7 h par jour ouvré, férié exclu (janvier 2027 = 140 h à 100 %), inchangé. Aucune compensation de
  férié travaillé. Agents de nuit : jamais de jour sur un planning généré. Arrêts maladie : plus tard (réduiront le
  théorique). 4e équipe : plus tard. Impression : sans objet pour l'instant. Sécurité / RGPD : plus tard (voir
  conversation : exemple public avec notes personnelles, à traiter quand la responsable le décidera).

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
