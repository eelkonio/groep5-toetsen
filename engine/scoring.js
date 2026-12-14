// Puntentelling en vraagvorm, los van de pagina zodat tools/test-scoring.js het kan testen.
// build.js plakt dit bestand vóór quiz.js in elke quiz; in Node is het een gewone module.
var QuizScoring = (function () {
  'use strict';

  // Goede antwoorden van een vraag als lijst. Bij een gewone vraag is q.a een tekst,
  // bij een meerdere-antwoorden-vraag (kolom Goed met ' ; ') is q.a een lijst.
  function answersOf(q) { return Array.isArray(q.a) ? q.a : [q.a]; }
  function isMulti(q) { return Array.isArray(q.a) && q.a.length > 1; }
  function isTF(q) { return q.a === 'Waar' || q.a === 'Niet waar'; }

  // Punten voor een volledig goed antwoord, als de reeks daarna `streak` lang is.
  function fullPoints(streak) { return 10 + Math.min(streak - 1, 5) * 2; }

  // Beoordeelt gekozen antwoorden (lijst met teksten).
  //   'full' : alle goede en geen foute gekozen
  //   'half' : minstens 1 goede gekozen, maar niet alles goed (te veel, te weinig of ook fout)
  //   'none' : niets goeds gekozen
  function grade(q, chosen) {
    var good = answersOf(q);
    var hits = chosen.filter(function (c) { return good.indexOf(c) > -1; }).length;
    var misses = chosen.length - hits;
    if (hits === good.length && misses === 0) { return 'full'; }
    if (hits > 0 && isMulti(q)) { return 'half'; }
    return 'none';
  }

  // Past score, streak en teller toe. Geeft de nieuwe staat terug (state wordt niet aangepast).
  //   full : streak +1, punten 10 + bonus (max +10), telt als 1 goed
  //   half : de helft van de punten van een volledig goed antwoord op streak+1,
  //          de streak blijft staan (niet +1, niet gebroken), telt als 0,5 goed
  //   none : 0 punten, streak naar 0
  function apply(state, q, chosen) {
    var result = grade(q, chosen);
    var s = { score: state.score, correct: state.correct, streak: state.streak, best: state.best };
    var pts = 0;
    if (result === 'full') {
      s.streak++;
      if (s.streak > s.best) { s.best = s.streak; }
      pts = fullPoints(s.streak);
      s.correct += 1;
    } else if (result === 'half') {
      pts = fullPoints(s.streak + 1) / 2;
      s.correct += 0.5;
    } else {
      s.streak = 0;
    }
    s.score += pts;
    return { result: result, pts: pts, state: s };
  }

  // 'X van Y goed' met komma voor halve punten (4,5).
  function formatCorrect(n) { return String(n).replace('.', ','); }

  return {
    answersOf: answersOf, isMulti: isMulti, isTF: isTF, fullPoints: fullPoints,
    grade: grade, apply: apply, formatCorrect: formatCorrect
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = QuizScoring; }
