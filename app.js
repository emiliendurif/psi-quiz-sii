/* PSI Quiz — application autonome (aucun serveur, données dans le navigateur). */
'use strict';

const PTS_MAX = 5000;          // points max par question
const DUREE = 30;              // secondes par question en mode chronométré
const NB_DEFI = 10;            // questions par défi
const TAILLE_PALIER = 6;       // questions par palier du parcours
const SEUIL_PALIER = 0.8;      // 80 % de bonnes réponses pour valider un palier
const INTERVALLES = [0, 1, 3, 7, 14, 30]; // jours entre deux révisions (répétition espacée)

const CODES = { c1: 'MODE', c2: 'SLCI', c3l: 'LIAI', c3h: 'HYPE', c3e: 'LOIS', c4: 'DYNA', c5: 'ENER', c6: 'STAB', c7: 'NUME', c8: 'INTE', c9: 'CONT', all: 'MIX' };

/* ───────── Utilitaires ───────── */
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => Math.round(n).toLocaleString('fr-FR');
const fmtNum = n => (Math.round(n * 1000) / 1000).toLocaleString('fr-FR');
const cat = id => CATEGORIES.find(c => c.id === id) || { id: 'all', code: 'C★', nom: 'Toutes catégories' };
/* Tuile colorée façon logo PSI QUIZ (bleu, rouge, jaune) */
const tuile = (texte, k = 0, cls = '') => `<span class="tuile t${((k % 3) + 3) % 3} ${cls}">${texte}</span>`;
const tuileCat = c => tuile(c.code, Math.max(0, CATEGORIES.indexOf(c)));
const rang = i => i < 3 ? tuile(i + 1, i, 'rang') : `<span class="rang-n">${i + 1}</span>`;
const byId = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));
const ofCat = id => id === 'all' ? QUESTIONS : QUESTIONS.filter(q => q.c === id);

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('qsii_' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('qsii_' + k, JSON.stringify(v)); },
};

function today() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function hashStr(s) {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return h >>> 0;
}
function rng(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, r = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/* Tire n questions et fixe l'ordre des propositions : même graine ⇒ même quiz pour tout le monde. */
function tirage(pool, n, seed) {
  const r = seed == null ? Math.random : rng(seed);
  return shuffle(pool, r).slice(0, n).map(q => ({ q, ordre: q.ch ? shuffle(q.ch.map((_, i) => i), r) : null }));
}

function pseudo() { return store.get('pseudo', ''); }
function majPseudo() { $('#pseudo-label').textContent = pseudo() || 'Choisir un pseudo'; }

function modal(html, onMount) {
  $('#modal-box').innerHTML = html;
  $('#modal').classList.remove('hidden');
  if (onMount) onMount($('#modal-box'));
}
function fermerModal() { $('#modal').classList.add('hidden'); }

function demanderPseudo(apres) {
  modal(`
    <h2>Ton pseudo</h2>
    <p class="mute small">Il sert aux classements et aux défis entre amis, sans compte. ${urlClassement() ? 'Il est publié avec tes scores au classement de la classe : évite ton nom complet.' : 'Il reste enregistré dans ce navigateur.'}</p>
    <div class="row"><input type="text" id="pseudo-in" maxlength="20" value="${esc(pseudo())}" placeholder="ex. Léa" style="flex:1"></div>
    <div class="actions"><button class="btn primary" id="pseudo-ok">C’est parti !</button><button class="btn ghost" id="pseudo-no">Plus tard</button></div>`,
    box => {
      const inp = box.querySelector('#pseudo-in');
      inp.focus();
      const ok = () => { const v = inp.value.trim(); if (v) { store.set('pseudo', v); majPseudo(); } fermerModal(); apres && apres(); };
      box.querySelector('#pseudo-ok').onclick = ok;
      inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
      box.querySelector('#pseudo-no').onclick = () => { fermerModal(); apres && apres(); };
    });
}

/* ───────── Révisions (répétition espacée des erreurs) ───────── */
function noterRevision(id, juste, enRevision) {
  const rev = store.get('revisions', {});
  const now = Date.now();
  if (!juste) rev[id] = { box: 0, due: now };
  else if (rev[id] && enRevision) {
    const box = rev[id].box + 1;
    if (box >= INTERVALLES.length) delete rev[id];
    else rev[id] = { box, due: now + INTERVALLES[box] * 86400000 };
  }
  store.set('revisions', rev);
}
function revisionsDues() {
  const rev = store.get('revisions', {}); const now = Date.now();
  return Object.keys(rev).filter(id => byId[id] && rev[id].due <= now);
}

/* ───────── Classement en ligne (Google Apps Script, voir CLASSEMENT.md) ───────── */
const urlClassement = () => (typeof URL_CLASSEMENT === 'string' && URL_CLASSEMENT.trim()) || store.get('url', '');

function appareil() {
  let a = store.get('appareil', '');
  if (!a) {
    a = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    store.set('appareil', a);
  }
  return a;
}

const horsLigne = e => e.name === 'AbortError' || e instanceof TypeError;

async function appel(params, corps) {
  const url = urlClassement();
  if (!url) throw new Error('Aucun classement en ligne configuré.');
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), 10000);
  try {
    // text/plain : requête « simple », acceptée par Apps Script sans pré-vérification CORS
    const r = corps
      ? await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corps), signal: ctrl.signal })
      : await fetch(url + (url.includes('?') ? '&' : '?') + new URLSearchParams(params), { signal: ctrl.signal });
    const j = await r.json();
    if (!j.ok) throw new Error(j.erreur || 'Erreur du serveur.');
    return j;
  } finally {
    clearTimeout(minuteur);
  }
}

/* s : { cat, code, date, score, justes, total } */
async function publierScore(s) {
  if (!urlClassement()) return { etat: 'local' };
  if (!pseudo()) return { etat: 'sans-pseudo' };
  const corps = { ...s, pseudo: pseudo(), appareil: appareil() };
  try {
    const j = await appel(null, corps);
    return { etat: j.deja ? 'deja' : 'ok' };
  } catch (e) {
    if (horsLigne(e)) { const f = store.get('attente', []); f.push(corps); store.set('attente', f); return { etat: 'attente' }; }
    return { etat: 'refus', msg: e.message };
  }
}

/* Renvoie les scores restés en attente faute de connexion. */
async function viderAttente() {
  const f = store.get('attente', []);
  if (!f.length || !urlClassement()) return;
  const reste = [];
  for (const c of f) {
    try { await appel(null, c); } catch (e) { if (horsLigne(e)) reste.push(c); }
  }
  store.set('attente', reste);
}

/* Publie le score et affiche l'état dans #publi ; apres() est appelé une fois le score publié. */
async function publierEtAfficher(s, apres) {
  const el = () => $('#publi');
  if (!urlClassement()) return;
  const r = await publierScore(s);
  const msg = {
    ok: s.code ? `Score publié au classement du défi. <a href="#/defi/${esc(s.code)}">Voir tous les joueurs →</a>` : 'Score publié au classement de la classe. <a href="#/classements">Voir le classement →</a>',
    deja: 'Score déjà publié depuis cet appareil : seule la première partie compte.',
    attente: 'Pas de connexion : ton score sera publié automatiquement plus tard.',
    refus: 'Score non publié : ' + esc(r.msg || ''),
    'sans-pseudo': 'Choisis un pseudo pour apparaître au classement de la classe. <button class="btn ghost small" id="publi-pseudo">Choisir un pseudo et publier</button>',
  }[r.etat];
  if (!el() || !msg) return;
  el().innerHTML = msg;
  if (r.etat === 'sans-pseudo') $('#publi-pseudo').onclick = () => demanderPseudo(() => { if (pseudo()) publierEtAfficher(s, apres); });
  if (r.etat === 'ok' || r.etat === 'deja') apres && apres();
}

/* ───────── Statistiques anonymes par question (voir STATS.md) ─────────
   Envoie seulement [n° de question, 1 ou 0], une visite par navigateur et par jour avec le type d'appareil, et une partie terminée : ni pseudo, ni identifiant d'appareil.
   Seule la première réponse à chaque question compte ; la liste des questions déjà comptées reste dans le navigateur. */
const urlStats = () => (typeof URL_STATS === 'string' && URL_STATS.trim()) || '';
const enLocal = () => location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname);
let lotStats = [];

function noterStat(id, juste) {
  if (!urlStats() || enLocal() || jeu.apercu) return;
  const vues = store.get('stats_vues', []);
  if (vues.includes(id)) return;
  store.set('stats_vues', [...vues, id]);
  lotStats.push([id, juste ? 1 : 0]);
  if (lotStats.length >= 10) envoyerStats();
}

/* plus : compteurs à ajouter, { v: 1, a: 't' } pour une visite, { p: 1 } pour une partie terminée */
function envoyerStats(plus) {
  if (!urlStats() || enLocal() || (!lotStats.length && !plus)) return;
  const corps = JSON.stringify({ r: lotStats, ...plus });
  lotStats = [];
  // en cas d'échec le lot est perdu : sans gravité pour des tendances, et le jeu n'est jamais bloqué
  fetch(urlStats(), { method: 'POST', mode: 'no-cors', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: corps }).catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') envoyerStats(); });

/* 't' téléphone, 'b' tablette, 'o' ordinateur. Un iPad récent se présente comme un Mac : l'écran tactile le trahit. */
function typeAppareil(ua = navigator.userAgent, doigts = navigator.maxTouchPoints || 0) {
  if (/iPad|Tablet/i.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) || (/Macintosh/.test(ua) && doigts > 1)) return 'b';
  return /Mobi|iPhone|iPod/i.test(ua) ? 't' : 'o';
}

/* Compte une visite au plus par navigateur et par jour ; une question ouverte depuis le tableur n'en est pas une. */
function noterVisite() {
  if (!urlStats() || enLocal() || location.hash.startsWith('#/question/') || store.get('visite', '') === today()) return;
  store.set('visite', today());
  envoyerStats({ v: 1, a: typeAppareil() });
}

/* ───────── Signaler un problème sur une question ─────────
   Envoie { s: [n° de question, motif, commentaire] } au script des statistiques, sans pseudo. Une fois par question et par navigateur. */
const MOTIFS = ['Énoncé pas clair', 'Réponse ou explication fausse', 'Figure illisible ou absente', 'Problème d’affichage', 'Autre'];

function signaler(id, bouton) {
  modal(`
    <h2>Signaler un problème</h2>
    <p class="mute small">Question ${esc(id)}. Ton message est envoyé au professeur sans ton pseudo : n’y mets pas ton nom.</p>
    <select id="sig-motif" style="width:100%" aria-label="Type de problème">${MOTIFS.map((m, k) => `<option value="${k}">${m}</option>`).join('')}</select>
    <textarea id="sig-texte" maxlength="300" rows="4" placeholder="Précise si besoin (300 caractères max)" aria-label="Commentaire"></textarea>
    <p id="sig-etat" class="small" role="status"></p>
    <div class="actions"><button class="btn primary" id="sig-ok">Envoyer</button><button class="btn ghost" id="sig-non">Annuler</button></div>`,
    box => {
      const etat = box.querySelector('#sig-etat'), ok = box.querySelector('#sig-ok');
      box.querySelector('#sig-non').onclick = fermerModal;
      ok.onclick = async () => {
        ok.disabled = true; etat.textContent = 'Envoi…';
        const corps = JSON.stringify({ s: [id, +box.querySelector('#sig-motif').value, box.querySelector('#sig-texte').value.trim()] });
        const ctrl = new AbortController(); const minuteur = setTimeout(() => ctrl.abort(), 15000);
        try {
          const r = await fetch(urlStats(), { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: corps, signal: ctrl.signal });
          if ((await r.text()).trim() !== 'ok') throw new Error('refus');
          store.set('signales', [...store.get('signales', []), id]);
          bouton.disabled = true; bouton.textContent = 'Problème signalé, merci !';
          if (etat.isConnected) fermerModal();
        } catch (e) {
          etat.textContent = 'Le message n’a pas pu être envoyé. Réessaie plus tard.'; ok.disabled = false;
        } finally { clearTimeout(minuteur); }
      };
    });
}

/* Tableau HTML d'un classement ; lignes = [{ pseudo, score, ... }] (données d'autrui : toujours échappées). */
function tableClassement(lignes, colonnes) {
  if (!lignes || !lignes.length) return '<p class="mute">Personne pour l’instant : à toi d’ouvrir le bal !</p>';
  const moi = pseudo();
  return `<table><tr><th>#</th><th>Joueur</th>${colonnes.map(c => `<th>${c.titre}</th>`).join('')}</tr>
    ${lignes.map((l, i) => `<tr${(l.moi ?? l.pseudo === moi) ? ' class="moi"' : ''}><td>${rang(i)}</td><td>${esc(l.pseudo)}</td>${colonnes.map(c => `<td>${c.val(l)}</td>`).join('')}</tr>`).join('')}</table>`;
}

/* ───────── Classement entre amis (même code) ─────────
   Sans serveur : chaque lien de partage contient les scores déjà connus ; l'ouvrir les ajoute au classement de ce navigateur.
   Avec le classement en ligne (config.js) : la liste s'y ajoute et s'actualise toute seule.
   Rangement : salles = { CODE: { idAppareil: { p: pseudo, s: score, j: justes, t: total } } } */
const MAX_JOUEURS = 40;
const monId = () => appareil().slice(0, 8);
const nomPropre = p => String(p == null ? '' : p).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20);

function joueursDe(code) {
  const s = store.get('salles', {})[code] || {};
  const h = store.get('amis', []).find(x => x.code === code);
  if (h) s[monId()] = { p: pseudo() || 'Moi', s: h.score, j: h.justes, t: h.total };
  return s;
}

/* liste = [[id, pseudo, score, justes, total], …] reçue par un lien : tout est vérifié, le premier score connu d'un joueur est gardé. */
function ajouterJoueurs(code, liste) {
  const salles = store.get('salles', {});
  const s = salles[code] || {};
  let n = 0;
  for (const l of Array.isArray(liste) ? liste.slice(0, MAX_JOUEURS) : []) {
    if (!Array.isArray(l)) continue;
    const [id, p, sc, ju, to] = l;
    const nom = nomPropre(p);
    if (!/^[0-9a-f]{8}$/.test(id) || id === monId() || s[id] || !nom || Object.keys(s).length >= MAX_JOUEURS) continue;
    if (![sc, ju, to].every(Number.isInteger) || to < 1 || to > NB_DEFI || ju < 0 || ju > to || sc < 0 || sc > to * PTS_MAX) continue;
    s[id] = { p: nom, s: sc, j: ju, t: to }; n++;
  }
  if (n) { salles[code] = s; store.set('salles', salles); }
  return n;
}

function lienDefi(code) {
  const l = Object.entries(joueursDe(code)).map(([id, x]) => [id, x.p, x.s, x.j, x.t]);
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(l)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return location.href.split('#')[0] + '#/defi/' + code + (l.length ? '/' + b64 : '');
}
function lireLien(b64) {
  try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); }
  catch { return []; }
}

async function partagerTexte(texte, bouton) {
  if (navigator.share && /Mobi|Android|iPhone|iPad/.test(navigator.userAgent)) {
    try { await navigator.share({ text: texte }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const avant = bouton.textContent;
  try { await navigator.clipboard.writeText(texte); bouton.textContent = 'Lien copié !'; setTimeout(() => { bouton.textContent = avant; }, 2000); }
  catch { prompt('Copie ce texte :', texte); }
}
function invitation(code) {
  const l = Object.values(joueursDe(code)).sort((a, b) => b.s - a.s);
  return `Défi PSI Quiz ${code} : ${l.length ? `${l[0].p} est en tête avec ${fmt(l[0].s)} pts. ` : ''}Joue et vois le classement ici : ${lienDefi(code)}`;
}

let minuteurSalle = null;
/* Affiche le classement d'un code dans cible, puis le tient à jour tant qu'il est à l'écran. */
async function afficherSalle(code, cible) {
  clearInterval(minuteurSalle);
  if (!cible) return;
  let enLigne = [], etat = '';
  const rendre = () => {
    const locaux = Object.entries(joueursDe(code)).map(([id, x]) => ({ pseudo: x.p, score: x.s, justes: x.j, total: x.t, moi: id === monId() }));
    const connus = new Set(locaux.map(l => l.pseudo + '|' + l.score));
    const lignes = [...locaux, ...enLigne.map(l => ({ pseudo: nomPropre(l.pseudo), score: +l.score, justes: +l.justes, total: +l.total })).filter(l => !connus.has(l.pseudo + '|' + l.score))]
      .sort((a, b) => b.score - a.score);
    const tete = lignes.length ? lignes[0].score : 0;
    cible.innerHTML = `<h3 style="margin-top:18px">Classement du défi ${esc(code)} <span class="mute small">· ${lignes.length} joueur${lignes.length > 1 ? 's' : ''}</span></h3>` +
      tableClassement(lignes, [{ titre: 'Score', val: l => `<b>${fmt(l.score)}</b>` }, { titre: 'Bonnes réponses', val: l => `${l.justes}/${l.total}` }, { titre: 'Écart', val: l => l.score === tete ? '—' : '−' + fmt(tete - l.score) }]) +
      `<p class="mute small">${etat || (urlClassement() ? 'Mis à jour automatiquement.' : 'Ce classement réunit les scores reçus par lien. Après avoir joué, renvoie ton lien au groupe : il contient tous les scores que tu connais.')}</p>`;
  };
  rendre();
  if (!urlClassement()) return;
  const actualiser = async () => {
    if (!document.body.contains(cible)) return clearInterval(minuteurSalle);
    if (document.visibilityState === 'hidden') return;
    try { enLigne = (await appel({ action: 'defi', code })).scores || []; etat = ''; }
    catch (e) { etat = `Classement en ligne indisponible : ${esc(horsLigne(e) ? 'pas de connexion.' : e.message)}`; }
    if (document.body.contains(cible)) rendre();
  };
  minuteurSalle = setInterval(actualiser, 15000);
  await actualiser();
}

/* Page d'un défi : #/defi/CODE ou #/defi/CODE/scores (lien reçu d'un ami) */
function pageDefi(brut, donnees) {
  const code = String(brut || '').toUpperCase();
  const d = decoderCode(code);
  if (!d) return pageAmis();
  const recus = donnees ? ajouterJoueurs(code, lireLien(donnees)) : 0;
  if (donnees) history.replaceState(null, '', '#/defi/' + code); // évite de recompter le même lien au rechargement
  const joue = store.get('amis', []).some(x => x.code === code);
  app.innerHTML = `
    <span class="surtitre">Défi entre amis</span>
    <h1 style="margin-top:12px">${esc(code)}</h1>
    <p class="mute">${esc(cat(d.catId).nom)} · ${NB_DEFI} questions, les mêmes pour tous${recus ? ` · <b>${recus} score${recus > 1 ? 's' : ''} ajouté${recus > 1 ? 's' : ''}</b>` : ''}</p>
    <div class="row"><button class="btn primary" id="defi-jouer">${joue ? 'Rejouer (hors classement)' : 'Jouer ce défi →'}</button>
      <button class="btn ${joue ? 'jaune' : 'ghost'}" id="defi-partager">${joue ? 'Envoyer mon score et le classement' : 'Inviter des amis'}</button>
      <a class="btn ghost" href="#/amis">Mes défis</a></div>
    <div id="salle"></div>`;
  $('#defi-jouer').onclick = () => jouerCode(code);
  $('#defi-partager').onclick = e => partagerTexte(invitation(code), e.currentTarget);
  afficherSalle(code, $('#salle'));
}

/* Petit écran : une formule plus large que son bloc est réduite (65 % au plus bas), puis défile horizontalement. */
function ajusterFormules(el) {
  el.querySelectorAll('mjx-container').forEach(m => {
    let bloc = m.parentElement;
    while (bloc !== el && getComputedStyle(bloc).display === 'inline') bloc = bloc.parentElement;
    const st = getComputedStyle(bloc);
    const place = bloc.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
    const large = m.getBoundingClientRect().width;
    if (place <= 0 || large <= place) return;
    m.style.fontSize = Math.max(65, Math.floor(98 * place / large)) + '%';
    if (m.getBoundingClientRect().width > place) m.classList.add('defile');
  });
}

/* Formules LaTeX \( … \) : rendues par MathJax (assets/mathjax), chargé en différé */
function maths(el) {
  if (!el) return;
  // Avant la fin du chargement de MathJax, rien à faire : il rend tout #app dès qu'il est prêt (index.html)
  if (window.MathJax && MathJax.typesetPromise) MathJax.typesetPromise([el]).then(() => ajusterFormules(el)).catch(() => {});
}

/* ───────── Torseurs à compléter (questions « composantes non nulles ») ───────── */
const TORS = { V: [['p', 'u'], ['q', 'v'], ['r', 'w']], T: [['X', 'L'], ['Y', 'M'], ['Z', 'N']] };
function torseurCliquable(q) {
  const cell = k => `<button class="tcell" data-k="${k}" aria-pressed="false">\\(${k}_{21}\\)</button>`;
  const nom = q.tors.type === 'V' ? '\\(\\{V(2/1)\\} =\\)' : '\\(\\{T(2\\to 1)\\} =\\)';
  return `<div class="tors-zone"><span class="tors-nom">${nom}</span><span class="torseur"><span class="mat">${TORS[q.tors.type].map(([a, b]) => cell(a) + cell(b)).join('')}</span></span></div>`;
}

/* ───────── Moteur de jeu ───────── */
let jeu = null;

function scorer(item, reponse, t, chrono) {
  const q = item.q;
  const bonusTemps = chrono ? 0.6 + 0.4 * Math.max(0, 1 - t / DUREE) : 1;
  if (reponse == null) return { pts: 0, juste: false, proximite: 0 };
  if (q.tors) {
    const bonnes = new Set(q.tors.nonNuls);
    const nbJustes = TORS[q.tors.type].flat().filter(k => bonnes.has(k) === reponse.includes(k)).length;
    const juste = nbJustes === 6;
    const proximite = nbJustes / 6;
    return { pts: Math.round(PTS_MAX * (juste ? 1 : 0.5 * Math.max(0, 2 * proximite - 1)) * bonusTemps), juste, proximite };
  }
  if (q.ch) {
    const juste = reponse === 0;
    return { pts: juste ? Math.round(PTS_MAX * bonusTemps) : 0, juste, proximite: juste ? 1 : 0 };
  }
  const ecart = Math.abs(reponse - q.n);
  const proximite = Math.max(0, 1 - ecart / q.tol);
  return { pts: Math.round(PTS_MAX * proximite * bonusTemps), juste: ecart <= q.tol / 5, proximite };
}

/* opts : { titre, items, chrono, mode, enRevision, fin(resultat) } */
function lancerJeu(opts) {
  clearInterval(jeu && jeu.timer);
  jeu = { ...opts, i: 0, score: 0, res: [], timer: null };
  location.hash = '#/jeu';
  afficherQuestion();
}

function afficherQuestion() {
  const { items, i } = jeu;
  const item = items[i]; const q = item.q;
  jeu.repondu = false; jeu.t0 = performance.now();
  const c = cat(q.c);
  app.innerHTML = `
    <div class="game">
      <div class="game-head"><span>${tuileCat(c)} ${esc(jeu.titre)}</span><span>Question <b>${i + 1}</b>/${items.length} · <b>${fmt(jeu.score)}</b> pts</span></div>
      ${jeu.chrono ? '<div class="timer" id="timer"><i></i></div>' : '<div style="height:16px"></div>'}
      <div class="tag">${esc(c.nom)}</div>
      <div class="question">${q.img ? `<img class="q-img" src="${q.img}" alt="Figure du cours">` : ''}${q.q}</div>
      ${q.tors ? `${torseurCliquable(q)}
           <div class="tors-actions"><button class="btn primary" id="valider">Valider</button></div>
           <p class="mute small">Clique sur chaque composante non nulle (clique à nouveau pour l’annuler), puis valide.</p>`
      : q.ch
        ? `<div class="choices">${item.ordre.map((k, j) => `<button class="choice" data-k="${k}">${tuile('ABCDEF'[j], j, 'k')}<span>${q.ch[k]}</span></button>`).join('')}</div>`
        : `<div class="numrow"><input id="num" inputmode="decimal" autocomplete="off" placeholder="Ta valeur…"><span class="unit">${esc(q.u || '')}</span><button class="btn primary" id="valider">Valider</button></div>
           <p class="mute small">Réponse numérique : plus tu es proche, plus tu marques de points.</p>`}
      <div id="fb"></div>
    </div>`;
  maths(app.querySelector('.game'));
  if (q.tors) {
    app.querySelectorAll('.tcell').forEach(b => b.onclick = () => { b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); });
    $('#valider').onclick = () => repondre([...app.querySelectorAll('.tcell.on')].map(b => b.dataset.k));
  } else if (q.ch) {
    app.querySelectorAll('.choice').forEach(b => b.onclick = () => repondre(+b.dataset.k));
  } else {
    const inp = $('#num'); inp.focus();
    const go = () => { const v = parseFloat(inp.value.replace(',', '.').replace(/\s/g, '')); if (!isNaN(v)) repondre(v); else inp.focus(); };
    $('#valider').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } };
  }
  if (jeu.chrono) {
    jeu.timer = setInterval(() => {
      const t = (performance.now() - jeu.t0) / 1000;
      const el = $('#timer'); if (!el) return;
      el.firstElementChild.style.width = Math.max(0, 100 * (1 - t / DUREE)) + '%';
      el.classList.toggle('low', t > DUREE * 0.75);
      if (t >= DUREE) repondre(null);
    }, 100);
  }
}

function repondre(reponse) {
  if (jeu.repondu) return;
  jeu.repondu = true; clearInterval(jeu.timer);
  const item = jeu.items[jeu.i]; const q = item.q;
  const t = (performance.now() - jeu.t0) / 1000;
  const s = scorer(item, reponse, t, jeu.chrono);
  jeu.score += s.pts;
  jeu.res.push({ id: q.id, ...s, reponse });
  noterRevision(q.id, s.juste, jeu.enRevision);
  noterStat(q.id, s.juste);

  let detail = '';
  if (q.tors) {
    $('#valider').disabled = true;
    const bonnes = new Set(q.tors.nonNuls); const choisies = reponse || [];
    app.querySelectorAll('.tcell').forEach(b => {
      b.disabled = true;
      const k = b.dataset.k, nn = bonnes.has(k), clic = choisies.includes(k);
      b.classList.add(nn && clic ? 'good' : nn ? 'manque' : clic ? 'bad' : 'nul');
    });
    detail = `<div class="small mute" style="margin-top:6px">Vert : trouvée · orange : oubliée · rouge : en trop · ${Math.round(s.proximite * 6)}/6 cases justes</div>`;
  } else if (q.ch) {
    app.querySelectorAll('.choice').forEach(b => {
      b.disabled = true;
      const k = +b.dataset.k;
      if (k === 0) b.classList.add('good'); else if (k === reponse) b.classList.add('bad');
    });
  } else {
    $('#num').disabled = true; $('#valider').disabled = true;
    const lo = q.n - q.tol * 1.3, hi = q.n + q.tol * 1.3;
    const pos = x => Math.min(100, Math.max(0, 100 * (x - lo) / (hi - lo)));
    detail = `<div class="gauge">
        <div class="zone" style="left:${pos(q.n - q.tol)}%;right:${100 - pos(q.n + q.tol)}%"></div>
        <div class="mark ans" style="left:${pos(q.n)}%" title="Bonne réponse"></div>
        ${reponse != null ? `<div class="mark you" style="left:${pos(reponse)}%" title="Ta réponse"></div>` : ''}
      </div>
      <div class="small mute">Attendu : <b style="color:var(--ok)">${fmtNum(q.n)} ${esc(q.u || '')}</b>${reponse != null ? ` · Toi : <b style="color:var(--acc)">${fmtNum(reponse)}</b> · précision ${Math.round(s.proximite * 100)} %` : ''}</div>`;
  }
  const titre = reponse == null ? 'Temps écoulé !' : s.juste ? 'Bonne réponse !' : (q.tors ? (s.pts > 0 ? 'Presque !' : 'Raté !') : q.ch ? 'Raté !' : (s.pts > 0 ? 'Pas loin !' : 'Trop loin !'));
  $('#fb').innerHTML = `
    <div class="feedback ${s.juste ? 'ok' : 'ko'}">
      <span class="pts">+${fmt(s.pts)}</span><b>${titre}</b>${detail}
      <div style="margin-top:8px">${q.e || ''}${q.imge ? `<img class="q-img" src="${q.imge}" alt="Figure de l’explication">` : ''}</div>
    </div>
    <div class="next">${urlStats() && !enLocal() ? `<button class="btn ghost small" id="signaler"${store.get('signales', []).includes(q.id) ? ' disabled' : ''}>${store.get('signales', []).includes(q.id) ? 'Problème déjà signalé' : 'Signaler un problème'}</button>` : ''}<button class="btn primary" id="suivant">${jeu.i + 1 < jeu.items.length ? 'Question suivante →' : 'Voir mon score →'}</button></div>`;
  maths($('#fb'));
  $('#suivant').onclick = suivant;
  if ($('#signaler')) $('#signaler').onclick = e => signaler(q.id, e.currentTarget);
  $('#suivant').focus();
}

function suivant() {
  jeu.i++;
  if (jeu.i < jeu.items.length) afficherQuestion();
  else finJeu();
}

function finJeu() {
  envoyerStats(jeu.apercu ? null : { p: 1 });
  const { res, items } = jeu;
  const nbJustes = res.filter(r => r.juste).length;
  const resultat = { score: jeu.score, justes: nbJustes, total: items.length, max: items.length * PTS_MAX };
  const extra = jeu.fin ? jeu.fin(resultat) || '' : '';
  app.innerHTML = `
    <div class="game">
      <p class="mute">${esc(jeu.titre)}</p>
      <div class="score-big">${fmt(resultat.score)} <span class="mute" style="font-size:20px">/ ${fmt(resultat.max)} pts</span></div>
      <p>${nbJustes} bonne${nbJustes > 1 ? 's' : ''} réponse${nbJustes > 1 ? 's' : ''} sur ${items.length}</p>
      ${extra}
      <ul class="recap">${items.map((it, k) => `<li><span class="r ${res[k].juste ? 'ok' : 'ko'}">${res[k].juste ? '✓' : '✗'}</span><span style="flex:1">${it.q.q}</span><b>${fmt(res[k].pts)}</b></li>`).join('')}</ul>
      <div class="actions"><button class="btn primary" id="rejouer">Rejouer</button><a class="btn ghost" href="#/accueil">Accueil</a></div>
    </div>`;
  maths(app.querySelector('.recap'));
  $('#rejouer').onclick = () => jeu.rejouer ? jeu.rejouer() : lancerJeu({ ...jeu, items: tirage(jeu.items.map(x => x.q), jeu.items.length) });
}

/* Raccourcis clavier : 1-4 pour répondre, Entrée pour passer à la suite */
document.addEventListener('keydown', e => {
  if (!jeu || location.hash !== '#/jeu' || !$('.game')) return;
  if (!$('#modal').classList.contains('hidden')) return;
  const touche = '123456'.indexOf(e.key) >= 0 ? '123456'.indexOf(e.key) : 'abcdef'.indexOf(e.key.toLowerCase());
  if (!jeu.repondu && e.key.length === 1 && touche >= 0 && document.activeElement.tagName !== 'INPUT') {
    const b = app.querySelectorAll('.choice, .tcell')[touche]; if (b) b.click();
  } else if (!jeu.repondu && e.key === 'Enter' && $('.tcell')) {
    e.preventDefault(); $('#valider').click();
  } else if (jeu.repondu && e.key === 'Enter' && $('#suivant') && document.activeElement !== $('#suivant')) {
    $('#suivant').click();
  }
});

/* ───────── Pages ───────── */
function pageAccueil() {
  const dues = revisionsDues().length;
  const jour = store.get('jour_' + today(), {});
  const faits = Object.keys(jour).length;
  app.innerHTML = `
    <section class="hero">
      <img class="hero-logo" src="assets/logo_psi_quiz.png" alt="PSI QUIZ">
      <div>
        <h1>Le quiz dédié aux sciences de l’ingénieur</h1>
        <p>Tout le programme de PSI, de la modélisation multiphysique aux réseaux de neurones. Réponds juste, réponds vite, vise au plus près sur les applications numériques… et prends la tête du classement.</p>
        <div class="actions">
          <a class="btn primary" href="#/defis">Défis du jour</a>
          <a class="btn jaune" href="#/entrainer">S’entraîner</a>
          <a class="btn ghost" href="#/amis">Défier la classe</a>
        </div>
      </div>
    </section>
    <div class="grid modes">
      <a class="card link" href="#/defis">${tuile('1', 0)}<h3>Défis du jour</h3><p class="mute small">${CATEGORIES.length} chapitres · ${NB_DEFI} questions chacun, les mêmes pour toute la classe.</p><span class="tag acc">${faits}/${CATEGORIES.length} joués aujourd’hui</span></a>
      <a class="card link" href="#/parcours">${tuile('2', 1)}<h3>Parcours</h3><p class="mute small">Valide le programme palier par palier et retravaille tes erreurs.</p><span class="tag ${dues ? 'acc' : ''}">${dues} question${dues > 1 ? 's' : ''} à réviser</span></a>
      <a class="card link" href="#/amis">${tuile('3', 2)}<h3>Entre amis</h3><p class="mute small">Un code, les mêmes questions pour tous, et le classement du groupe.</p></a>
      <a class="card link" href="#/ds">${tuile('5', 1)}<h3>À savoir refaire (DS)</h3><p class="mute small">Les questions incontournables de tes DS, en quiz.</p><span class="tag acc">${QUESTIONS.filter(q => q.ds).length} questions</span></a>
      <a class="card link" href="#/classements">${tuile('4', 0)}<h3>Classements</h3><p class="mute small">Le podium de la classe et tes records.</p></a>
    </div>
    <div class="section"><h2>Les chapitres</h2>
      <div class="grid">${CATEGORIES.map(c => `<a class="card link" href="#/entrainer/${c.id}">${tuileCat(c)}<h3>${c.nom}</h3><p class="mute small">${c.desc}</p><span class="tag">${ofCat(c.id).length} questions</span></a>`).join('')}</div>
    </div>`;
}

function pageEntrainer(catPre) {
  const choisies = catPre ? [catPre] : store.get('entr_cats', CATEGORIES.map(c => c.id));
  app.innerHTML = `
    <h1>S’entraîner</h1>
    <p class="mute">Choisis tes catégories. Sans chrono, tu prends le temps de lire les explications ; avec le chrono, les points de vitesse comptent.</p>
    <div class="checks">${CATEGORIES.map(c => `<label><input type="checkbox" value="${c.id}" ${choisies.includes(c.id) ? 'checked' : ''}> ${tuileCat(c)} ${c.nom}</label>`).join('')}</div>
    <div class="row">
      <label>Questions : <select id="nb"><option>5</option><option selected>10</option><option>20</option><option value="999">Toutes</option></select></label>
      <label><input type="checkbox" id="chrono"> Chronométré (${DUREE} s)</label>
      <span class="spacer"></span>
      <button class="btn primary" id="go">Lancer l’entraînement →</button>
    </div>`;
  $('#go').onclick = () => {
    const cats = [...app.querySelectorAll('.checks input:checked')].map(x => x.value);
    if (!cats.length) return;
    store.set('entr_cats', cats);
    const pool = QUESTIONS.filter(q => cats.includes(q.c));
    const n = Math.min(+$('#nb').value, pool.length);
    const chrono = $('#chrono').checked;
    const lancer = () => lancerJeu({ titre: 'Entraînement', items: tirage(pool, n), chrono, rejouer: lancer });
    lancer();
  };
}

function pageDefis() {
  const d = today();
  const jour = store.get('jour_' + d, {});
  const total = Object.values(jour).reduce((s, x) => s + x.score, 0);
  const max = CATEGORIES.length * NB_DEFI * PTS_MAX;
  const faits = Object.keys(jour).length;
  app.innerHTML = `
    <div class="row"><h1>Défis du jour</h1><span class="spacer"></span><span class="mute">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
    <div class="card">
      <div class="row"><div><div class="mute small">TOTAL DU JOUR</div><div class="total"><span class="stat">${fmt(total)}</span><span class="mute">/ ${fmt(max)}</span></div></div>
      <span class="spacer"></span><div class="mute">${faits}/${CATEGORIES.length} terminés</div></div>
      <div class="bar" style="margin-top:12px"><i style="width:${100 * total / max}%"></i></div>
    </div>
    <div id="champions"></div>
    <p class="mute small">Les questions changent chaque jour à minuit et sont les mêmes pour toute la classe. Chronomètre de ${DUREE} s par question : la rapidité rapporte jusqu’à 40 % des points. Seule la première partie compte pour le classement.</p>
    <div class="grid">${CATEGORIES.map(c => {
      const r = jour[c.id];
      return `<div class="card link" data-cat="${c.id}">${tuileCat(c)}<h3>${c.nom}</h3>
        <div class="mute small">${r ? `${fmt(r.score)} / ${fmt(NB_DEFI * PTS_MAX)} · ${r.justes}/${NB_DEFI}` : `— / ${fmt(NB_DEFI * PTS_MAX)}`}</div>
        <span class="tag ${r ? 'ok' : 'acc'}">${r ? 'Terminé · rejouer pour le fun' : 'À jouer'}</span></div>`;
    }).join('')}</div>`;
  if (urlClassement()) {
    appel({ action: 'classement', date: d }).then(j => {
      const z = $('#champions'); if (!z) return;
      const top = j.jour.slice(0, 3);
      z.innerHTML = `<div class="card" style="margin-top:14px"><div class="row"><b class="titre-serif">À détrôner aujourd’hui</b><span class="spacer"></span><a class="small mute" href="#/classements">Classement complet →</a></div>
        ${top.length ? `<div class="row" style="margin-top:10px">${top.map((t, i) => `<span>${rang(i)} <b>${esc(t.pseudo)}</b> <span class="mute">${fmt(t.score)} pts</span></span>`).join('')}</div>`
          : '<p class="mute small">Personne n’a encore joué aujourd’hui : prends la tête !</p>'}</div>`;
    }).catch(() => {});
  }
  app.querySelectorAll('[data-cat]').forEach(el => el.onclick = () => {
    const go = () => jouerDefiDuJour(el.dataset.cat);
    if (!pseudo() && !store.get('pseudo_refuse', false)) { store.set('pseudo_refuse', true); demanderPseudo(go); } else go();
  });
}

function jouerDefiDuJour(catId) {
  const d = today();
  const c = cat(catId);
  const pool = ofCat(catId);
  lancerJeu({
    titre: `Défi du jour · ${c.nom}`, chrono: true,
    items: tirage(pool, Math.min(NB_DEFI, pool.length), hashStr(d + '|' + catId)),
    rejouer: () => jouerDefiDuJour(catId),
    fin: r => {
      const jour = store.get('jour_' + d, {});
      if (jour[catId]) return `<p class="mute">Partie hors classement : ton score officiel du jour reste ${fmt(jour[catId].score)} pts.</p>`;
      jour[catId] = { score: r.score, justes: r.justes, pseudo: pseudo() };
      store.set('jour_' + d, jour);
      const rec = store.get('records', {});
      const nouveau = !rec[catId] || r.score > rec[catId].score;
      if (nouveau) { rec[catId] = { score: r.score, date: d, pseudo: pseudo() }; store.set('records', rec); }
      setTimeout(() => publierEtAfficher({ cat: catId, code: '', date: d, score: r.score, justes: r.justes, total: r.total }));
      return `<p>${nouveau ? '<b>Nouveau record dans cette catégorie !</b>' : ''} Score enregistré pour le ${d.split('-').reverse().join('/')}.</p>
        ${urlClassement() ? '<p id="publi" class="mute small">Publication au classement de la classe…</p>' : ''}
        <button class="btn ghost small" id="partager">Copier mon résultat</button>
        ${scriptPartage(`PSI Quiz · défi du jour ${c.nom} : ${fmt(r.score)} pts (${r.justes}/${r.total}) — et toi ?`)}`;
    },
  });
}

function scriptPartage(texte) {
  setTimeout(() => {
    const b = $('#partager'); if (!b) return;
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(texte); b.textContent = 'Copié !'; }
      catch { prompt('Copie ce texte :', texte); }
    };
  });
  return '';
}

function pageParcours() {
  const valides = store.get('paliers', {});
  const dues = revisionsDues();
  const enStock = Object.keys(store.get('revisions', {})).filter(id => byId[id]).length;
  const paliers = [];
  CATEGORIES.forEach(c => {
    const qs = ofCat(c.id);
    const n = Math.ceil(qs.length / TAILLE_PALIER);
    const borne = k => Math.round(k * qs.length / n); // paliers de tailles équilibrées
    for (let k = 0; k < n; k++) paliers.push({ c, k, n, qs: qs.slice(borne(k), borne(k + 1)), key: c.id + '#' + k });
  });
  const nbValides = paliers.filter(p => valides[p.key]).length;
  app.innerHTML = `
    <span class="surtitre">Le parcours</span>
    <h1 style="margin-top:12px">Tout le programme, à ton rythme</h1>
    <p class="mute">Chaque palier regroupe ${TAILLE_PALIER} questions environ. Il est validé à partir de ${Math.round(SEUIL_PALIER * 100)} % de bonnes réponses. Chaque erreur rejoint ta pile de révision et revient à intervalles croissants (1, 3, 7, 14, 30 jours) jusqu’à ce qu’elle soit maîtrisée.</p>
    <div class="row" style="margin:18px 0">
      <div class="card" style="flex:1;min-width:220px"><div class="mute small">PALIERS VALIDÉS</div><div class="stat">${nbValides}/${paliers.length}</div><div class="bar"><i style="width:${100 * nbValides / paliers.length}%"></i></div></div>
      <div class="card" style="flex:1;min-width:220px"><div class="mute small">↻ RÉVISER MES QUESTIONS DIFFICILES</div>
        <div class="stat">${dues.length}</div><div class="mute small">à revoir maintenant · ${enStock} en suivi</div>
        <button class="btn primary small" id="reviser" style="margin-top:10px" ${dues.length ? '' : 'disabled'}>Réviser maintenant →</button></div>
    </div>
    ${CATEGORIES.map(c => `
      <div class="section" style="margin-top:26px"><h3>${tuileCat(c)} ${c.nom}</h3>
        <div class="grid">${paliers.filter(p => p.c === c).map(p => `
          <div class="card link" data-key="${p.key}"><b>Palier ${p.k + 1}</b> <span class="mute small">· ${p.qs.length} questions</span><br>
          <span class="tag ${valides[p.key] ? 'ok' : ''}">${valides[p.key] ? `Validé (${valides[p.key]} %)` : 'À valider'}</span></div>`).join('')}
        </div></div>`).join('')}`;
  $('#reviser').onclick = () => {
    const lancer = () => {
      const ids = revisionsDues();
      if (!ids.length) return pageParcours();
      lancerJeu({ titre: 'Révision des erreurs', items: tirage(ids.map(id => byId[id]), Math.min(15, ids.length)), enRevision: true, rejouer: lancer,
        fin: () => `<p class="mute">Les questions réussies reviendront plus tard ; celles ratées restent à revoir.</p>` });
    };
    lancer();
  };
  app.querySelectorAll('[data-key]').forEach(el => el.onclick = () => {
    const p = paliers.find(x => x.key === el.dataset.key);
    const lancer = () => lancerJeu({
      titre: `${p.c.nom} · palier ${p.k + 1}`, items: tirage(p.qs, p.qs.length), rejouer: lancer,
      fin: r => {
        const taux = Math.round(100 * r.justes / r.total);
        const v = store.get('paliers', {});
        if (taux >= SEUIL_PALIER * 100) {
          v[p.key] = Math.max(taux, v[p.key] || 0); store.set('paliers', v);
          return `<p><b>Palier validé</b> avec ${taux} % !</p>`;
        }
        return `<p>Palier non validé : ${taux} % (il faut ${Math.round(SEUIL_PALIER * 100)} %). Tes erreurs ont été ajoutées à ta révision.</p>`;
      },
    });
    lancer();
  });
}

function pageAmis() {
  const histo = store.get('amis', []);
  app.innerHTML = `
    <h1>Défis entre amis</h1>
    <p class="mute">Crée un défi et envoie le code à tes amis : ils auront exactement les mêmes questions, dans le même ordre, avec le même chrono. Le classement du défi réunit les scores de tous ceux qui ont joué ce code.</p>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
      <div class="card">
        <h3>＋ Créer un défi</h3>
        <div class="row" style="margin:10px 0"><select id="cat-defi" style="flex:1"><option value="all">Toutes catégories</option>${CATEGORIES.map(c => `<option value="${c.id}">${c.code} · ${c.nom}</option>`).join('')}</select></div>
        <button class="btn primary" id="creer">Générer un code</button>
        <div id="code-zone"></div>
      </div>
      <div class="card">
        <h3>↗ Rejoindre avec un code</h3>
        <div class="row" style="margin:10px 0"><input type="text" id="code-in" placeholder="code ou lien, ex. STAB-4K9QZ" style="flex:1;text-transform:uppercase"><button class="btn primary" id="rejoindre">Rejoindre</button></div>
        <div id="code-err" class="small" style="color:var(--ko)"></div>
      </div>
    </div>
    <div class="section"><h2>Mes défis entre amis</h2>
      ${histo.length ? `<table><tr><th>Code</th><th>Catégorie</th><th>Date</th><th>Score</th><th></th></tr>
        ${histo.slice().reverse().map(h => `<tr><td class="code" style="font-size:16px">${esc(h.code)}</td><td>${esc(cat(h.cat).nom)}</td><td>${esc(h.date)}</td><td><b>${fmt(h.score)}</b> (${h.justes}/${h.total})</td><td><a class="btn ghost small" href="#/defi/${esc(h.code)}">Classement</a></td></tr>`).join('')}</table>`
        : '<p class="mute">Aucun défi joué pour l’instant.</p>'}
    </div>`;
  $('#creer').onclick = () => {
    const c = $('#cat-defi').value;
    const code = CODES[c] + '-' + Math.floor(Math.random() * 36 ** 5).toString(36).toUpperCase().padStart(5, '0');
    $('#code-zone').innerHTML = `<p class="mute small" style="margin-top:14px">Code à partager :</p><div class="code">${code}</div>
      <div class="actions"><button class="btn ghost small" id="copier-code">Envoyer l’invitation</button><button class="btn primary small" id="jouer-code">Jouer maintenant →</button></div>`;
    $('#copier-code').onclick = e => partagerTexte(invitation(code), e.currentTarget);
    $('#jouer-code').onclick = () => jouerCode(code);
  };
  const rej = () => {
    const v = $('#code-in').value.trim();
    const lien = /#\/defi\/([\w-]+)(?:\/([\w-]+))?/.exec(v);
    const code = (lien ? lien[1] : v).toUpperCase();
    if (!decoderCode(code)) { $('#code-err').textContent = 'Code invalide : il doit ressembler à STAB-4K9QZ.'; return; }
    location.hash = '#/defi/' + code + (lien && lien[2] ? '/' + lien[2] : '');
  };
  $('#rejoindre').onclick = rej;
  $('#code-in').onkeydown = e => { if (e.key === 'Enter') rej(); };
}

let pseudoDemande = false;
function decoderCode(code) {
  const m = /^([A-Z]+)-([0-9A-Z]{5})$/.exec(code);
  if (!m) return null;
  const catId = Object.keys(CODES).find(k => CODES[k] === m[1]);
  return catId ? { catId, seed: hashStr(code) } : null;
}

function jouerCode(code) {
  if (!pseudo() && !pseudoDemande) { pseudoDemande = true; return demanderPseudo(() => jouerCode(code)); } // le pseudo sert au classement
  const { catId, seed } = decoderCode(code);
  const pool = ofCat(catId);
  lancerJeu({
    titre: `Défi ${code}`, chrono: true, items: tirage(pool, Math.min(NB_DEFI, pool.length), seed),
    rejouer: () => jouerCode(code),
    fin: r => {
      const h = store.get('amis', []);
      const deja = h.find(x => x.code === code);
      if (!deja) { h.push({ code, cat: catId, date: today().split('-').reverse().join('/'), score: r.score, justes: r.justes, total: r.total }); store.set('amis', h); }
      const officiel = deja || r;
      setTimeout(() => {
        afficherSalle(code, $('#salle'));
        $('#defi-partager').onclick = e => partagerTexte(invitation(code), e.currentTarget);
        if (urlClassement()) publierEtAfficher({ cat: catId, code, date: today(), score: officiel.score, justes: officiel.justes, total: officiel.total }, () => afficherSalle(code, $('#salle')));
      });
      return `${deja ? `<p>Partie hors classement : ton score officiel pour ce code reste ${fmt(deja.score)} pts.</p>` : ''}
        ${urlClassement() ? '<p id="publi" class="mute small">Publication au classement du défi…</p>' : ''}
        <div id="salle"></div>
        <button class="btn jaune" id="defi-partager">Envoyer mon score et le classement</button>`;
    },
  });
}

function pageClassements() {
  const rec = store.get('records', {});
  const jours = Object.keys(localStorage).filter(k => k.startsWith('qsii_jour_')).map(k => {
    const d = k.slice(10); const j = store.get('jour_' + d, {});
    return { d, total: Object.values(j).reduce((s, x) => s + x.score, 0), n: Object.keys(j).length };
  }).sort((a, b) => b.total - a.total);
  app.innerHTML = `
    <h1>Classements</h1>
    ${urlClassement() ? `
    <div class="section" style="margin-top:20px"><h2>Classement de la classe</h2>
      <div class="row" style="margin-bottom:12px">
        <button class="btn small onglet" data-o="jour">Aujourd’hui</button>
        <button class="btn small onglet" data-o="cat">Par catégorie</button>
        <button class="btn small onglet" data-o="cumul">Depuis le début</button>
        <span class="spacer"></span>
        <select id="cl-cat" style="display:none">${CATEGORIES.map(c => `<option value="${c.id}">${c.code} · ${c.nom}</option>`).join('')}</select>
      </div>
      <div id="cl-zone"><p class="mute">Chargement du classement…</p></div>
    </div>
    <div class="section"><h2>Défis entre amis</h2>
      <p class="mute small">Chaque code a son propre classement, avec tous ses joueurs. Il ne compte pas dans le classement ci-dessus.</p>
      <div class="row">${store.get('amis', []).slice(-8).reverse().map(h => `<a class="btn ghost small" href="#/defi/${esc(h.code)}">${esc(h.code)}</a>`).join('')}<a class="btn primary small" href="#/amis">Entrer un code</a></div>
    </div>
    <h2 class="section">Sur ce navigateur</h2>`
    : '<p class="mute small">Les scores sont enregistrés dans ce navigateur (aucun classement en ligne configuré). Pour comparer avec la classe, partagez vos résultats ou jouez le même code « Entre amis ».</p>'}
    <div class="section"><h2>Records par catégorie</h2>
      <table><tr><th>Catégorie</th><th>Record</th><th>Date</th><th>Joueur</th></tr>
      ${CATEGORIES.map(c => { const r = rec[c.id]; return `<tr><td>${tuileCat(c)} ${c.nom}</td><td>${r ? `<b>${fmt(r.score)}</b>` : '—'}</td><td>${r ? r.date.split('-').reverse().join('/') : ''}</td><td>${r ? esc(r.pseudo || '') : ''}</td></tr>`; }).join('')}
      </table></div>
    <div class="section"><h2>Mes meilleures journées</h2>
      ${jours.length ? `<table><tr><th>#</th><th>Date</th><th>Total</th><th>Défis joués</th></tr>
        ${jours.slice(0, 20).map((j, i) => `<tr><td>${rang(i)}</td><td>${j.d.split('-').reverse().join('/')}</td><td><b>${fmt(j.total)}</b></td><td>${j.n}/${CATEGORIES.length}</td></tr>`).join('')}</table>`
        : '<p class="mute">Joue un défi du jour pour apparaître ici.</p>'}
    </div>
    <div class="section"><button class="btn ghost small" id="reset">Effacer toutes mes données</button></div>`;
  $('#reset').onclick = () => {
    if (!confirm('Effacer définitivement scores, records, paliers et révisions de ce navigateur ?')) return;
    Object.keys(localStorage).filter(k => k.startsWith('qsii_')).forEach(k => localStorage.removeItem(k));
    majPseudo(); pageClassements();
  };
  if (urlClassement()) classementClasse();
}

async function classementClasse() {
  let donnees = null, onglet = 'jour';
  const zone = () => $('#cl-zone');
  const rendre = () => {
    if (!zone()) return;
    app.querySelectorAll('.onglet').forEach(b => b.className = 'btn small onglet ' + (b.dataset.o === onglet ? 'primary' : 'ghost'));
    $('#cl-cat').style.display = onglet === 'cat' ? '' : 'none';
    if (!donnees) return;
    const pts = { titre: 'Score', val: l => `<b>${fmt(l.score)}</b>` };
    if (onglet === 'jour') zone().innerHTML = `<p class="mute small">Total des défis du jour, ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.</p>` + tableClassement(donnees.jour, [pts, { titre: 'Défis joués', val: l => `${+l.n}/${CATEGORIES.length}` }]);
    else if (onglet === 'cat') zone().innerHTML = `<p class="mute small">Défi du jour de cette catégorie.</p>` + tableClassement(donnees.categories[$('#cl-cat').value] || [], [pts, { titre: 'Bonnes réponses', val: l => `${+l.justes}/${NB_DEFI}` }]);
    else zone().innerHTML = `<p class="mute small">Cumul de tous les défis du jour joués, sans les défis entre amis.</p>` + tableClassement(donnees.cumul, [pts, { titre: 'Défis joués', val: l => +l.n }]);
  };
  app.querySelectorAll('.onglet').forEach(b => b.onclick = () => { onglet = b.dataset.o; rendre(); });
  $('#cl-cat').onchange = rendre;
  rendre();
  try {
    await viderAttente();
    donnees = await appel({ action: 'classement', date: today() });
    rendre();
  } catch (e) {
    if (zone()) zone().innerHTML = `<p class="mute">Classement indisponible : ${esc(horsLigne(e) ? 'pas de connexion.' : e.message)}</p>`;
  }
}

/* ───────── DS : questions à savoir refaire ───────── */
function pageDS() {
  const parDS = Object.keys(DS_INFOS).map(ds => ({ ds, qs: QUESTIONS.filter(q => q.ds === ds) }));
  const tous = QUESTIONS.filter(q => q.ds);
  app.innerHTML = `
    <h1>À savoir refaire (DS)</h1>
    <p class="mute">Les questions de DS signalées dans les remarques générales comme incontournables. Chaque quiz reprend la démarche attendue sur ces questions.</p>
    <div class="grid">${parDS.map(({ ds, qs }, j) => {
      const nums = [...new Set(qs.map(q => q.dsq))].sort((a, b) => a - b);
      return `<div class="card">${tuile(ds.slice(2), j % 3)}<h3>${ds} · ${esc(DS_INFOS[ds])}</h3>
        <p class="mute small">Questions à savoir refaire : ${nums.map(n => 'Q' + n).join(', ')}</p>
        <div class="row"><span class="tag">${qs.length} questions</span><span class="spacer"></span>
        <button class="btn primary" data-ds="${ds}">Lancer le quiz →</button></div></div>`;
    }).join('')}</div>
    <div class="row" style="margin-top:20px"><label><input type="checkbox" id="chrono"> Chronométré (${DUREE} s)</label><span class="spacer"></span>
      <button class="btn jaune" data-ds="">Tous les DS (${tous.length} questions) →</button></div>`;
  app.querySelectorAll('[data-ds]').forEach(b => b.onclick = () => {
    const ds = b.dataset.ds; const pool = ds ? QUESTIONS.filter(q => q.ds === ds) : tous;
    const chrono = $('#chrono').checked;
    const titre = ds ? ds + ' · à savoir refaire' : 'DS · à savoir refaire';
    const lancer = () => lancerJeu({ titre, items: tirage(pool, pool.length), chrono, rejouer: lancer });
    lancer();
  });
}

/* Ouvre une seule question, par exemple depuis le tableur de statistiques : #/question/c1-12 (non comptée). */
function pageQuestion(id) {
  const q = byId[id];
  if (!q) return pageAccueil();
  lancerJeu({ titre: 'Question ' + id, items: tirage([q], 1), chrono: false, apercu: true });
}

/* ───────── Routeur ───────── */
function route() {
  const h = location.hash || '#/accueil';
  const [, page, arg, donnees] = h.split('/');
  if (page !== 'jeu' && jeu) { clearInterval(jeu.timer); }
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#/' + (page === 'defi' ? 'amis' : page)));
  window.scrollTo(0, 0);
  switch (page) {
    case 'entrainer': return pageEntrainer(arg);
    case 'defis': return pageDefis();
    case 'parcours': return pageParcours();
    case 'amis': return pageAmis();
    case 'defi': return pageDefi(arg, donnees);
    case 'classements': return pageClassements();
    case 'ds': return pageDS();
    case 'question': return pageQuestion(arg);
    case 'jeu': if (jeu && $('.game')) return; return pageAccueil();
    default: return pageAccueil();
  }
}
window.addEventListener('hashchange', route);
$('#pseudo-btn').onclick = () => demanderPseudo();
$('#modal').onclick = e => { if (e.target.id === 'modal') fermerModal(); };
majPseudo();
if (urlStats()) $('#info-stats').textContent = 'Pour améliorer le quiz, le numéro des questions, le résultat (juste ou faux), le nombre de visites et de parties et le type d’appareil (téléphone, tablette ou ordinateur) sont transmis de façon anonyme, sans ton pseudo.';
noterVisite();
route();
viderAttente();
