/* Moteur de planning du service (postes de 12 h, plusieurs unités).
   Utilisable dans le navigateur (window.Planner) et sous Node (module.exports).

   Codes d'une case : J (jour 7h-19h), N (nuit 19h-7h), B (journée de 7 h en semaine),
   suffixe « @UNITE » pour un renfort dans une autre unité (ex. J@KAN).
   Absences et repos : CA (congé annuel), FC (formation), RsA (repos souhaité), Rtp (repos temps partiel),
   RPV (repos de veille), RH, RC, JF. Préfixe « ! » : case fixée (gardée par le générateur). */
(function (root) {
  'use strict';

  var POSTES = ['J', 'N'];
  var WORK = { J: 1, N: 1, B: 1, FC: 1, Ext: 1 }; // Ext : en prêt dans un autre service (heures comptées là-bas)
  var GROUPS = { IDE: 'inf', PDE: 'inf', AP: 'ap', CADRE: 'cadre' };
  var GEN = ['', 'J', 'N', 'B', 'RPV', 'RH', 'RC']; // codes que le générateur peut remplacer
  /* Trame fixe : la ligne n'est jamais modifiée, sauf si la trame n'a pas été saisie pour le mois (plan.trameAuto[id]) :
     la ligne est alors générée comme les autres, et l'interface demande de la vérifier. */
  function trameActive(s, plan) { return !!s.trameFixe && !(plan && plan.trameAuto && plan.trameAuto[s.id]); }
  var DEFAULT_RULES = {
    hJour: 12, hNuit: 12 + 50 / 60, hNuit48: 12, hB: 7, max7j: 48, maxSuite12: 2, maxSuite: 2, maxNuitsSuite: 2,
    reposApresNuit: 2, rattrapageMax: 24, weEntier: 1, weUnSurDeux: 1, iterations: 120000, restarts: 2, essaisManque: 4
  };

  function rulesOf(r) { var o = {}, k; for (k in DEFAULT_RULES) o[k] = DEFAULT_RULES[k]; for (k in (r || {})) if (r[k] !== undefined && r[k] !== null && r[k] !== '') o[k] = r[k]; return o; }
  function parseCell(v) {
    if (!v) return { c: '', u: null, l: false };
    var s = String(v), l = s.charAt(0) === '!'; if (l) s = s.slice(1);
    var k = s.indexOf('@');
    return { c: k >= 0 ? s.slice(0, k) : s, u: k >= 0 ? s.slice(k + 1) : null, l: l };
  }
  function isWork(c) { return !!WORK[c]; }
  function groupOf(s) { return GROUPS[s.qualif] || 'inf'; }

  /* ---------- calendrier ---------- */
  function easter(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mo - 1, da);
  }
  /* Jours fériés en France (fonction publique hospitalière) ; modifiables mois par mois. */
  function holidaysDefault(y, m) {
    var e = easter(y), list = [];
    var add = function (dt) { if (dt.getMonth() + 1 === m && list.indexOf(dt.getDate()) < 0) list.push(dt.getDate()); };
    [[1, 1], [5, 1], [5, 8], [7, 14], [8, 15], [11, 1], [11, 11], [12, 25]].forEach(function (x) { add(new Date(y, x[0] - 1, x[1])); });
    [1, 39, 50].forEach(function (n) { var d = new Date(e); d.setDate(d.getDate() + n); add(d); });
    return list.sort(function (a, b) { return a - b; });
  }
  var EPOCH = Date.UTC(2024, 0, 1); // un lundi
  function absDay(y, m, d) { return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86400000); }
  function monthInfo(y, m, holidays) {
    var D = new Date(y, m, 0).getDate(), hol = holidays || [], days = [], wd = 0;
    for (var d = 1; d <= D; d++) {
      var dow = new Date(y, m - 1, d).getDay(), h = hol.indexOf(d) >= 0;
      days.push({ d: d, dow: dow, we: dow === 0 || dow === 6, hol: h, abs: absDay(y, m, d) });
      if (dow !== 0 && dow !== 6 && !h) wd++;
    }
    return { y: y, m: m, D: D, days: days, workingDays: wd };
  }

  /* ---------- roulements (cycles du prévisionnel) ----------
     cycles[id] = { nom, semaines: ['J J RH RC RH N N', …] } : une chaîne par semaine, du lundi au dimanche ; codes J, N,
     RPV, RH, RC et B (B100 : case souple, transformée en J, N ou repos selon les manques et les heures).
     Fiche : cycle (id), cycleSem = n° de semaine du cycle pendant la semaine qui contient cycleDate (fichier
     « Affectation des roulements »). Les cycles tournent sans interruption ; avant cyclesDepuis, pas de trame. */
  function absOf(str) { var p = String(str).split('-'); return absDay(+p[0], +p[1], +p[2]); }
  function lundi0(abs) { return ((abs % 7) + 7) % 7; } // 0 = lundi (EPOCH est un lundi)
  function cycleBrut(s, cycles, abs) {
    var cy = s && s.cycle && cycles && cycles[s.cycle];
    if (!cy || !cy.semaines || !cy.semaines.length || !s.cycleDate || !/^\d{4}-\d{2}-\d{2}$/.test(s.cycleDate)) return null;
    var ref = absOf(s.cycleDate); ref -= lundi0(ref);
    var L = cy.semaines.length, w = Math.floor((abs - ref) / 7), k = ((((+s.cycleSem || 1) - 1 + w) % L) + L) % L;
    return String(cy.semaines[k]).trim().split(/\s+/)[lundi0(abs)] || null;
  }
  /* Poste prévu par le cycle pour cette personne, avec ses exemptions : sans nuit (Sa), la nuit du vendredi seule devient
     samedi et dimanche de jour, les autres nuits deviennent des jours (et leur repos de veille un repos). */
  function cyclePrevu(s, opts, abs) {
    if (opts.cyclesDepuis && /^\d{4}-\d{2}-\d{2}$/.test(opts.cyclesDepuis) && abs < absOf(opts.cyclesDepuis)) return null;
    var cy = opts.cycles, c = cycleBrut(s, cy, abs); if (!c) return null;
    if (s.nuits === 'non' && !s.agentNuit) {
      var vendSeul = function (x) { return lundi0(x) === 4 && cycleBrut(s, cy, x) === 'N' && cycleBrut(s, cy, x + 1) !== 'N'; };
      if (vendSeul(abs)) return 'RC';
      if (lundi0(abs) === 5 && vendSeul(abs - 1)) return 'J';
      if (lundi0(abs) === 6 && vendSeul(abs - 2)) return 'J';
      if (c === 'N') return 'J';
      if (c === 'RPV') return 'RC';
    }
    return c;
  }

  /* Temps théorique du mois : 7 h par jour ouvré au prorata du taux (32h30/35 pour un agent de nuit). */
  function theoretical(s, info, plan) {
    var o = plan && plan.theo && plan.theo[s.id];
    if (o !== undefined && o !== null && o !== '') return +o;
    return Math.round(info.workingDays * 7 * (+s.taux || 0) / 100 * (s.agentNuit ? 32.5 / 35 : 1) * 100) / 100;
  }
  function hoursOf(code, s, R) {
    if (code === 'J') return R.hJour;
    if (code === 'N') return R.hNuit;
    if (code === 'B' || code === 'CA') return R.hB * (+s.taux || 100) / 100;
    if (code === 'FC') return 7;
    return 0;
  }

  /* ---------- état ---------- */
  function prevTail(s, prev) {
    if (!prev || !prev.cells) return { known: false, codes: [], days: [] };
    var pi = monthInfo(prev.year, prev.month, prev.holidays), src = prev.cells[s.id] || {}, codes = [], days = [];
    for (var d = Math.max(1, pi.D - 13); d <= pi.D; d++) { codes.push(parseCell(src[d]).c); days.push(pi.days[d - 1]); }
    return { known: true, codes: codes, days: days };
  }
  function buildState(opts) {
    var R = rulesOf(opts.rules), info = monthInfo(opts.year, opts.month, opts.holidays), plan = opts.plan || {};
    var cells = opts.cells || plan.cells || {}, carry = opts.carry || {};
    var units = opts.units || [];
    var people = (opts.staff || []).filter(function (s) { return groupOf(s) !== 'cadre'; }).map(function (s) {
      var src = cells[s.id] || {}, row = [], unit = [], lock = [], proj = [], tr = trameActive(s, plan), duCycle = [];
      for (var d = 1; d <= info.D; d++) {
        var pc = parseCell(src[d]), pr = cyclePrevu(s, opts, info.days[d - 1].abs);
        proj.push(pr); duCycle.push(null);
        // Trame fixe avec cycle : les jours non saisis suivent le cycle (So, Ely), sans modification
        if (tr && !pc.c && pr && (pr === 'J' || pr === 'N' || pr === 'RPV')) { duCycle[d - 1] = pr; if (pr !== 'RPV') pc = { c: pr, u: null, l: false }; }
        row.push(pc.c); unit.push(pc.u); lock.push(tr || pc.l || GEN.indexOf(pc.c) < 0);
      }
      var theo = theoretical(s, info, plan), cum = +carry[s.id] || 0, aim = +s.soldeVise || 0;
      var catchUp = Math.max(-R.rattrapageMax, Math.min(R.rattrapageMax, cum - aim));
      var pre = prevTail(s, opts.prev);
      var weT = s.weekendsTous ? weTravailRef(s, pre, info, src, plan) : null;
      return { s: s, g: groupOf(s), home: s.unite, poly: s.polyvalence || [], row: row, unit: unit, lock: lock, theo: theo,
        target: s.vacataire ? 0 : Math.max(0, theo - catchUp), pre: pre, all: pre.days.concat(info.days),
        rest: +s.reposApresNuit > 0 ? +s.reposApresNuit : R.reposApresNuit, wH: s.prioriteHeures ? 6 : 2, weTravail: weT,
        proj: proj.some(Boolean) ? proj : null, duCycle: duCycle, trame: tr };
    });
    return { R: R, info: info, units: units, people: people };
  }

  /* Week-ends travaillés un sur deux : samedi de référence (jour absolu). Réglage de la fiche (weTravailRef), sinon le
     dernier week-end travaillé de jour à la fin du mois précédent, sinon la parité qui heurte le moins les congés et
     demandes déjà posés sur les week-ends du mois. Ne dépend que de données fixes : génération et contrôle concordent. */
  function weTravailRef(s, pre, info, src, plan) {
    if (s.weTravailRef && /^\d{4}-\d{2}-\d{2}$/.test(s.weTravailRef)) { var p = s.weTravailRef.split('-'); return absDay(+p[0], +p[1], +p[2]); }
    for (var i = pre.days.length - 2; i >= 0; i--) if (pre.days[i].dow === 6 && pre.codes[i] === 'J' && pre.codes[i + 1] === 'J') return pre.days[i].abs;
    var sat = info.days.filter(function (d) { return d.dow === 6; })[0]; if (!sat) return null;
    var cout = [0, 0];
    info.days.forEach(function (d) {
      if (!d.we) return; var pc = parseCell(src[d.d]); if (!pc.c || GEN.indexOf(pc.c) >= 0) return; // seules les cases fixes comptent
      var w = weekParity(d, sat.abs); if (pc.c !== 'J') cout[w]++; else cout[1 - w]++;
    });
    return cout[1] < cout[0] ? sat.abs + 7 : sat.abs;
  }

  /* ---------- règles d'une personne ----------
     Renvoie la pénalité de la ligne ; si out est un tableau, y ajoute les alertes. */
  var HARD = 100000;
  function checkRow(st, a, row, unit, out) {
    var R = st.R, info = st.info, s = a.s, D = info.D, pen = 0;
    var full = a.pre.codes.concat(row), off = a.pre.codes.length, days = a.all, F = full.length;
    var dayNo = function (i) { return i - off + 1; };
    var issue = function (lvl, i, txt, p) { pen += p; if (out) out.push({ lvl: lvl, d: Math.max(1, dayNo(i)), sid: s.id, txt: txt }); };
    var work = function (i) { return i >= 0 && i < F && isWork(full[i]); };
    var restDay = function (i) { return i >= 0 && i < F && !isWork(full[i]) && !(i > 0 && full[i - 1] === 'N'); }; // repos hors repos de veille
    var i, j, k;
    // Nuits : repos de veille puis repos ; pas plus de maxNuitsSuite nuits d'affilée
    var nRun = 0;
    for (i = 0; i < F; i++) {
      if (full[i] === 'N') {
        nRun++;
        if (nRun > R.maxNuitsSuite && i >= off) issue('err', i, 'Plus de ' + R.maxNuitsSuite + ' nuits d’affilée', HARD);
        if (full[i + 1] !== 'N') for (k = 1; k <= a.rest; k++) { j = i + k; if (j < F && j >= off && work(j)) { issue('err', j, k === 1 ? 'Travail le lendemain d’une nuit (repos de veille obligatoire)' : 'Moins de ' + a.rest + ' jours de repos après les nuits', HARD); break; } }
        // Le lendemain d'une nuit est toujours un RPV : jamais de congé annuel (réponse du 30 novembre 2026)
        if (full[i + 1] === 'CA' && i + 1 >= off) issue('err', i + 1, 'Congé le lendemain d’une nuit (repos de veille obligatoire : nuit à échanger contre un jour)', HARD);
        // Repos souhaité le lendemain d'une nuit : au cas par cas (réponse du 30 novembre) ; le générateur l'évite,
        // une nuit posée à la main est acceptée sans alerte
        if (full[i + 1] === 'RsA' && i >= off && !a.lock[i - off]) issue('warn', i + 1, 'Nuit la veille d’un repos souhaité (le RsA devient le repos de veille)', 300);
      } else nRun = 0;
    }
    // Jours de travail d'affilée
    var run = 0, run12 = 0;
    for (i = 0; i < F; i++) {
      if (work(i)) { run++; if (full[i] === 'J' || full[i] === 'N') run12++; else run12 = 0; } else { run = 0; run12 = 0; }
      if (i >= off && run > R.maxSuite) issue('err', i, 'Plus de ' + R.maxSuite + ' jours de travail d’affilée', HARD);
      if (i >= off && run12 > R.maxSuite12) issue('err', i, 'Plus de ' + R.maxSuite12 + ' postes de 12 h d’affilée', HARD);
    }
    // 48 h sur 7 jours glissants (les heures après minuit comptent pour le jour suivant)
    var h = new Array(F + 1).fill(0);
    for (i = 0; i < F; i++) {
      var c = full[i];
      // La nuit compte 12 h effectives pour les 48 h (les 50 min de plus sont une compensation, comptée dans les heures du mois)
      if (c === 'N') { h[i] += 5; h[i + 1] += R.hNuit48 - 5; } else if (isWork(c)) h[i] += hoursOf(c, s, R);
    }
    for (i = Math.max(off, 6); i < F; i++) {
      var sum = 0; for (k = i - 6; k <= i; k++) sum += h[k];
      if (sum > R.max7j + 0.01) issue('err', i, Math.round(sum * 10) / 10 + ' h sur 7 jours (max ' + R.max7j + ' h)', HARD);
    }
    // Repos hebdomadaire : au moins un vrai jour de repos (36 h) par semaine ; 4 repos sur 2 semaines dont 2 consécutifs avec un dimanche
    var weeks = {};
    for (i = 0; i < F; i++) { var w = Math.floor(days[i].abs / 7); (weeks[w] = weeks[w] || []).push(i); }
    Object.keys(weeks).forEach(function (w) {
      var idx = weeks[w]; if (idx.length < 7 || idx[6] < off) return;
      if (!idx.some(restDay)) issue('err', idx[6], 'Pas de repos de 36 h dans la semaine', HARD);
      if (+w % 2 === 1 && weeks[+w - 1] && weeks[+w - 1].length === 7) {
        var two = weeks[+w - 1].concat(idx), nb = two.filter(restDay).length;
        if (nb < 4) issue('err', idx[6], nb + ' jour(s) de repos sur 2 semaines (minimum 4)', HARD);
        var pair = two.some(function (x) { return days[x].dow === 0 && restDay(x) && (restDay(x - 1) || restDay(x + 1)); });
        if (!pair && !s.derogationDimanche) issue('err', idx[6], 'Pas de repos de 2 jours avec un dimanche sur 2 semaines', HARD);
      }
    });
    // Particularités de la personne
    var nights = 0, we = 0, thursdays = {};
    for (i = off; i < F; i++) {
      var code = full[i], d = days[i], di = i - off, u = unit ? unit[di] : null, wk = work(i);
      if (code === 'N') nights++;
      if (!wk) continue;
      if (code === 'N' && s.nuits === 'non' && !a.lock[di]) issue('err', i, 'Pas de nuit pour cette personne', HARD);
      if (s.agentNuit && code !== 'N' && code !== 'FC' && !a.lock[di]) issue('err', i, 'Agent de nuit : pas de poste de jour', HARD);
      if (code === 'B' && (d.we || d.hol) && !a.lock[di]) issue('err', i, 'Journée de 7 h hors semaine', HARD);
      if (s.joursAutorises && s.joursAutorises.length && s.joursAutorises.indexOf(d.dow) < 0 && !a.lock[di]) issue('err', i, 'Jour non travaillé par cette personne', HARD);
      var dw = s.desirs && s.desirs[d.dow];
      if (dw && dw.indexOf(code) >= 0 && !a.lock[di]) issue('err', i, code + ' exclu le ' + ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][d.dow], HARD);
      if (s.maxParJour) { var mx = s.maxParJour[d.dow]; if (mx !== undefined) { thursdays[d.dow] = (thursdays[d.dow] || 0) + 1; if (thursdays[d.dow] > mx) issue('err', i, 'Plus de ' + mx + ' fois ce jour de la semaine dans le mois', HARD); } }
      if (u && u !== a.home && a.poly.indexOf(u) < 0) issue('err', i, 'Pas polyvalente pour cette unité', HARD);
      if (s.pasDeuxPostes && i > 0 && work(i - 1)) {
        var both = full[i - 1] === 'J' && code === 'J';
        if (s.pasDeuxPostes === 'jour' ? both : !(d.we && days[i - 1].we)) issue('err', i, s.pasDeuxPostes === 'jour' ? 'Deux postes de jour d’affilée' : 'Deux postes d’affilée hors week-end', HARD);
      }
      if (s.weRef && (d.we) && weekParity(d, s.weRef) !== 0 && !a.lock[di]) issue('err', i, 'Week-end de garde des enfants (alternance)', HARD);
      if (a.weTravail !== null && d.we && weekParity(d, a.weTravail) !== 0 && !a.lock[di]) issue('warn', i, 'Week-end de repos (un week-end sur deux travaillé)', 900);
    }
    // « Tous les week-ends travaillés » = un week-end sur deux, samedi et dimanche de jour
    if (a.weTravail !== null) for (i = off; i < F; i++) {
      var dd = days[i]; if (!dd.we || weekParity(dd, a.weTravail) !== 0 || a.lock[i - off]) continue;
      if (full[i] !== 'J') issue('warn', i, 'Week-end à travailler de jour (un sur deux)', 900);
    }
    // Week-ends (nuit du vendredi, samedi, dimanche), réponses de la responsable du 29 novembre 2026 :
    // - travaillé = nuit du vendredi, ou travail le samedi ou le dimanche ;
    // - forme : la nuit du vendredi seule (samedi de veille, dimanche libre ; nuit du jeudi permise), ou samedi et
    //   dimanche du même poste (2 jours ou 2 nuits). Forme incorrecte : non bloquante pendant la recherche, plus
    //   coûteuse qu'un week-end ajouté (12000 contre 9000 : « jamais de week-end coupé »), moins qu'un poste vide ;
    // - au plus un sur deux. Week-end ajouté quand il manque du monde : de préférence une nuit du vendredi seule
    //   (alerte légère), sinon alerte forte ; les trames fixes (So, Ely) ne sont pas contrôlées ;
    // - week-end entre deux congés (CA le vendredi et le lundi) : jamais travaillé.
    var sams = [];
    for (i = 0; i < F; i++) if (days[i].dow === 6) sams.push(i);
    var nat = function (x) { return full[x] === 'N' ? 'N' : 'J'; };
    var vendN = function (x) { return x > 0 && full[x - 1] === 'N'; };
    var weTrav = function (x) { return vendN(x) || work(x) || work(x + 1); };
    var vendSeul = function (x) { return vendN(x) && !work(x) && !work(x + 1); };
    var forme = function (x) {
      if (!weTrav(x) || x + 1 >= F) return '';
      if (vendN(x)) return vendSeul(x) ? '' : 'Week-end : la nuit du vendredi se fait seule (pas de nuit le samedi)';
      if (work(x) !== work(x + 1)) return 'Week-end coupé (samedi et dimanche à travailler ensemble)';
      return nat(x) === nat(x + 1) ? '' : 'Week-end : samedi et dimanche du même poste (2 jours ou 2 nuits)';
    };
    sams.forEach(function (x, k) {
      var dansMois = x + 1 >= off, t = weTrav(x), lieu = Math.max(x, off);
      if (dansMois && x >= off && t) we++;
      if (!dansMois) return;
      if (x >= 1 && x + 2 < F && full[x - 1] === 'CA' && full[x + 2] === 'CA' && (work(x) || work(x + 1))) issue('err', lieu, 'Week-end entre deux semaines de congés (CA le vendredi et le lundi) : non travaillé', HARD);
      if (a.trame) return;
      var fm = forme(x); if (+R.weEntier && t && fm) issue('err', lieu, fm, 12000);
      if (+R.weUnSurDeux && k > 0 && t && weTrav(sams[k - 1])) {
        if (vendSeul(x) || vendSeul(sams[k - 1])) issue('warn', lieu, 'Deux week-ends de suite (week-end ajouté : nuit du vendredi seule)', 3000);
        else issue('err', lieu, 'Deux week-ends de suite travaillés (au plus un sur deux)', 9000);
      }
    });
    if (s.maxWE !== undefined && s.maxWE !== null && s.maxWE !== '' && we > +s.maxWE) issue('err', off, we + ' week-ends travaillés (max ' + s.maxWE + ')', HARD);
    if (+s.maxPostes > 0) {
      var np = 0; for (i = 0; i < D; i++) if (row[i] === 'J' || row[i] === 'N') np++;
      if (np > +s.maxPostes) issue('err', off + D - 1, np + ' postes dans le mois (max ' + s.maxPostes + ')', HARD);
    }
    // Écarts au cycle du prévisionnel : poste prévu déplacé ou enlevé, travail sur un repos prévu (B100 : libre)
    if (a.proj) for (i = 0; i < D; i++) {
      var pr = a.proj[i]; if (!pr || a.lock[i]) continue;
      if (pr === 'J' || pr === 'N') { if (row[i] !== pr) pen += 250; }
      else if (pr !== 'B' && isWork(row[i])) pen += 400;
    }
    // Préférences de nuits
    if (s.nuits === 'moins') pen += 70 * nights;
    if (s.nuits === 'plus') pen -= 50 * nights;
    // Heures du mois
    var hrs = 0;
    for (i = 0; i < D; i++) hrs += hoursOf(row[i], s, R);
    // Vacataire : pour les manques et pour éviter les heures supplémentaires des autres (renfort d'abord, puis
    // vacataire, puis heures sup) ; au-delà de la cible, chaque heure coûte en plus de l'écart.
    if (s.vacataire) pen += 50 * hrs;
    else { var dev = hrs - a.target; pen += a.wH * dev * dev + (dev > 0 ? 40 * dev : 0); }
    // Petits confort : éviter les postes isolés, renfort plutôt que rien mais coûte un peu
    for (i = off; i < F; i++) {
      if ((full[i] === 'J' || full[i] === 'N') && !work(i - 1) && !work(i + 1) && i + 1 < F) pen += 12;
      if (unit && unit[i - off] && unit[i - off] !== a.home) pen += 15;
    }
    return pen;
  }
  function weekParity(d, ref) {
    var p = String(ref).split('-'), r = typeof ref === 'number' ? ref : absDay(+p[0], +p[1], +p[2]);
    var w = Math.floor((d.abs - (d.dow === 0 ? 1 : 0) - r) / 7); // le dimanche appartient au week-end de la veille
    return ((w % 2) + 2) % 2;
  }

  /* ---------- couverture ---------- */
  function needOf(st, U, G, P, day) {
    var u = st.units.filter(function (x) { return x.id === U; })[0]; if (!u) return 0;
    var b = (u.besoins || {})[G] || {}; return +b[P] || 0;
  }
  function coverDay(st, rows, units, di) {
    var o = {};
    st.people.forEach(function (a, p) {
      var c = rows[p][di]; if (c !== 'J' && c !== 'N') return;
      var U = units[p][di] || a.home, k = U + '|' + a.g + '|' + c; o[k] = (o[k] || 0) + 1;
    });
    return o;
  }
  var MANQUE = 40000;
  function manquants(st, rows, units, di) {
    var cov = coverDay(st, rows, units, di), n = 0;
    st.units.forEach(function (u) { ['inf', 'ap'].forEach(function (G) { POSTES.forEach(function (P) { n += Math.max(0, needOf(st, u.id, G, P) - (cov[u.id + '|' + G + '|' + P] || 0)); }); }); });
    return n;
  }
  function coverPen(st, rows, units, di) {
    var cov = coverDay(st, rows, units, di), pen = 0, day = st.info.days[di];
    st.units.forEach(function (u) { ['inf', 'ap'].forEach(function (G) { POSTES.forEach(function (P) {
      var need = needOf(st, u.id, G, P, day), have = cov[u.id + '|' + G + '|' + P] || 0;
      // Poste non couvert : impératif n° 1 (réponse du 30 novembre 2026), plus coûteux que toute règle souple
      // (week-end ajouté, forme du week-end, heures, cycle), moins qu'une règle bloquante (HARD)
      if (have < need) pen += MANQUE * (need - have); else if (have > need) pen += 600 * (have - need);
    }); }); });
    return pen;
  }

  /* ---------- générateur ---------- */
  function rng(seed) { var x = (seed >>> 0) || 1; return function () { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1e9) / 1e9; }; }

  function generate(opts) {
    var st = buildState(opts), R = st.R, D = st.info.D, P = st.people, rand = rng(opts.seed || Date.now());
    var best = null;
    // Essais supplémentaires (essaisManque) tant qu'un poste reste non couvert
    var nbEssais = Math.max(1, R.restarts), manque = function (r) { var n = 0; for (var i = 0; i < D; i++) n += manquants(st, r.rows, r.units, i); return n; };
    for (var rs = 0; rs < nbEssais + Math.max(0, +R.essaisManque || 0); rs++) {
      if (rs >= nbEssais && manque(best) === 0) break;
      var res = solve(st, rand);
      if (!best || res.score < best.score) best = res;
    }
    var cells = {};
    (opts.staff || []).forEach(function (s) {
      var src = (opts.cells || {})[s.id] || {}, o = {};
      Object.keys(src).forEach(function (d) { var pc = parseCell(src[d]); if (trameActive(s, opts.plan) || pc.l || GEN.indexOf(pc.c) < 0) o[d] = src[d]; });
      cells[s.id] = o;
    });
    P.forEach(function (a, p) {
      var o = cells[a.s.id];
      for (var i = 0; i < D; i++) {
        if (a.lock[i]) { if (a.duCycle[i]) o[i + 1] = a.duCycle[i]; continue; } // trame fixe non saisie : suit le cycle
        var c = best.rows[p][i], u = best.units[p][i];
        if (isWork(c)) o[i + 1] = c + (u && u !== a.home ? '@' + u : '');
        else if (i > 0 ? best.rows[p][i - 1] === 'N' : a.pre.codes[a.pre.codes.length - 1] === 'N') o[i + 1] = 'RPV';
      }
    });
    return { cells: cells, score: best.score };
  }

  function solve(st, rand) {
    var R = st.R, D = st.info.D, P = st.people, days = st.info.days;
    var rows = P.map(function (a) { return a.row.map(function (c, i) { return a.lock[i] ? c : ''; }); });
    var units = P.map(function (a) { return a.unit.map(function (u, i) { return a.lock[i] ? u : null; }); });
    var pPen = P.map(function (a, p) { return checkRow(st, a, rows[p], units[p]); });
    var dPen = days.map(function (d, i) { return coverPen(st, rows, units, i); });
    function domain(a, i) {
      // Pas de B : le « B100 » du prévisionnel n'est qu'une case provisoire, transformée en jour, nuit ou repos
      var nuit = !!a.s.agentNuit, o = nuit ? ['', 'N'] : ['', 'J', 'N'];
      a.poly.forEach(function (U) { if (st.units.some(function (u) { return u.id === U; })) { if (!nuit) o.push('J@' + U); o.push('N@' + U); } });
      return o;
    }
    function set(p, i, v) { var k = v.indexOf('@'); rows[p][i] = k >= 0 ? v.slice(0, k) : v; units[p][i] = k >= 0 ? v.slice(k + 1) : null; }
    function get(p, i) { return rows[p][i] + (units[p][i] ? '@' + units[p][i] : ''); }
    var total = pPen.reduce(function (x, y) { return x + y; }, 0) + dPen.reduce(function (x, y) { return x + y; }, 0);

    // Cycle du prévisionnel posé d'abord (postes J et N prévus ; les B100 restent libres), puis, personne par personne,
    // retrait des postes prévus qui enfreignent une règle bloquante (congé posé, exemption, jours non travaillés…).
    P.forEach(function (a, p) {
      if (!a.proj) return;
      for (var i = 0; i < D; i++) if (!a.lock[i] && (a.proj[i] === 'J' || a.proj[i] === 'N')) set(p, i, a.proj[i]);
      // Corrections essayées : une nuit changée en jour (nuit avant un congé : la collègue de jour pourra la reprendre),
      // un samedi et un dimanche de nuit changés en jours, le retrait d'un jour, ou d'un samedi et de son dimanche
      // ensemble (un week-end ne se défait pas à moitié)
      var lots = [], jourOk = !a.s.agentNuit;
      for (var j = 0; j < D; j++) {
        if (a.lock[j] || !rows[p][j]) continue;
        var we2 = days[j].dow === 6 && j + 1 < D && !a.lock[j + 1] && rows[p][j + 1];
        if (jourOk && rows[p][j] === 'N') { lots.push([[j, 'J']]); if (we2 && rows[p][j + 1] === 'N') lots.push([[j, 'J'], [j + 1, 'J']]); }
        lots.push([[j, '']]); if (we2) lots.push([[j, ''], [j + 1, '']]);
      }
      var pen = checkRow(st, a, rows[p], units[p]), garde = 0;
      while (pen >= HARD && garde++ < D) {
        var bl = null, bp = pen;
        lots.forEach(function (l) {
          if (l.some(function (x) { return !rows[p][x[0]] || rows[p][x[0]] === x[1]; })) return;
          var v = l.map(function (x) { return get(p, x[0]); }); l.forEach(function (x) { set(p, x[0], x[1]); });
          var q = checkRow(st, a, rows[p], units[p]); l.forEach(function (x, n) { set(p, x[0], v[n]); });
          if (q < bp && q <= pen - HARD / 2) { bp = q; bl = l; } // seulement s'il lève une règle bloquante
        });
        if (!bl) break; bl.forEach(function (x) { set(p, x[0], x[1]); }); pen = bp;
      }
      pPen[p] = pen;
    });

    // Week-ends à travailler (un sur deux) posés d'abord : le reste du planning s'organise autour
    P.forEach(function (a, p) {
      if (a.weTravail === null) return;
      for (var i = 0; i < D; i++) {
        if (days[i].dow !== 6 || weekParity(days[i], a.weTravail) !== 0) continue;
        var we2 = [i, i + 1].filter(function (x) { return x < D && !a.lock[x] && !rows[p][x]; }); if (!we2.length) continue;
        we2.forEach(function (x) { set(p, x, 'J'); }); var pen = checkRow(st, a, rows[p], units[p]);
        if (pen >= HARD) we2.forEach(function (x) { set(p, x, ''); }); else pPen[p] = pen;
      }
    });
    // Construction gloutonne : chaque besoin du jour, par la personne la plus en retard d'heures
    var hrs = P.map(function () { return 0; });
    for (var i = 0; i < D; i++) {
      st.units.forEach(function (u) { ['inf', 'ap'].forEach(function (G) { POSTES.forEach(function (Pc) {
        var need = needOf(st, u.id, G, Pc, days[i]);
        for (var n = 0; n < need; n++) {
          var cov = coverDay(st, rows, units, i)[u.id + '|' + G + '|' + Pc] || 0; if (cov >= need) return;
          var bestP = -1, bestS = Infinity, bestDim = false;
          // Samedi : on essaie de donner aussi le dimanche (même poste) à la même personne, pour ne pas couper le week-end
          var dim = days[i].dow === 6 && i + 1 < D && (coverDay(st, rows, units, i + 1)[u.id + '|' + G + '|' + Pc] || 0) < needOf(st, u.id, G, Pc, days[i + 1]);
          P.forEach(function (a, p) {
            if (a.g !== G || a.lock[i] || rows[p][i]) return;
            if (a.home !== u.id && a.poly.indexOf(u.id) < 0) return;
            var v = Pc + (a.home !== u.id ? '@' + u.id : ''), avec = dim && !a.lock[i + 1] && !rows[p][i + 1];
            [avec, false].forEach(function (d2) {
              if (d2 === false && avec && bestP === p && bestDim) return;
              set(p, i, v); if (d2) set(p, i + 1, v);
              var pen = checkRow(st, a, rows[p], units[p]);
              set(p, i, ''); if (d2) set(p, i + 1, '');
              if (pen >= HARD) return;
              var sc = pen - pPen[p] + (a.s.vacataire ? 400 : 0) + rand() * 20 - (d2 ? 30 : 0);
              if (sc < bestS) { bestS = sc; bestP = p; bestDim = d2; }
            });
          });
          if (bestP >= 0) {
            var vb = Pc + (P[bestP].home !== u.id ? '@' + u.id : '');
            set(bestP, i, vb); if (bestDim) set(bestP, i + 1, vb);
            pPen[bestP] = checkRow(st, P[bestP], rows[bestP], units[bestP]);
          }
        }
      }); }); });
    }
    dPen = days.map(function (d, i) { return coverPen(st, rows, units, i); });
    total = pPen.reduce(function (x, y) { return x + y; }, 0) + dPen.reduce(function (x, y) { return x + y; }, 0);

    // Recuit simulé
    var free = []; P.forEach(function (a, p) { for (var i = 0; i < D; i++) if (!a.lock[i]) free.push([p, i]); });
    if (!free.length) return { rows: rows, units: units, score: total };
    var N = R.iterations, T0 = 300, T1 = 1, bestScore = total, bestRows = rows.map(function (r) { return r.slice(); }), bestUnits = units.map(function (r) { return r.slice(); });
    for (var it = 0; it < N; it++) {
      var T = T0 * Math.pow(T1 / T0, it / N), mv = rand(), f = free[Math.floor(rand() * free.length)], p = f[0], i = f[1], a = P[p];
      var undo = [], touchedP = {}, touchedD = {};
      if (mv < 0.5) {
        var dom = domain(a, i), v = dom[Math.floor(rand() * dom.length)];
        if (a.proj && rand() < 0.3) { var pj = a.proj[i]; v = pj === 'J' || pj === 'N' ? (a.s.agentNuit && pj === 'J' ? '' : pj) : ''; } // retour au cycle
        if (v === get(p, i)) continue;
        undo.push([p, i, get(p, i)]); set(p, i, v); touchedP[p] = 1; touchedD[i] = 1;
      } else if (mv < 0.56) { // forme d'un week-end : rien, nuit du vendredi seule, samedi et dimanche de jour ou de nuit
        var sa1 = i; while (sa1 < D && days[sa1].dow !== 6) sa1++; if (sa1 >= D) continue;
        var formes = a.s.agentNuit || a.s.nuits === 'non' ? (a.s.agentNuit ? ['-', 'V', 'NN'] : ['-', 'JJ']) : ['-', 'V', 'JJ', 'NN'];
        var fo = formes[Math.floor(rand() * formes.length)], ve = sa1 - 1, di1 = sa1 + 1 < D ? sa1 + 1 : -1;
        var cible = {}; cible[sa1] = fo === 'JJ' ? 'J' : fo === 'NN' ? 'N' : ''; if (di1 >= 0) cible[di1] = cible[sa1];
        if (ve >= 0 && !a.lock[ve]) cible[ve] = fo === 'V' ? 'N' : (rows[p][ve] === 'N' ? '' : get(p, ve));
        else if (fo === 'V') continue;
        var ks = Object.keys(cible).map(Number);
        if (ks.some(function (x) { return a.lock[x]; }) || ks.every(function (x) { return get(p, x) === cible[x]; })) continue;
        ks.forEach(function (x) { undo.push([p, x, get(p, x)]); set(p, x, cible[x]); touchedD[x] = 1; }); touchedP[p] = 1;
      } else if (mv < 0.62) { // échanger un week-end entier (vendredi, samedi, dimanche) avec une collègue du même groupe
        var q2 = Math.floor(rand() * P.length), b2 = P[q2]; if (q2 === p || b2.g !== a.g) continue;
        var sa = i; while (sa < D && days[sa].dow !== 6) sa++; if (sa >= D) continue;
        var jw = [sa - 1, sa, sa + 1].filter(function (x) { return x >= 0 && x < D; });
        if (jw.some(function (x) { return a.lock[x] || b2.lock[x]; })) continue;
        var ad = function (v, b) { var k = v.indexOf('@'); if (k < 0) return v && b.home !== a.home && v !== 'B' ? v + '@' + a.home : v; var U = v.slice(k + 1); return U === b.home ? v.slice(0, k) : v; };
        var va = jw.map(function (x) { return get(p, x); }), vb = jw.map(function (x) { return get(q2, x); });
        if (va.join() === vb.join()) continue;
        jw.forEach(function (x, n) { undo.push([p, x, va[n]], [q2, x, vb[n]]); set(p, x, ad(vb[n], a)); set(q2, x, ad(va[n], b2)); touchedD[x] = 1; });
        touchedP[p] = 1; touchedP[q2] = 1;
      } else if (mv < 0.85) { // échange avec une collègue du même groupe le même jour
        var q = Math.floor(rand() * P.length); if (q === p || P[q].g !== a.g || P[q].lock[i]) continue;
        var vp = get(p, i), vq = get(q, i); if (vp === vq) continue;
        var adapt = function (v, b) { var k = v.indexOf('@'); if (k < 0) return v && b.home !== a.home && v !== 'B' ? v + '@' + a.home : v; var U = v.slice(k + 1); return U === b.home ? v.slice(0, k) : v; };
        undo.push([p, i, vp], [q, i, vq]); set(p, i, adapt(vq, a)); set(q, i, adapt(vp, P[q])); touchedP[p] = 1; touchedP[q] = 1; touchedD[i] = 1;
      } else { // déplacer un jour de la même personne
        var j = Math.floor(rand() * D); if (j === i || a.lock[j]) continue;
        var vi = get(p, i), vj = get(p, j); if (vi === vj) continue;
        undo.push([p, i, vi], [p, j, vj]); set(p, i, vj); set(p, j, vi); touchedP[p] = 1; touchedD[i] = 1; touchedD[j] = 1;
      }
      var delta = 0, newP = {}, newD = {};
      Object.keys(touchedP).forEach(function (x) { newP[x] = checkRow(st, P[x], rows[x], units[x]); delta += newP[x] - pPen[x]; });
      Object.keys(touchedD).forEach(function (x) { newD[x] = coverPen(st, rows, units, +x); delta += newD[x] - dPen[x]; });
      if (delta <= 0 || rand() < Math.exp(-delta / T)) {
        Object.keys(newP).forEach(function (x) { pPen[x] = newP[x]; }); Object.keys(newD).forEach(function (x) { dPen[x] = newD[x]; });
        total += delta;
        if (total < bestScore) { bestScore = total; bestRows = rows.map(function (r) { return r.slice(); }); bestUnits = units.map(function (r) { return r.slice(); }); }
      } else for (var z = undo.length - 1; z >= 0; z--) set(undo[z][0], undo[z][1], undo[z][2]);
    }
    return { rows: bestRows, units: bestUnits, score: bestScore };
  }

  /* ---------- évaluation ---------- */
  function evaluate(opts) {
    var st = buildState(opts), R = st.R, D = st.info.D, P = st.people, issues = [];
    var rows = P.map(function (a) { return a.row; }), units = P.map(function (a) { return a.unit; });
    var people = P.map(function (a, p) {
      var out = []; checkRow(st, a, rows[p], units[p], out);
      out.forEach(function (x) { if (x.lvl === 'err' || x.lvl === 'warn') issues.push(x); });
      var hrs = 0, n = 0, j = 0, b = 0, we = 0, sun = 0, renf = 0;
      for (var i = 0; i < D; i++) {
        var c = rows[p][i]; hrs += hoursOf(c, a.s, R);
        if (c === 'N') n++; if (c === 'J') j++; if (c === 'B') b++;
        if (isWork(c) && units[p][i] && units[p][i] !== a.home) renf++;
        if (isWork(c) && st.info.days[i].dow === 0) sun++;
        if (st.info.days[i].dow === 6 && (isWork(c) || (i + 1 < D && isWork(rows[p][i + 1])) || (i > 0 ? rows[p][i - 1] : a.pre.codes[a.pre.codes.length - 1]) === 'N')) we++;
      }
      if (st.info.days[0].dow === 0 && isWork(rows[p][0]) && !(a.pre.known && (isWork(a.pre.codes[a.pre.codes.length - 1]) || a.pre.codes[a.pre.codes.length - 2] === 'N'))) we++;
      // Écarts au cycle : poste prévu non tenu ou changé, poste ajouté sur un repos prévu (hors congés, demandes, cases fixées)
      var ecarts = 0;
      if (a.proj && !a.trame) for (i = 0; i < D; i++) {
        var pr = a.proj[i], cc = rows[p][i]; if (!pr || (a.lock[i] && cc && !isWork(cc))) continue;
        if ((pr === 'J' || pr === 'N') ? cc !== pr : pr !== 'B' && isWork(cc)) ecarts++;
      }
      return { id: a.s.id, hours: Math.round(hrs * 100) / 100, theo: a.theo, target: a.target, balance: Math.round((hrs - a.theo) * 100) / 100,
        nights: n, jours: j, b: b, we: we, sundays: sun, renforts: renf, ecarts: ecarts, cycle: !!a.proj };
    });
    var cover = [], missing = 0, excess = 0;
    for (var i = 0; i < D; i++) {
      var cov = coverDay(st, rows, units, i), o = {};
      st.units.forEach(function (u) { ['inf', 'ap'].forEach(function (G) { POSTES.forEach(function (Pc) {
        var need = needOf(st, u.id, G, Pc, st.info.days[i]); if (!need) return;
        var have = cov[u.id + '|' + G + '|' + Pc] || 0, k = u.id + '|' + G + '|' + Pc; o[k] = { have: have, need: need };
        if (have < need) { missing += need - have; issues.push({ lvl: 'err', d: i + 1, txt: (Pc === 'J' ? 'Jour' : 'Nuit') + ' ' + u.nom + ' (' + (G === 'ap' ? 'AP' : 'IDE/PDE') + ') : ' + have + ' / ' + need }); }
        else if (have > need) excess += have - need;
      }); }); });
      cover.push(o);
    }
    issues.sort(function (x, y) { return x.d - y.d; });
    var ecarts = people.reduce(function (t, x) { return t + x.ecarts; }, 0);
    return { info: st.info, people: people, cover: cover, missing: missing, excess: excess, issues: issues, ecarts: ecarts };
  }

  /* ---------- nature des repos ----------
     Chaque jour non travaillé du planning rendu doit porter son code : RH (repos hebdomadaire), Rtp (temps partiel),
     JF (férié), RC (repos compensateur) ; le lendemain d'une nuit reste RPV. Calculé à partir du planning (rien n'est
     enregistré) : les codes posés à la main sont gardés et comptés.
     - RH : 2 par semaine du lundi au dimanche, de préférence le dimanche puis le samedi, et accolés à un autre repos ;
       semaine coupée par un mois non planifié : au prorata des jours connus.
     - Rtp : temps partiel, (100 − taux) % des jours ouvrés du mois, en semaine seulement, d'abord sur les B100 du cycle.
     - JF : jour férié non travaillé. Samedi et dimanche : toujours RH, jamais RC. RC : les autres jours de repos.
     - Avec un cycle : le RH ou le RC prévu par le cycle est repris quand le jour reste libre.
     Renvoie { id: { jour: code } } pour les jours vides du mois. Vacataire : rien. */
  function reposLabels(opts) {
    var info = monthInfo(opts.year, opts.month, opts.holidays), cells = opts.cells || {}, out = {};
    var bord = function (o) { return o && o.cells ? { info: monthInfo(o.year, o.month, o.holidays), cells: o.cells } : null; };
    var pv = bord(opts.prev), nx = bord(opts.next);
    var d0 = info.days[0], dN = info.days[info.D - 1];
    var avant = (d0.dow + 6) % 7, apres = (7 - dN.dow) % 7; // jours de la semaine coupée, avant et après le mois
    (opts.staff || []).forEach(function (s) {
      if (s.vacataire || groupOf(s) === 'cadre') return;
      var E = [], i, k;
      var ajoute = function (m, d, src, connu, cur) { E.push({ d: d, cur: cur, connu: connu, c: connu ? parseCell((src || {})[d.d]).c : '' }); };
      for (i = avant; i >= 1; i--) { var dp = pv ? pv.info.days[pv.info.D - i] : null; ajoute(null, dp || { d: 0, dow: (d0.dow - i + 7) % 7, we: false, hol: false }, pv ? pv.cells[s.id] : null, !!pv, false); }
      info.days.forEach(function (d) { ajoute(null, d, cells[s.id], true, true); });
      for (i = 0; i < apres; i++) { var dn = nx ? nx.info.days[i] : null; ajoute(null, dn || { d: 0, dow: (dN.dow + 1 + i) % 7, we: false, hol: false }, nx ? nx.cells[s.id] : null, !!nx, false); }
      var lab = E.map(function (e) { return e.c; });
      var cyc = E.map(function (e) { return e.d && e.d.abs !== undefined ? cyclePrevu(s, opts, e.d.abs) : null; });
      var libre = function (x) { return E[x].connu && lab[x] === '' && !(x > 0 && lab[x - 1] === 'N') && !(x === 0 && !E[x].cur && false); };
      var repos = function (x) { return x >= 0 && x < E.length && lab[x] !== '' && !isWork(lab[x]) || (x >= 0 && x < E.length && lab[x] === ''); };
      // RH, semaine par semaine
      for (var w = 0; w < E.length; w += 7) {
        var idx = []; for (i = w; i < w + 7; i++) idx.push(i);
        var connus = idx.filter(function (x) { return E[x].connu; }).length, deja = idx.filter(function (x) { return lab[x] === 'RH'; }).length;
        var besoin = (connus === 7 ? 2 : Math.round(2 * connus / 7)) - deja;
        while (besoin > 0) {
          var best = -1, bs = -1;
          idx.forEach(function (x) {
            if (!libre(x)) return;
            var sc = (E[x].d.dow === 0 ? 100 : E[x].d.dow === 6 ? 60 : 0) + (lab[x - 1] === 'RH' || lab[x + 1] === 'RH' ? 30 : 0) + (repos(x - 1) && repos(x + 1) ? 5 : 0) - (E[x].d.hol ? 3 : 0) +
              (cyc[x] === 'RH' ? 200 : cyc[x] === 'B' ? -100 : 0);
            if (sc > bs) { bs = sc; best = x; }
          });
          if (best < 0) break; lab[best] = 'RH'; besoin--;
        }
      }
      // Rtp, sur le mois
      var off = avant, taux = +s.taux || 100;
      if (taux < 100) {
        var dejaR = 0; for (i = off; i < off + info.D; i++) if (lab[i] === 'Rtp') dejaR++;
        var bes = Math.round(info.workingDays * (100 - taux) / 100) - dejaR;
        while (bes > 0) {
          var b2 = -1, s2 = -1;
          for (i = off; i < off + info.D; i++) {
            if (!libre(i) || E[i].d.we || E[i].d.hol) continue;
            var sc2 = 50 + (cyc[i] === 'B' ? 100 : 0) + (repos(i - 1) || repos(i + 1) ? 10 : 0);
            if (sc2 > s2) { s2 = sc2; b2 = i; }
          }
          if (b2 < 0) break; lab[b2] = 'Rtp'; bes--;
        }
      }
      // JF puis RC
      var o = {};
      for (i = off; i < off + info.D; i++) {
        if (E[i].c !== '') continue;
        if (i > 0 && lab[i - 1] === 'N') continue; // lendemain de nuit : repos de veille
        if (lab[i] === '') lab[i] = E[i].d.hol ? 'JF' : E[i].d.we || cyc[i] === 'RH' ? 'RH' : 'RC';
        o[E[i].d.d] = lab[i];
      }
      out[s.id] = o;
    });
    return out;
  }

  /* Qui peut prendre ce poste ? Liste les personnes possibles, de la plus en retard d'heures à la plus en avance. */
  function candidates(opts, day, poste, U, G) {
    var st = buildState(opts), out = [], di = day - 1;
    st.people.forEach(function (a) {
      if (a.g !== G || (a.home !== U && a.poly.indexOf(U) < 0)) return;
      if (a.lock[di] || a.row[di]) return;
      var before = [], after = [];
      checkRow(st, a, a.row, a.unit, before);
      var row = a.row.slice(), unit = a.unit.slice(); row[di] = poste; unit[di] = a.home !== U ? U : null;
      checkRow(st, a, row, unit, after);
      var key = function (x) { return x.d + x.txt; }, had = {}; before.forEach(function (x) { had[key(x)] = 1; });
      var added = after.filter(function (x) { return x.lvl === 'err' && !had[key(x)]; });
      var hrs = 0; for (var i = 0; i < st.info.D; i++) hrs += hoursOf(a.row[i], a.s, st.R);
      out.push({ id: a.s.id, ok: !added.length, why: added.map(function (x) { return x.txt; }).filter(function (t, k, arr) { return arr.indexOf(t) === k; }),
        retard: Math.round((a.target - hrs) * 100) / 100, renfort: a.home !== U, vacataire: !!a.s.vacataire });
    });
    out.sort(function (x, y) { return (y.ok - x.ok) || (x.vacataire - y.vacataire) || (y.retard - x.retard); });
    return out;
  }

  var api = { POSTES: POSTES, DEFAULT_RULES: DEFAULT_RULES, rulesOf: rulesOf, parseCell: parseCell, isWork: isWork, groupOf: groupOf,
    holidaysDefault: holidaysDefault, trameActive: trameActive, monthInfo: monthInfo, theoretical: theoretical, hoursOf: hoursOf,
    generate: generate, evaluate: evaluate, candidates: candidates, reposLabels: reposLabels, cyclePrevu: cyclePrevu, absDay: absDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Planner = api;
})(this);
