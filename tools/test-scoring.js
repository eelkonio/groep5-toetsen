// Gebruik: node tools/test-scoring.js
// Test de puntentelling (engine/scoring.js) en de parser/validatie van build.js, zonder browser.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const S = require('../engine/scoring.js');

const single = { q: 'Vraag?', a: 'Goed', w: ['Fout1', 'Fout2'] };
const tf = { q: 'Waar of niet waar: iets', a: 'Waar', w: ['Niet waar'] };
const multi = { q: 'Kies', a: ['G1', 'G2'], w: ['F1', 'F2'] };
const multi3 = { q: 'Kies', a: ['G1', 'G2', 'G3'], w: ['F1', 'F2'] };
const start = () => ({ score: 0, correct: 0, streak: 0, best: 0 });

// Gewone vragen: ongewijzigd (10 punten + 2 per reeks, max +10; fout breekt de reeks).
let st = start();
for (let i = 1; i <= 8; i++) {
  const r = S.apply(st, single, ['Goed']);
  assert.strictEqual(r.result, 'full');
  assert.strictEqual(r.pts, [10, 12, 14, 16, 18, 20, 20, 20][i - 1]);
  st = r.state;
}
assert.deepStrictEqual(st, { score: 130, correct: 8, streak: 8, best: 8 });
let r = S.apply(st, single, ['Fout1']);
assert.strictEqual(r.result, 'none');
assert.deepStrictEqual(r.state, { score: 130, correct: 8, streak: 0, best: 8 });
assert.strictEqual(S.apply(start(), tf, ['Waar']).result, 'full');
assert.strictEqual(S.apply(start(), tf, ['Niet waar']).result, 'none');
assert.strictEqual(S.apply(start(), tf, ['Niet waar']).pts, 0);
assert.strictEqual(S.isMulti(single), false);
assert.strictEqual(S.isMulti(tf), false);
assert.strictEqual(S.isMulti(multi), true);

// Meerdere goede antwoorden.
r = S.apply(start(), multi, ['G2', 'G1']);               // alles goed, volgorde maakt niet uit
assert.strictEqual(r.result, 'full');
assert.deepStrictEqual(r.state, { score: 10, correct: 1, streak: 1, best: 1 });
for (const chosen of [['G1'], ['G1', 'F1'], ['G1', 'G2', 'F1'], ['G2', 'F1', 'F2']]) {
  r = S.apply({ score: 20, correct: 2, streak: 2, best: 2 }, multi, chosen);   // deels = half
  assert.strictEqual(r.result, 'half', chosen.join());
  assert.strictEqual(r.pts, 7);                           // helft van 14 (volle score op streak 3)
  assert.deepStrictEqual(r.state, { score: 27, correct: 2.5, streak: 2, best: 2 }); // streak blijft
}
assert.strictEqual(S.apply(start(), multi, ['G1']).pts, 5); // helft van 10
for (const chosen of [['F1'], ['F1', 'F2'], []]) {
  r = S.apply({ score: 20, correct: 2, streak: 2, best: 2 }, multi, chosen);
  assert.strictEqual(r.result, 'none');
  assert.strictEqual(r.pts, 0);
  assert.deepStrictEqual(r.state, { score: 20, correct: 2, streak: 0, best: 2 });
}
assert.strictEqual(S.grade(multi3, ['G1', 'G2']), 'half');
assert.strictEqual(S.grade(multi3, ['G1', 'G2', 'G3']), 'full');
assert.strictEqual(S.grade(multi3, ['G1', 'G2', 'G3', 'F1']), 'half');

// Weergave van halve punten
assert.strictEqual(S.formatCorrect(4.5), '4,5');
assert.strictEqual(S.formatCorrect(4), '4');

// build.js: parsen en valideren van meerdere goede antwoorden (met een tijdelijke quiz).
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(root, '__t-scoring-'));
try {
  const src = path.join(root, 'natuur-en-techniek', 'in-weer-en-wind');
  const q = JSON.parse(fs.readFileSync(path.join(src, 'quiz.json'), 'utf8'));
  q.expectedCount = undefined;
  q.homeHref = '';
  fs.writeFileSync(path.join(tmp, 'quiz.json'), JSON.stringify(q));
  fs.cpSync(path.join(src, 'image'), path.join(tmp, 'image'), { recursive: true });
  const head = '| Nr | Vraag | Goed | Fout | Plaatje | Uitleg |\n|---|---|---|---|---|---|\n';
  const run = rows => {
    fs.writeFileSync(path.join(tmp, 'vragen.md'), head + rows.join('\n') + '\n');
    try { execFileSync('node', [path.join(root, 'build.js'), '--check', path.relative(root, tmp)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return ''; }
    catch (e) { return String(e.stderr); }
  };
  const ok = '| 1 | Vraag een | A ; B | C ; D | - | Uitleg |';
  assert.strictEqual(run([ok]), '');
  assert.match(run(['| 1 | Vraag een | A ; B | C | - | Uitleg |']), /foute antwoorden/);
  assert.match(run(['| 1 | Vraag een | A ; B | C ; a | - | Uitleg |']), /dubbele antwoorden/);
  assert.match(run(['| 1 | Vraag een | A ; B | A ; D | - | Uitleg |']), /dubbele antwoorden|overlappen/);
  assert.match(run(['| 1 | Vraag een | A ; A | C ; D | - | Uitleg |']), /dubbele antwoorden/);
  assert.match(run(['| 1 | Waar of niet waar: x | Waar ; B | C ; D | - | Uitleg |']), /Waar/);
  assert.strictEqual(run(['| 1 | Vraag een | A | C ; D | - | Uitleg |']), ''); // gewone vraag blijft werken
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('TEST SCORING OK');
