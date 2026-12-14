#!/usr/bin/env node
'use strict';

/*
 * Bouwt de quizzen.
 *
 *   node build.js                      bouw alle quizzen en het overzicht
 *   node build.js aardrijkskunde/de-wijk   bouw alleen die quiz (en het overzicht)
 *   node build.js --check              alleen controleren, niets schrijven
 *
 * Elke quiz is een map met:
 *   quiz.json   titel, teksten, mascotte (zie aardrijkskunde/de-wijk/quiz.json)
 *   vragen.md   de vragen in tabelvorm (zie aardrijkskunde/de-wijk/vragen.md)
 *   image/      plaatjes bij de vragen en de vier poses van de mascotte
 * Het resultaat is een losse index.html naast quiz.json. Er is geen npm nodig.
 *
 * Formaat van een vraagregel: | Nr | Vraag | Goed | Fout | Plaatje | Uitleg | Niveau |
 *   Fout   : foute antwoorden gescheiden door ' ; '.
 *   Goed   : normaal 1 antwoord. Meerdere goede antwoorden: scheid ze ook met ' ; '
 *            (vraag met meerdere antwoorden). Dan wordt "a" in de data een lijst (anders een
 *            tekst) en toont de quiz keuzevakjes met een knop Controleren. Eisen: minstens 2
 *            goede en 2 tot 4 foute antwoorden, geen dubbelen, goed en fout overlappen niet,
 *            geen Waar/Niet waar. Alles goed = volle punten, deels goed = halve punten,
 *            niets goed = 0 (zie engine/scoring.js).
 * engine/scoring.js en engine/quiz.js worden samen in elke index.html gezet.
 * Test van de puntentelling: node tools/test-scoring.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const ENGINE = path.join(ROOT, 'engine');
const SKIP_DIRS = new Set(['engine', 'node_modules', 'image', 'bron']);

const DEFAULTS = {
  headerEmoji: '📚',
  skyline: '📚✏️🌍🎒🧠⭐📖🎨🎒📚',
  confetti: ['🎉', '⭐', '🎈', '✨', '🎊', '🌟'],
  modeSizes: [10, 20, 50, 'all'],
  questions: 'vragen.md',
  endTitles: [
    'Meester! Wat een topscore!',
    'Expert! Super gedaan!',
    'Goed bezig!',
    'Goed geprobeerd! Oefenen maakt je slimmer!'
  ],
  phrases: {
    think: [
      'Hmm, welk antwoord is goed?', 'Denk goed na!', 'Ik weet het bijna...',
      'Wat denk jij?', 'Kies maar!', 'Dit kun jij!'
    ],
    right: [
      'Hoera! Dat is goed!', 'Kei goed gedaan!', '{mascot} danst van blijdschap!',
      'Joepie! Helemaal goed!', 'Jij weet het wel!', 'Topper! {mascot} is super trots!',
      'Boem! Raak!', 'Yes! Wat slim van jou!', '{mascot} doet een vreugdedansje!'
    ],
    wrong: [
      'Oeps! {mascot} gleed uit over een bananenschil!', 'Plof! Dat was het niet.',
      'Hihi, bijna! De volgende lukt vast wel.', 'Oei, {mascot} viel om van schrik!',
      'Boing! Dat was niet goed.', 'Ai, daar ging {mascot} onderuit!',
      'Niet erg, van fouten leer je!', 'Oeps! Probeer de volgende maar!'
    ]
  }
};

const DEFAULT_LEVEL_NAMES = ['Makkelijk', 'Gewoon', 'Pittig', 'Expert'];
const REQUIRED = ['title', 'fullName', 'subject', 'theme', 'description', 'intro', 'source'];
const POSES = ['blij', 'oeps', 'denkt', 'feest'];

// ---------------------------------------------------------------- helpers

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function render(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (m, key) => {
    if (!(key in vars)) throw new Error('Onbekende plaatshouder in template: ' + m);
    return vars[key];
  });
}

function findQuizzes(dir, found) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const sub = path.join(dir, entry.name);
    if (fs.existsSync(path.join(sub, 'quiz.json'))) found.push(sub);
    findQuizzes(sub, found);
  }
  return found;
}

function parseQuestions(file) {
  const md = fs.readFileSync(file, 'utf8');
  const out = [];
  const errors = [];
  for (const line of md.split('\n')) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map(s => s.trim());
    // 6 kolommen, of 7 als er een niveau (1 t/m 4) achter staat.
    if (cells.length !== 6 && cells.length !== 7) {
      errors.push('Verkeerd aantal kolommen (' + cells.length + ' i.p.v. 6 of 7): ' + line.slice(0, 60));
      continue;
    }
    const [nr, q, a, wrong, img, e, level] = cells;
    const goods = a.split(' ; ').map(s => s.trim()).filter(Boolean);
    const item = {
      n: Number(nr), q, a: goods.length > 1 ? goods : a,
      w: wrong.split(' ; ').map(s => s.trim()).filter(Boolean),
      i: img === '-' ? '' : img,
      e
    };
    if (level !== undefined) item.l = Number(level);
    out.push(item);
  }
  return { questions: out, errors };
}

function validate(quiz, questions, imageDir) {
  const errors = [];
  const seen = new Map();

  for (const key of REQUIRED) if (!quiz[key]) errors.push('quiz.json: "' + key + '" ontbreekt');
  if (!quiz.mascot || !quiz.mascot.name || !quiz.mascot.description) {
    errors.push('quiz.json: mascot.name en mascot.description zijn verplicht');
  } else {
    for (const pose of POSES) {
      const f = quiz.mascot.poses && quiz.mascot.poses[pose];
      if (!f) errors.push('quiz.json: mascot.poses.' + pose + ' ontbreekt');
      else if (!fs.existsSync(path.join(imageDir, f))) errors.push('mascotplaatje ontbreekt: image/' + f);
    }
  }
  if (typeof quiz.intro === 'string' && !quiz.intro.includes('{count}')) {
    errors.push('quiz.json: "intro" moet {count} bevatten');
  }
  if (!Array.isArray(quiz.endTitles) || quiz.endTitles.length !== 4) errors.push('quiz.json: endTitles moet 4 teksten hebben');

  if (!questions.length) errors.push('geen vragen gevonden');
  if (quiz.expectedCount && questions.length !== quiz.expectedCount) {
    errors.push('aantal vragen is ' + questions.length + ', verwacht ' + quiz.expectedCount);
  }

  // Niveaus: of alle vragen hebben er een (1 t/m 4), of geen enkele.
  const withLevel = questions.filter(x => x.l !== undefined).length;
  if (withLevel && withLevel !== questions.length) errors.push('niveau staat bij ' + withLevel + ' van de ' + questions.length + ' vragen (alles of niets)');
  if (quiz.levelNames && (!Array.isArray(quiz.levelNames) || quiz.levelNames.length !== 4)) errors.push('quiz.json: levelNames moet 4 namen hebben');
  if (quiz.fullName === '') errors.push('quiz.json: fullName mag niet leeg zijn');

  questions.forEach((x, k) => {
    const id = '#' + x.n;
    if (x.l !== undefined && ![1, 2, 3, 4].includes(x.l)) errors.push(id + ': niveau moet 1, 2, 3 of 4 zijn');
    if (x.n !== k + 1) errors.push('nummering klopt niet bij positie ' + (k + 1) + ': ' + x.n);
    const key = x.q.toLowerCase();
    if (seen.has(key)) errors.push('dubbele vraag: #' + seen.get(key) + ' en ' + id);
    seen.set(key, x.n);

    if (!x.q || !x.a || !x.e) errors.push(id + ': leeg veld');
    if (Array.isArray(x.a)) {
      if (x.a.length < 2) errors.push(id + ': minstens 2 goede antwoorden nodig');
      if (x.w.length < 2 || x.w.length > 4) errors.push(id + ': ' + x.w.length + ' foute antwoorden (verwacht 2 t/m 4 bij meerdere goede antwoorden)');
      const all = x.a.concat(x.w).map(s => s.toLowerCase());
      if (new Set(all).size !== all.length) errors.push(id + ': dubbele antwoorden (of goed en fout overlappen)');
      if (x.a.some(s => s === 'Waar' || s === 'Niet waar')) errors.push(id + ': Waar/Niet waar kan niet bij meerdere goede antwoorden');
      if (/^Waar of niet waar:/.test(x.q)) errors.push(id + ': "Waar of niet waar:" kan niet bij meerdere goede antwoorden');
    } else {
    const tf = x.a === 'Waar' || x.a === 'Niet waar';
    if (tf) {
      const other = x.a === 'Waar' ? 'Niet waar' : 'Waar';
      if (x.w.length !== 1 || x.w[0] !== other) errors.push(id + ': Waar/Niet waar klopt niet');
      if (!/^Waar of niet waar:/.test(x.q)) errors.push(id + ': begint niet met "Waar of niet waar:"');
    } else {
      if (x.w.length < 2 || x.w.length > 3) errors.push(id + ': ' + x.w.length + ' foute antwoorden (verwacht 2 of 3)');
      const all = [x.a].concat(x.w).map(s => s.toLowerCase());
      if (new Set(all).size !== all.length) errors.push(id + ': dubbele antwoorden');
    }
    }
    if (x.i && !fs.existsSync(path.join(imageDir, x.i + '.png'))) errors.push(id + ': plaatje ontbreekt: image/' + x.i + '.png');
    if (/[<>]/.test(x.q + [].concat(x.a).join('') + x.w.join('') + x.e)) errors.push(id + ': < of > in tekst');
  });
  return errors;
}

// ---------------------------------------------------------------- quiz bouwen

function loadQuiz(dir) {
  const quiz = JSON.parse(fs.readFileSync(path.join(dir, 'quiz.json'), 'utf8'));
  const merged = Object.assign({}, DEFAULTS, quiz);
  merged.phrases = {
    think: DEFAULTS.phrases.think.concat((quiz.phrases && quiz.phrases.think) || []),
    right: DEFAULTS.phrases.right.concat((quiz.phrases && quiz.phrases.right) || []),
    wrong: DEFAULTS.phrases.wrong.concat((quiz.phrases && quiz.phrases.wrong) || [])
  };
  merged.pageTitle = quiz.pageTitle || quiz.title;
  return merged;
}

function buildQuiz(dir, check, assets) {
  const rel = path.relative(ROOT, dir);
  const quiz = loadQuiz(dir);
  const parsed = parseQuestions(path.join(dir, quiz.questions));
  const errors = parsed.errors.concat(validate(quiz, parsed.questions, path.join(dir, 'image')));
  if (errors.length) return { rel, errors };

  const hasLevels = parsed.questions.some(x => x.l !== undefined);
  const questionLines = parsed.questions.map(x => {
    const o = { n: x.n, q: x.q, a: x.a, w: x.w, i: x.i, e: x.e };
    if (hasLevels) o.l = x.l;
    return '    ' + JSON.stringify(o);
  }).join(',\n');
  const rest = {
    mascot: { name: quiz.mascot.name, poses: quiz.mascot.poses },
    phrases: quiz.phrases,
    endTitles: quiz.endTitles,
    confetti: quiz.confetti,
    modeSizes: quiz.modeSizes
  };
  if (hasLevels) rest.levelNames = quiz.levelNames || DEFAULT_LEVEL_NAMES;
  const restJson = jsonForScript(rest).slice(1); // zonder openende {
  const data = '{\n  "questions": [\n' + questionLines.replace(/</g, '\\u003c') + '\n  ],\n  ' + restJson;

  // "homeHref" in quiz.json: weglaten = relatieve link naar het overzicht, "" = geen link
  // (handig als je de quiz los uploadt, zonder het overzicht ernaast), anders de opgegeven url.
  let homeLink = '';
  if (quiz.homeHref !== '') {
    const home = typeof quiz.homeHref === 'string'
      ? quiz.homeHref
      : path.relative(dir, path.join(ROOT, 'index.html')).split(path.sep).join('/');
    homeLink = '<a class="btn small ghost home" href="' + esc(home) + '">← Alle toetsen</a>';
  }
  const html = render(assets.template, {
    css: assets.css,
    js: assets.js,
    data,
    pageTitle: esc(quiz.pageTitle),
    description: esc(quiz.description),
    title: esc(quiz.title),
    headerEmoji: esc(quiz.headerEmoji),
    homeLink,
    mascotName: esc(quiz.mascot.name),
    mascotDescription: esc(quiz.mascot.description),
    poseBlij: esc(quiz.mascot.poses.blij),
    poseDenkt: esc(quiz.mascot.poses.denkt),
    poseFeest: esc(quiz.mascot.poses.feest),
    intro: esc(quiz.intro).replace('{count}', '<strong id="total-questions">' + parsed.questions.length + '</strong>'),
    skyline: esc(quiz.skyline),
    footer: esc(quiz.source)
  });

  const target = path.join(dir, 'index.html');
  if (!check) fs.writeFileSync(target, html, 'utf8');
  return { rel, dir, errors: [], count: parsed.questions.length, hasLevels, quiz, target, bytes: Buffer.byteLength(html) };
}

// ---------------------------------------------------------------- overzicht

function buildOverview(results, check, assets) {
  const bySubject = new Map();
  for (const r of results) {
    const subject = r.quiz.subject;
    if (!bySubject.has(subject)) bySubject.set(subject, []);
    bySubject.get(subject).push(r);
  }
  const groups = [];
  for (const subject of Array.from(bySubject.keys()).sort((a, b) => a.localeCompare(b, 'nl'))) {
    const items = bySubject.get(subject).sort((a, b) => a.quiz.title.localeCompare(b.quiz.title, 'nl'));
    groups.push(
      '  <section class="group" aria-labelledby="g-' + esc(subject.toLowerCase().replace(/\W+/g, '-')) + '">\n' +
      '    <h2 id="g-' + esc(subject.toLowerCase().replace(/\W+/g, '-')) + '">' + esc(subject) + '</h2>\n' +
      '    <ul class="quiz-list">\n' +
      items.map(r => {
        const href = r.rel.split(path.sep).join('/') + '/index.html';
        return '      <li><a class="quiz-card" href="' + esc(href) + '">' +
          '<span class="qc-emoji" aria-hidden="true">' + esc(r.quiz.headerEmoji) + '</span>' +
          '<span class="qc-title">' + esc(r.quiz.title) + '</span>' +
          '<span class="qc-sub">' + esc(r.quiz.theme) + ' · ' + r.count + ' vragen</span></a></li>';
      }).join('\n') + '\n' +
      '    </ul>\n  </section>'
    );
  }
  const html = render(assets.overview, {
    css: assets.css,
    pageTitle: 'Oefen-quizzen',
    title: 'Oefen-quizzen',
    groups: groups.join('\n'),
    footer: 'Kies een quiz en veel plezier!'
  });
  if (!check) fs.writeFileSync(path.join(ROOT, 'index.html'), html, 'utf8');
  return Buffer.byteLength(html);
}

// ---------------------------------------------------------------- lijst van alle toetsen
// toetsen.html: een gesorteerde lijst met de volledige naam van elke toets. De links zijn
// relatief aan de map waarin toetsen.html online staat (standaard: <mapnaam>/ ; override met
// "webPath" in quiz.json, bijvoorbeeld "./" voor een quiz die direct in die map staat).

function buildToetsen(results, check, assets) {
  const sorted = results.slice().sort((a, b) =>
    a.quiz.fullName.localeCompare(b.quiz.fullName, 'nl', { numeric: true, sensitivity: 'base' }));
  // De PDF's van de lesstof (map bron/ van de quiz). Ze staan online in de map "pdfs/"
  // naast toetsen.html, met dezelfde bestandsnaam.
  const PDF_DIR = 'pdfs/';
  const pdfLabel = file => {
    if (/^Leerblad(en)?-/i.test(file)) return { text: 'Leerblad', order: 0 };
    if (/^Begrippenlijst-/i.test(file)) return { text: 'Begrippenlijst', order: 1 };
    if (/^Woordenlijst-/i.test(file)) return { text: 'Woordenlijst', order: 1 };
    return { text: file.replace(/\.pdf$/i, ''), order: 2 };
  };
  const pdfsOf = dir => {
    const bron = path.join(dir, 'bron');
    if (!fs.existsSync(bron)) return [];
    return fs.readdirSync(bron).filter(f => /\.pdf$/i.test(f) && !f.startsWith('.'))
      .map(f => Object.assign({ file: f }, pdfLabel(f)))
      .sort((a, b) => a.order - b.order || a.file.localeCompare(b.file, 'nl'));
  };

  const items = sorted.map(r => {
    const href = typeof r.quiz.webPath === 'string' ? r.quiz.webPath : path.basename(r.dir) + '/';
    const pdfs = pdfsOf(r.dir);
    const pdfRow = pdfs.length
      ? '\n      <p class="pdf-links"><span class="pdf-label">Lesstof voor ouders (PDF):</span> ' +
        pdfs.map(p => '<a class="pdf-link" href="' + esc(PDF_DIR + encodeURIComponent(p.file)) + '" target="_blank" rel="noopener" ' +
          'aria-label="' + esc(p.text + ' van ' + r.quiz.fullName + ' (PDF, opent in een nieuw tabblad)') + '">' +
          '<span aria-hidden="true">📄</span> ' + esc(p.text) + '</a>').join(' ') + '</p>'
      : '';
    r.pdfCount = pdfs.length;
    return '    <li class="quiz-item">\n      <a class="quiz-card" href="' + esc(href) + '">' +
      '<span class="qc-emoji" aria-hidden="true">' + esc(r.quiz.headerEmoji) + '</span>' +
      '<span class="qc-text"><span class="qc-title">' + esc(r.quiz.fullName) + '</span>' +
      '<span class="qc-sub">' + r.count + ' vragen' + (r.hasLevels ? ' in 4 niveaus' : '') + ' · met ' + esc(r.quiz.mascot.name) + '</span></span></a>' +
      pdfRow + '\n    </li>';
  }).join('\n');
  const html = render(assets.toetsen, {
    css: assets.css,
    pageTitle: 'Alle toetsen',
    title: 'Alle toetsen',
    count: String(sorted.length),
    items,
    footer: 'Kies een toets en veel plezier!'
  });
  if (!check) fs.writeFileSync(path.join(ROOT, 'toetsen.html'), html, 'utf8');
  return { size: Buffer.byteLength(html), names: sorted.map(r => r.quiz.fullName) };
}

// ---------------------------------------------------------------- main

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const only = args.filter(a => !a.startsWith('--')).map(a => path.resolve(ROOT, a));

  const assets = {
    template: fs.readFileSync(path.join(ENGINE, 'template.html'), 'utf8'),
    overview: fs.readFileSync(path.join(ENGINE, 'overview.html'), 'utf8'),
    toetsen: fs.readFileSync(path.join(ENGINE, 'toetsen.html'), 'utf8'),
    css: fs.readFileSync(path.join(ENGINE, 'quiz.css'), 'utf8').trimEnd(),
    js: fs.readFileSync(path.join(ENGINE, 'scoring.js'), 'utf8').trimEnd() + '\n\n' + fs.readFileSync(path.join(ENGINE, 'quiz.js'), 'utf8').trimEnd()
  };

  const dirs = findQuizzes(ROOT, []);
  if (!dirs.length) { console.error('Geen quizzen gevonden (mappen met quiz.json).'); process.exit(1); }

  let failed = false;
  const built = [];
  for (const dir of dirs) {
    // Een quiz die niet gekozen is wordt wel gelezen voor het overzicht, maar niet herschreven.
    const skipWrite = only.length > 0 && !only.includes(dir);
    const r = buildQuiz(dir, check || skipWrite, assets);
    if (r.errors.length) {
      failed = true;
      console.error('FOUT in ' + r.rel + ':');
      r.errors.forEach(e => console.error('  - ' + e));
    } else {
      built.push(r);
      console.log((check || skipWrite ? 'ok      ' : 'gebouwd ') + r.rel + '/index.html  (' + r.count + ' vragen, ' + Math.round(r.bytes / 1024) + ' KiB)');
    }
  }
  if (failed) process.exit(1);

  const size = buildOverview(built, check, assets);
  console.log((check ? 'ok      ' : 'gebouwd ') + 'index.html  (overzicht van ' + built.length + ' quiz' + (built.length === 1 ? '' : 'zen') + ', ' + Math.round(size / 1024) + ' KiB)');

  const toetsen = buildToetsen(built, check, assets);
  console.log((check ? 'ok      ' : 'gebouwd ') + 'toetsen.html  (' + built.length + ' toetsen, ' + Math.round(toetsen.size / 1024) + ' KiB)');
  toetsen.names.forEach(n => console.log('          - ' + n));
}

main();
