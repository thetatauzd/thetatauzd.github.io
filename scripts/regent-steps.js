#!/usr/bin/env node
/**
 * Prints the Regent board's names step table (portal/css/portal.css, "Step table" in the Regent board section).
 * Run it after changing the name budget (11.25em), the row height (1.67), the gaps, the cap (2.6 --u), the steps or
 * the aspect ranges (EDGES, which must match the @container nv queries under the table), and paste its lines over the
 * old ones.
 *
 * Model, in --u: a name of size f takes a row of LINE x f plus the row gap RG, and a column of K x f plus the column
 * gap CG. A box W x H (aspect A = W / H) with c columns and r rows fits names up to
 *   f(c, r) = min((H / r - RG) / LINE, ((W + CG) / c - CG) / K), capped at CAP.
 * A step covers Nlo..Nhi names (Nhi = the next threshold less one) and uses r = ceil(Nhi / c), so every count in the
 * step fits. For each step and each aspect range the chosen c is the one with the largest worst share, over the
 * range's aspects and the box heights HS, of the best size any c gives Nhi. Ties (the cap binds) go to the c whose
 * uncapped size is the larger share (the most room to spare), then to the better share over the whole step.
 * Usage: node scripts/regent-steps.js   (V=1 also prints each step's share)
 */
'use strict';
var K = 11.25, LINE = 1.67, RG = 0.35, CG = 0.7, CAP = 2.6;
var HS = [22, 30, 40, 55];
var TH = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 37, 41, 49, 57, 65, 73, 81, 91, 101, 113, 127, 145, 163, 181];
var EDGES = [0.95, 1.25, 1.5, 1.75, 2.5, 3.6, 5];   // the @container nv aspect-ratio ranges, tallest to widest

function raw(c, r, A, H) { var W = A * H; return Math.min((H / r - RG) / LINE, ((W + CG) / c - CG) / K); }
function capped(c, r, A, H) { return Math.min(CAP, raw(c, r, A, H)); }
function best(N, A, H, g) {
  var m = 0;
  for (var c = 1; c <= 40; c++) m = Math.max(m, g(c, Math.ceil(N / c), A, H));
  return m;
}

var ranges = [], lo = 0.6;
EDGES.concat([8]).forEach(function (hi) { ranges.push([lo, hi]); lo = hi; });
var table = [], shares = [];
for (var si = 0; si < TH.length - 1; si++) {
  var Nlo = TH[si], Nhi = TH[si + 1] - 1, row = [];
  ranges.forEach(function (rg) {
    var pick = null, pa = -1, pu = -1, ps = -1;
    for (var c = 1; c <= Math.min(40, Nhi); c++) {
      var r = Math.ceil(Nhi / c), sa = 1, su = 1, ss = 1;
      for (var a = rg[0]; a <= rg[1] + 1e-9; a += (rg[1] - rg[0]) / 16) {
        HS.forEach(function (H) {
          sa = Math.min(sa, capped(c, r, a, H) / best(Nhi, a, H, capped));
          su = Math.min(su, raw(c, r, a, H) / best(Nhi, a, H, raw));
          for (var N = Nlo; N <= Nhi; N++) ss = Math.min(ss, capped(c, r, a, H) / best(N, a, H, capped));
        });
      }
      var better = sa > pa + 1e-6 || (Math.abs(sa - pa) <= 1e-6 && (su > pu + 1e-6 || (Math.abs(su - pu) <= 1e-6 && ss > ps + 1e-6)));
      if (better) { pa = sa; pu = su; ps = ss; pick = [c, r]; }
    }
    row.push(pick);
    shares.push([Nhi, rg, pa, ps]);
  });
  table.push(row);
}

if (process.env.V) {
  shares.forEach(function (s) { console.log('to ' + s[0] + ', aspect ' + s[1].join('-') + ': share ' + s[2].toFixed(3) + ', over the step ' + s[3].toFixed(3)); });
}
var worst = ranges.map(function (rg, ri) {
  return Math.min.apply(null, shares.filter(function (s, i) { return i % ranges.length === ri; }).map(function (s) { return s[2]; })).toFixed(2);
});
console.log('  /* worst share of the best size per aspect range: ' + worst.join(' ') + ' */');
table.forEach(function (row, i) {
  var vals = row.map(function (x, ri) { return '--c' + (ri + 1) + ': ' + x[0] + '; --r' + (ri + 1) + ': ' + x[1] + ';'; }).join(' ');
  var sel = i === 0 ? ':where(body.page-regent) .not-voted-list' : ':where(body.page-regent) .not-voted-list:has(> li:nth-child(' + TH[i] + '))';
  console.log('  ' + sel + ' { ' + vals + ' }');
});
