(function () {
  'use strict';

  // ---------------------------------------------------------------
  // Alles wat per quiz verschilt komt uit window.QUIZ (zie build.js):
  //   questions : [{ n, q, a, w, i, e }]  (n = nummer, q = vraag, a = goed antwoord
  //               (tekst) of, bij meerdere goede antwoorden, een lijst teksten,
  //               w = foute antwoorden, i = plaatje in image/, e = uitleg)
  // De puntentelling staat in scoring.js (QuizScoring), dat vóór dit bestand komt.
  //   mascot    : { name, poses: { blij, oeps, denkt, feest } }  (bestandsnamen in image/)
  //   phrases   : { think, right, wrong }  ({mascot} wordt de naam van de mascotte)
  //   endTitles : 4 teksten voor het eindscherm, van hoog naar laag
  //   confetti  : emoji voor de confetti
  //   modeSizes : aantal vragen per ronde; "all" = alle vragen
  // ---------------------------------------------------------------
  var QUIZ = window.QUIZ;
  var QUESTIONS = QUIZ.questions;
  var MASCOT = QUIZ.mascot.name;

  function fill(text) { return text.split('{mascot}').join(MASCOT); }

  var MODE_STYLE = {
    10: { name: 'Snel', emoji: '🐇' },
    20: { name: 'Normaal', emoji: '🚲' },
    30: { name: 'Middel', emoji: '🚕' },
    50: { name: 'Lang', emoji: '🚌' },
    all: { name: 'Alle vragen', emoji: '🚀' }
  };

  // Niveaus (optioneel): alleen als de vragen een niveau hebben (QUIZ.levelNames).
  var LEVELS = QUIZ.levelNames || null;
  var LEVEL_STARS = ['⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐'];

  // De vragen die bij het gekozen niveau horen (0 = alle niveaus).
  function poolFor(level) {
    if (!LEVELS || !level) { return QUESTIONS; }
    return QUESTIONS.filter(function (q) { return q.l === level; });
  }

  // De keuzes voor het aantal vragen, afhankelijk van hoeveel vragen er in de pool zitten.
  function modesFor(count) {
    var list = [];
    QUIZ.modeSizes.forEach(function (size) {
      if (size === 'all') { return; }
      if (size < count) {
        var s = MODE_STYLE[size] || { name: size + ' vragen', emoji: '🎯' };
        list.push({ n: size, name: s.name, emoji: s.emoji });
      }
    });
    list.push({ n: count, name: MODE_STYLE.all.name, emoji: MODE_STYLE.all.emoji });
    return list;
  }

  var POSE = {
    denkt: { src: 'image/' + QUIZ.mascot.poses.denkt, alt: MASCOT + ' denkt na' },
    blij:  { src: 'image/' + QUIZ.mascot.poses.blij,  alt: MASCOT + ' is blij' },
    oeps:  { src: 'image/' + QUIZ.mascot.poses.oeps,  alt: MASCOT + ' is uitgegleden over een bananenschil' },
    feest: { src: 'image/' + QUIZ.mascot.poses.feest, alt: MASCOT + ' viert feest met een beker' }
  };

  var THINK = QUIZ.phrases.think.map(fill);
  var RIGHT = QUIZ.phrases.right.map(fill);
  var WRONG = QUIZ.phrases.wrong.map(fill);
  var CONFETTI = QUIZ.confetti;

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function $(id) { return document.getElementById(id); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  var isTF = QuizScoring.isTF;
  var isMulti = QuizScoring.isMulti;
  function restart(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  var state = {
    screen: 'start', total: 0, list: [], i: 0, score: 0, correct: 0,
    streak: 0, best: 0, answered: false, current: null, opts: [], picked: [], level: 0
  };

  // ---------------------------------------------------------------
  // Geluid (kleine pieptoontjes met WebAudio, aan/uit te zetten)
  // ---------------------------------------------------------------
  var audioCtx = null;
  var soundOn = true;

  function ctx() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { audioCtx = new AC(); }
    }
    if (audioCtx && audioCtx.state === 'suspended') { audioCtx.resume(); }
    return audioCtx;
  }
  function tone(freq, t0, dur, type, vol, freqEnd) {
    var ac = ctx();
    if (!ac) { return; }
    var o = ac.createOscillator();
    var g = ac.createGain();
    var t = ac.currentTime + t0;
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) { o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur); }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(ac.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  function sound(kind) {
    if (!soundOn) { return; }
    try {
      if (kind === 'right') {
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f, k) { tone(f, k * 0.09, 0.22, 'triangle', 0.16); });
      } else if (kind === 'streak') {
        [659.25, 783.99, 987.77, 1318.5, 1567.98].forEach(function (f, k) { tone(f, k * 0.08, 0.25, 'triangle', 0.16); });
      } else if (kind === 'wrong') {
        tone(330, 0, 0.45, 'sawtooth', 0.09, 110);
        tone(220, 0.05, 0.4, 'square', 0.05, 80);
      } else if (kind === 'end') {
        [523.25, 523.25, 523.25, 698.46, 659.25, 698.46, 880].forEach(function (f, k) { tone(f, k * 0.14, 0.3, 'triangle', 0.16); });
      } else if (kind === 'click') {
        tone(440, 0, 0.06, 'sine', 0.08);
      }
    } catch (err) { /* geluid is bijzaak */ }
  }

  // ---------------------------------------------------------------
  // Effecten
  // ---------------------------------------------------------------
  function confetti(count) {
    if (reduceMotion) { return; }
    var box = $('confetti');
    for (var k = 0; k < count; k++) {
      var s = document.createElement('span');
      s.className = 'confetto';
      s.textContent = pick(CONFETTI);
      s.style.left = (Math.random() * 100) + '%';
      s.style.fontSize = (18 + Math.random() * 18) + 'px';
      s.style.animationDuration = (2.2 + Math.random() * 2) + 's';
      s.style.animationDelay = (Math.random() * 0.4) + 's';
      s.style.setProperty('--dx', (Math.random() * 300 - 150) + 'px');
      s.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
      s.addEventListener('animationend', function (ev) {
        if (ev.target.parentNode) { ev.target.parentNode.removeChild(ev.target); }
      });
      box.appendChild(s);
    }
  }

  function banana(wrap) {
    if (reduceMotion) { return; }
    var b = document.createElement('span');
    b.className = 'banana';
    b.textContent = '🍌';
    b.addEventListener('animationend', function () {
      if (b.parentNode) { b.parentNode.removeChild(b); }
    });
    wrap.appendChild(b);
  }

  function setMascot(pose, cls) {
    var img = $('mascot');
    img.src = POSE[pose].src;
    img.alt = POSE[pose].alt;
    var wrap = $('mascot-wrap');
    wrap.className = 'mascot-wrap';
    void wrap.offsetWidth;
    wrap.className = 'mascot-wrap ' + cls;
    return wrap;
  }

  function say(text) {
    var live = $('live');
    live.textContent = '';
    window.setTimeout(function () { live.textContent = text; }, 60);
  }

  function countUp(el, to) {
    if (reduceMotion || to === 0) { el.textContent = to; return; }
    var t0 = null;
    window.setTimeout(function () { el.textContent = to; }, 1100);
    function step(t) {
      if (t0 === null) { t0 = t; }
      var p = Math.min(1, (t - t0) / 900);
      el.textContent = Math.round(to * p);
      if (p < 1) { window.requestAnimationFrame(step); }
    }
    window.requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------
  // Schermen
  // ---------------------------------------------------------------
  function show(name) {
    ['start', 'quiz', 'end'].forEach(function (k) { $('screen-' + k).hidden = (k !== name); });
    state.screen = name;
    window.scrollTo(0, 0);
  }

  function updateHud() {
    $('score').textContent = state.score;
    $('streak').textContent = state.streak;
    $('streakbox').classList.toggle('hot', state.streak >= 3);
  }

  function startGame(n) {
    var pool = poolFor(state.level);
    state.total = Math.min(n, pool.length);
    state.list = shuffle(pool).slice(0, state.total);
    state.i = 0; state.score = 0; state.correct = 0; state.streak = 0; state.best = 0;
    $('qtotal').textContent = state.total;
    $('bar').setAttribute('aria-valuemax', state.total);
    updateHud();
    show('quiz');
    showQuestion();
  }

  function showQuestion() {
    var q = state.list[state.i];
    state.current = q;
    state.answered = false;
    state.picked = [];
    state.opts = isTF(q) ? ['Waar', 'Niet waar'] : shuffle(QuizScoring.answersOf(q).concat(q.w));

    $('qnum').textContent = state.i + 1;
    $('barfill').style.width = (state.i / state.total * 100) + '%';
    $('bar').setAttribute('aria-valuenow', state.i);

    var img = $('qimg');
    if (q.i) {
      img.src = 'image/' + q.i + '.png';
      img.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
    }

    $('qtext').textContent = q.q;

    var multi = isMulti(q);
    var nGood = QuizScoring.answersOf(q).length;
    var qm = $('qmulti');
    qm.hidden = !multi;
    qm.textContent = multi ? 'Kies ' + nGood + ' antwoorden' : '';
    var chk = $('btn-check');
    chk.hidden = !multi;
    chk.disabled = true;
    $('hint').textContent = multi
      ? 'Tip: met de toets 1, 2, 3 of 4 kies je een antwoord, met Enter controleer je.'
      : 'Tip: je kunt ook op de toets 1, 2, 3 of 4 drukken.';

    var lv = $('qlevel');
    if (LEVELS && q.l) {
      lv.textContent = LEVEL_STARS[q.l - 1] + ' ' + LEVELS[q.l - 1];
      lv.hidden = false;
    } else {
      lv.hidden = true;
    }

    var box = $('answers');
    box.textContent = '';
    box.className = 'answers' + (isTF(q) ? ' tf' : '');
    state.opts.forEach(function (text, k) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ans';
      var key = document.createElement('span');
      key.className = 'key';
      key.setAttribute('aria-hidden', 'true');
      key.textContent = k + 1;
      var label = document.createElement('span');
      label.className = 'txt';
      label.textContent = text;
      var mark = document.createElement('span');
      mark.className = 'mark';
      mark.setAttribute('aria-hidden', 'true');
      if (multi) {
        b.setAttribute('aria-pressed', 'false');
        mark.textContent = '☐';
      }
      b.appendChild(key);
      b.appendChild(label);
      b.appendChild(mark);
      b.addEventListener('click', function () { if (multi) { toggle(k); } else { answer(k); } });
      box.appendChild(b);
    });

    $('feedback').hidden = true;
    setMascot('denkt', 'thinking');
    $('bubble').textContent = pick(THINK);
    restart($('card'), 'enter');
    $('qtext').focus({ preventScroll: true });
    if (state.i > 0) { $('card').scrollIntoView({ block: 'start' }); }
  }

  // Meerdere-antwoorden-vraag: een antwoord aan- of uitzetten.
  function toggle(k) {
    if (state.answered) { return; }
    var at = state.picked.indexOf(k);
    if (at > -1) { state.picked.splice(at, 1); } else { state.picked.push(k); }
    var b = $('answers').children[k];
    var on = at === -1;
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('picked', on);
    b.querySelector('.mark').textContent = on ? '☑' : '☐';
    $('btn-check').disabled = state.picked.length === 0;
    sound('click');
  }

  function check() {
    if (state.answered || state.picked.length === 0) { return; }
    answer(state.picked.slice());
  }

  // idx: nummer van het gekozen antwoord, of een lijst nummers bij meerdere goede antwoorden.
  function answer(idx) {
    if (state.answered) { return; }
    state.answered = true;
    var q = state.current;
    var multi = isMulti(q);
    var picked = [].concat(idx);
    var chosen = picked.map(function (k) { return state.opts[k]; });
    var good = QuizScoring.answersOf(q);
    var res = QuizScoring.apply(state, q, chosen);
    var ok = res.result === 'full';
    var half = res.result === 'half';
    state.score = res.state.score; state.correct = res.state.correct;
    state.streak = res.state.streak; state.best = res.state.best;
    var pts = res.pts;
    $('btn-check').hidden = true;

    Array.prototype.forEach.call($('answers').children, function (b, k) {
      b.disabled = true;
      var mark = b.querySelector('.mark');
      var isGood = good.indexOf(state.opts[k]) > -1;
      var isPicked = picked.indexOf(k) > -1;
      b.classList.remove('picked');
      if (isGood) {
        b.classList.add('correct');
        mark.textContent = '✓';
        if (multi && !isPicked) { b.classList.add('half'); b.classList.remove('correct'); mark.textContent = '✓ (gemist)'; }
      } else if (isPicked) {
        b.classList.add('wrong');
        mark.textContent = '✗';
      } else {
        b.classList.add('dim');
      }
    });

    var fb = $('feedback');
    var title = $('fb-title');
    var info = $('fb-info');
    title.textContent = '';
    info.textContent = '';
    var spoken;
    var goodText = good.join(', ');

    if (ok) {
      var big = state.streak >= 3;
      var phrase = big && (state.streak === 3 || state.streak % 5 === 0)
        ? state.streak + ' goed op een rij! ' + MASCOT + ' gaat los!'
        : pick(RIGHT);
      setMascot(big ? 'feest' : 'blij', big ? 'party' : 'happy');
      $('bubble').textContent = phrase;
      confetti(big ? 60 : 24);
      sound(big ? 'streak' : 'right');

      title.textContent = phrase;
      var badge = document.createElement('span');
      badge.className = 'fb-pts';
      badge.textContent = '+' + pts + ' punten';
      title.appendChild(badge);
      fb.className = 'feedback ok';
      spoken = 'Goed! ' + phrase + ' Plus ' + pts + ' punten.';

      var p = $('pts');
      p.textContent = '+' + pts;
      restart(p, 'show');
      restart($('scorebox'), 'pop');
    } else if (half) {
      var partial = 'Bijna! Een deel is goed, dat is een halve score.';
      setMascot('blij', 'happy');
      $('bubble').textContent = partial;
      sound('right');

      title.textContent = partial;
      var hb = document.createElement('span');
      hb.className = 'fb-pts half';
      hb.textContent = '+' + pts + ' punten (half)';
      title.appendChild(hb);
      fb.className = 'feedback ok';
      spoken = partial + ' Plus ' + pts + ' punten. De goede antwoorden zijn: ' + goodText + '.';
      info.appendChild(document.createTextNode('De goede antwoorden zijn: '));
      var gs = document.createElement('strong');
      gs.textContent = goodText;
      info.appendChild(gs);
      info.appendChild(document.createTextNode('. '));

      var hp = $('pts');
      hp.textContent = '+' + pts;
      restart(hp, 'show');
      restart($('scorebox'), 'pop');
    } else {
      var oops = pick(WRONG);
      var wrap = setMascot('oeps', 'oops');
      banana(wrap);
      $('bubble').textContent = oops;
      sound('wrong');

      title.textContent = oops;
      fb.className = 'feedback no';
      var lead = good.length > 1 ? 'De goede antwoorden zijn: ' : 'Het goede antwoord is: ';
      spoken = 'Helaas, dat is niet goed. ' + oops + ' ' + lead + goodText + '.';
      info.appendChild(document.createTextNode(lead));
      var strong = document.createElement('strong');
      strong.textContent = goodText;
      info.appendChild(strong);
      info.appendChild(document.createTextNode('. '));
    }

    if (q.e) {
      info.appendChild(document.createTextNode('Weetje: ' + q.e));
      spoken += ' Weetje: ' + q.e;
    }

    updateHud();
    var last = state.i + 1 >= state.total;
    $('btn-next').textContent = last ? 'Bekijk je score 🏆' : 'Volgende vraag →';
    fb.hidden = false;
    say(spoken);
    $('btn-next').focus({ preventScroll: true });
    $('btn-next').scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function next() {
    if (!state.answered) { return; }
    state.i++;
    if (state.i >= state.total) { endGame(); } else { showQuestion(); }
  }

  function endGame() {
    var pct = Math.round(state.correct / state.total * 100);
    var title, stars, pose, cls;
    if (pct >= 90) { title = QUIZ.endTitles[0]; }
    else if (pct >= 75) { title = QUIZ.endTitles[1]; }
    else if (pct >= 50) { title = QUIZ.endTitles[2]; }
    else { title = QUIZ.endTitles[3]; }
    stars = pct >= 90 ? 3 : pct >= 70 ? 2 : pct >= 40 ? 1 : 0;
    pose = pct >= 50 ? 'feest' : 'blij';
    cls = pct >= 50 ? 'party' : 'happy';

    show('end');
    var wrap = $('end-wrap');
    $('end-mascot').src = POSE[pose].src;
    $('end-mascot').alt = POSE[pose].alt;
    wrap.className = 'mascot-wrap';
    void wrap.offsetWidth;
    wrap.className = 'mascot-wrap ' + cls;

    $('end-title').textContent = title;
    var s = $('end-stars');
    s.textContent = new Array(stars + 1).join('⭐') + new Array(4 - stars).join('☆');
    s.setAttribute('aria-label', stars + ' van 3 sterren');
    countUp($('end-score'), state.score);
    $('end-correct').textContent = QuizScoring.formatCorrect(state.correct) + ' van ' + state.total;
    $('end-streak').textContent = state.best;

    if (pct >= 50) { confetti(120); }
    sound('end');
    say('Klaar! ' + title + ' Je score is ' + state.score + ' punten. ' +
        QuizScoring.formatCorrect(state.correct) + ' van ' + state.total + ' goed.');
    $('end-title').focus({ preventScroll: true });
  }

  function goStart() {
    show('start');
  }

  // ---------------------------------------------------------------
  // Opstarten
  // ---------------------------------------------------------------
  Object.keys(POSE).forEach(function (k) { var im = new Image(); im.src = POSE[k].src; });

  $('total-questions').textContent = QUESTIONS.length;
  var modesBox = $('modes');
  function renderModes() {
    modesBox.textContent = '';
    modesFor(poolFor(state.level).length).forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mode';
      var e = document.createElement('span');
      e.className = 'emoji';
      e.setAttribute('aria-hidden', 'true');
      e.textContent = m.emoji;
      var nm = document.createElement('span');
      nm.className = 'name';
      nm.textContent = m.name;
      var c = document.createElement('span');
      c.className = 'count';
      c.textContent = m.n + ' vragen';
      b.appendChild(e); b.appendChild(nm); b.appendChild(c);
      b.addEventListener('click', function () { sound('click'); startGame(m.n); });
      modesBox.appendChild(b);
    });
  }

  // Niveaukeuze (alleen als de vragen niveaus hebben)
  function renderLevels() {
    var box = $('levels');
    box.textContent = '';
    var options = [{ level: 0, label: '🎲 Alle niveaus' }];
    LEVELS.forEach(function (name, k) { options.push({ level: k + 1, label: LEVEL_STARS[k] + ' ' + name }); });
    options.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'level';
      b.textContent = o.label;
      b.setAttribute('aria-pressed', String(state.level === o.level));
      b.addEventListener('click', function () {
        sound('click');
        state.level = o.level;
        renderLevels();
        renderModes();
      });
      box.appendChild(b);
    });
  }
  if (LEVELS) {
    $('levels-box').hidden = false;
    renderLevels();
  }
  renderModes();

  $('btn-next').addEventListener('click', next);
  $('btn-check').addEventListener('click', check);
  $('btn-again').addEventListener('click', function () { sound('click'); startGame(state.total); });
  $('btn-menu').addEventListener('click', function () { sound('click'); goStart(); });
  $('btn-stop').addEventListener('click', function () {
    if (window.confirm('Weet je zeker dat je wilt stoppen? Je score gaat dan verloren.')) { goStart(); }
  });
  $('btn-sound').addEventListener('click', function () {
    soundOn = !soundOn;
    this.setAttribute('aria-pressed', String(soundOn));
    this.textContent = soundOn ? '🔊 Geluid aan' : '🔇 Geluid uit';
    if (soundOn) { sound('click'); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || state.screen !== 'quiz') { return; }
    if (!state.answered && /^[1-9]$/.test(e.key)) {
      var k = Number(e.key) - 1;
      if (k < state.opts.length) {
        e.preventDefault();
        if (isMulti(state.current)) { toggle(k); } else { answer(k); }
      }
    } else if (!state.answered && e.key === 'Enter' && isMulti(state.current) &&
               (document.activeElement === document.body || document.activeElement === $('qtext'))) {
      e.preventDefault();
      check();
    } else if (state.answered && (e.key === 'Enter' || e.key === ' ') && document.activeElement === document.body) {
      e.preventDefault();
      next();
    }
  });
})();
