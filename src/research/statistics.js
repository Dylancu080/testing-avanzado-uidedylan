'use strict';
/** Estadística en JS puro: media, varianza, ANOVA, t de Student, Pearson y valores p. */

const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;

/** Varianza muestral (n − 1). */
function variance(x) {
  const m = mean(x);
  return x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1);
}

/** ln Γ(z) por la aproximación de Lanczos. */
function lnGamma(z) {
  const c = [76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155,
    0.001208650973866179, -0.000005395239384953];
  let y = z;
  const t = z + 5.5 - (z + 0.5) * Math.log(z + 5.5);
  const series = c.reduce((s, v) => { y += 1; return s + v / y; }, 1.000000000190015);
  return -t + Math.log((2.5066282746310007 * series) / z);
}

/** Fracción continua de la beta incompleta (método de Lentz). */
function betaFraction(x, a, b) {
  const tiny = 1e-30;
  const safe = (v) => (Math.abs(v) < tiny ? tiny : v);
  let c = 1;
  let d = 1 / safe(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m <= 300; m += 1) {
    const terms = [
      (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)),
      (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1)),
    ];
    let delta = 1;
    for (const term of terms) {
      d = 1 / safe(1 + term * d);
      c = safe(1 + term / c);
      delta = d * c;
      h *= delta;
    }
    if (Math.abs(delta - 1) < 1e-12) break;
  }
  return h;
}

/** Beta incompleta regularizada I_x(a, b). */
function incompleteBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2)
    ? (front * betaFraction(x, a, b)) / a
    : 1 - (front * betaFraction(1 - x, b, a)) / b;
}

/** p bilateral de una t con `df` grados de libertad. */
const tPValue = (t, df) => incompleteBeta(df / (df + t * t), df / 2, 0.5);

/** p de cola derecha de una F(d1, d2). */
const fPValue = (f, d1, d2) => incompleteBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);

function anova(groups) {
  const all = groups.flat();
  const grand = mean(all);
  const ssBetween = groups.reduce((s, g) => s + g.length * (mean(g) - grand) ** 2, 0);
  const ssWithin = groups.reduce((s, g) => s + variance(g) * (g.length - 1), 0);
  const dfBetween = groups.length - 1;
  const dfWithin = all.length - groups.length;
  const F = (ssBetween / dfBetween) / (ssWithin / dfWithin);
  return {
    F, dfBetween, dfWithin, p: fPValue(F, dfBetween, dfWithin), etaSquared: ssBetween / (ssBetween + ssWithin),
  };
}

/** t de Student para dos muestras independientes con varianza combinada. */
function studentT(x, y) {
  const df = x.length + y.length - 2;
  const pooled = ((x.length - 1) * variance(x) + (y.length - 1) * variance(y)) / df;
  const t = (mean(x) - mean(y)) / Math.sqrt(pooled * (1 / x.length + 1 / y.length));
  return { t, df, p: tPValue(t, df) };
}

function pearson(x, y) {
  const mx = mean(x);
  const my = mean(y);
  const covariance = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0);
  const r = covariance / Math.sqrt(
    x.reduce((s, v) => s + (v - mx) ** 2, 0) * y.reduce((s, v) => s + (v - my) ** 2, 0),
  );
  const df = x.length - 2;
  const t = r * Math.sqrt(df / Math.max(1 - r * r, 1e-15));
  return { r, rSquared: r * r, n: x.length, p: tPValue(t, df) };
}

module.exports = { mean, variance, incompleteBeta, tPValue, fPValue, anova, studentT, pearson };
