// Gebruik: node test.js <quizmap>  (bv. aardrijkskunde/aan-het-werk)
// Bouwt een testpagina met een script dat alle vragen doorspeelt in headless Chrome.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const dir = path.resolve(ROOT, process.argv[2]);
const inject = `
(function(){
  var out = {errors: [], n: 0, wrongClicks: 0, expected: 0, noimg: 0, unresolved: 0, tfCount: 0, multi: 0, half: 0, expectedCorrect: 0, levelOk: 0, levelBad: 0, levelChips: 0, modesLevel2: null, seen: {}};
  window.addEventListener('error', function(e){ out.errors.push(String(e.message)); });
  var byText = {}; window.QUIZ.questions.forEach(function(q){ byText[q.q] = q; });
  var hasLevels = !!window.QUIZ.levelNames;
  var streak = 0;
  function $(id){ return document.getElementById(id); }
  function step(){
    if (!$('screen-quiz').hidden) {
      var qt = $('qtext').textContent, q = byText[qt];
      if (!q) { out.errors.push('onbekende vraag: ' + qt); return finish(); }
      out.seen[qt] = (out.seen[qt]||0)+1; out.n++;
      var goods = [].concat(q.a), multi = Array.isArray(q.a);
      if (q.a === 'Waar' || q.a === 'Niet waar') out.tfCount++;
      if (multi) { out.multi++; if ($('btn-check').hidden || !$('btn-check').disabled || $('qmulti').hidden) out.errors.push('multi-UI klopt niet bij ' + qt); }
      else if (!$('btn-check').hidden || !$('qmulti').hidden) out.errors.push('multi-UI zichtbaar bij gewone vraag ' + qt);
      var img = $('qimg');
      if (q.i) { if (img.hidden) out.noimg++; } else if (!img.hidden) out.noimg++;
      if (hasLevels) { var lv = $('qlevel'); if (!lv.hidden && lv.textContent.indexOf(window.QUIZ.levelNames[q.l-1]) > -1) out.levelOk++; else out.levelBad++; }
      var btns = Array.prototype.slice.call($('answers').children);
      var wrong = (out.n % 10 === 0);
      var half = multi && !wrong && (out.n % 7 === 0);
      function txt(b){ return b.querySelector('.txt').textContent; }
      var targets;
      if (multi) {
        if (wrong) targets = btns.filter(function(b){ return goods.indexOf(txt(b)) < 0; }).slice(0, 1);
        else if (half) targets = btns.filter(function(b){ return goods.indexOf(txt(b)) > -1; }).slice(0, 1);
        else targets = btns.filter(function(b){ return goods.indexOf(txt(b)) > -1; });
      } else {
        targets = btns.filter(function(b){ var t = txt(b); return wrong ? t !== q.a : t === q.a; }).slice(0, 1);
      }
      if (!targets.length) { out.errors.push('geen knop voor ' + qt); return finish(); }
      if (wrong) { out.wrongClicks++; streak = 0; }
      else if (half) { out.half++; out.expected += (10 + Math.min(streak, 5) * 2) / 2; out.expectedCorrect += 0.5; }
      else { streak++; out.expected += 10 + Math.min(streak-1,5)*2; out.expectedCorrect += 1; }
      if (multi && !wrong && !half && out.multi % 2 === 0) {
        // toetsenbordpad: cijfertoetsen + Enter met focus op #qtext
        out.keyMulti = (out.keyMulti || 0) + 1;
        $('qtext').focus();
        targets.forEach(function(b){ document.dispatchEvent(new KeyboardEvent('keydown', {key: String(btns.indexOf(b) + 1), bubbles: true})); });
        document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        if ($('feedback').hidden) out.errors.push('Enter controleerde niet bij ' + qt);
      } else {
        targets.forEach(function(b){ b.click(); });
        if (multi) $('btn-check').click();
      }
      var fb = $('feedback').textContent + $('bubble').textContent;
      if (/\\{mascot\\}|undefined|NaN/.test(fb)) out.unresolved++;
      $('btn-next').click();
      setTimeout(step, 0);
    } else if (!$('screen-end').hidden) { setTimeout(finish, 2500); }
    else setTimeout(step, 10);
  }
  function finish(){
    out.uniq = Object.keys(out.seen).length; delete out.seen;
    out.score = $('end-score') ? $('end-score').textContent : null;
    out.correct = $('end-correct') ? $('end-correct').textContent : null;
    out.title = $('end-title') ? $('end-title').textContent : null;
    var pre = document.createElement('pre'); pre.id='result'; pre.textContent = 'RESULT=' + JSON.stringify(out); document.body.appendChild(pre);
  }
  setTimeout(function(){
    if (hasLevels) {
      var chips = document.querySelectorAll('#levels .level'); out.levelChips = chips.length;
      chips[2].click(); // niveau 2
      var m = document.querySelectorAll('#modes .mode'); out.modesLevel2 = m[m.length-1].querySelector('.count').textContent;
      chips[0].click(); // terug naar alle niveaus
    }
    var modes = document.querySelectorAll('#modes .mode'); modes[modes.length-1].click(); step();
  }, 200);
})();`;
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace('</body>', '<script>' + inject + '</script></body>');
const tmp = path.join(dir, '__t-test.html');
fs.writeFileSync(tmp, html);
let dom = '';
try {
  dom = execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--virtual-time-budget=150000', '--dump-dom', 'file://' + tmp
  ], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
} finally { fs.unlinkSync(tmp); }
const m = dom.match(/<pre id="result">RESULT=([\s\S]*?)<\/pre>/);
if (!m) { console.log('GEEN RESULTAAT'); process.exit(1); }
const o = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
const ok = o.errors.length === 0 && o.uniq === o.n && o.unresolved === 0 && o.noimg === 0 && String(o.score) === String(o.expected) && o.correct === String(o.expectedCorrect).replace('.', ',') + ' van ' + o.n && o.levelBad === 0;
console.log(JSON.stringify(o));
console.log(ok ? 'TEST OK' : 'TEST MISLUKT');
process.exit(ok ? 0 : 1);
