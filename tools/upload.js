// Gebruik: node upload.js <quizmap>   (uploadt naar /nuts/<mapnaam>/ en controleert het resultaat live)
// Uploadt alleen index.html en de plaatjes die de quiz echt gebruikt. Verwijdert niets op de server.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const dir = path.resolve(ROOT, process.argv[2]);
const slug = path.basename(dir);
const BASE = 'sftp://s05.servitnow.nl/home/eelkonio/public_html/nuts/';
const LIVE = 'https://www.vosoft.nl/nuts/' + slug + '/';

const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const names = new Set();
for (const m of html.matchAll(/"i":"([^"]+)"/g)) names.add(m[1] + '.png');
const q = JSON.parse(fs.readFileSync(path.join(dir, 'quiz.json'), 'utf8'));
Object.values(q.mascot.poses).forEach(f => names.add(f));
const files = Array.from(names).sort();
for (const f of files) if (!fs.existsSync(path.join(dir, 'image', f))) { console.error('ONTBREEKT lokaal: image/' + f); process.exit(1); }

function duck(args, timeout) {
  try {
    return execFileSync('duck', ['--username', 'eelkonio'].concat(args), { encoding: 'utf8', timeout: timeout || 180000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { return (e.stdout || '') + (e.stderr || '') + ' [FOUT: ' + e.message.split('\n')[0] + ']'; }
}
const last = s => s.replace(/\r/g, '\n').trim().split('\n').pop();

// De hoofdmap moet de verwachte inhoud hebben (index.html en/of mappen), anders stoppen.
const listing = duck(['--list', BASE]);
if (/FOUT/.test(listing)) { console.error('Kan /nuts/ niet lezen: ' + last(listing)); process.exit(1); }

console.log('mkdir', slug, last(duck(['--mkdir', BASE + slug + '/'])));
console.log('mkdir', slug + '/image', last(duck(['--mkdir', BASE + slug + '/image/'])));
let failed = 0;
const r = duck(['--existing', 'overwrite', '--upload', BASE + slug + '/', path.join(dir, 'index.html')]);
console.log('index.html:', last(r)); if (!/complete/i.test(r)) failed++;
for (const f of files) {
  const out = duck(['--existing', 'overwrite', '--upload', BASE + slug + '/image/', path.join(dir, 'image', f)]);
  if (!/complete/i.test(out)) { failed++; console.log('FOUT upload', f, last(out)); }
}
console.log('geupload:', files.length + 1 - failed, 'van', files.length + 1);

// Live controleren: status en grootte per bestand
function curl(url) {
  try { return execFileSync('curl', ['-4', '-s', '-m', '20', '-o', '/dev/null', '-w', '%{http_code} %{size_download}', url], { encoding: 'utf8', timeout: 40000 }); }
  catch (e) { return 'FOUT'; }
}
let bad = 0;
const check = (url, file) => {
  const want = '200 ' + fs.statSync(file).size;
  let got = curl(url);
  if (got !== want) got = curl(url); // eenmalig opnieuw proberen
  if (got !== want) { bad++; console.log('AFWIJKING', url, 'live=' + got, 'lokaal=' + want); }
};
check(LIVE, path.join(dir, 'index.html'));
for (const f of files) check(LIVE + 'image/' + f, path.join(dir, 'image', f));
console.log(bad === 0 && failed === 0 ? 'LIVE OK ' + LIVE + ' (' + (files.length + 1) + ' bestanden gecontroleerd)' : 'PROBLEMEN: upload-fouten=' + failed + ' afwijkingen=' + bad);
process.exit(bad === 0 && failed === 0 ? 0 : 1);
