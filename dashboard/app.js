/* Dashboard: usa los datos incrustados en dashboard.html o, si se sirve con Express, lee data/*.json. */
'use strict';

const FILES = ['pipeline', 'lint', 'tests', 'mutation', 'metrics', 'codeless', 'orchestrator', 'statistics', 'reliability'];
const data = {};
let charts = [];

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const STATUS = {
  PASS: '--good', VERDE: '--good', killed: '--good', passed: '--good',
  WARN: '--warn', AMARILLO: '--warn', survived: '--warn',
  FAIL: '--crit', ROJO: '--crit', failed: '--crit',
};
/** Estado con color + texto (nunca solo color). Devuelve HTML ya seguro. */
const badge = (status, label = status) => ({
  html: `<span class="badge"><i style="--c: var(${STATUS[status] || '--axis'})"></i>${escapeHtml(label)}</span>`,
});

const cell = (v) => (v && v.html !== undefined ? v.html : escapeHtml(v ?? '—'));
const table = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
  </tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${cell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const card = (title, body, sub = '') => `<div class="card"><h2>${escapeHtml(title)}</h2><p class="sub">${escapeHtml(sub)}</p>${body}</div>`;
const tile = (label, value) => `<div class="card tile"><span>${escapeHtml(label)}</span><b>${cell(value)}</b></div>`;
const tiles = (list) => `<div class="tiles">${list.map(([l, v]) => tile(l, v)).join('')}</div>`;
const canvas = (id, label) => `<div class="chart"><canvas id="${id}" role="img" aria-label="${escapeHtml(label)}"></canvas></div>`;
const short = (text, max = 48) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const yesNo = (ok) => badge(ok ? 'PASS' : 'FAIL', ok ? 'cumple' : 'falla');

/** Crea un gráfico con la tinta del tema activo. */
function chart(id, type, { labels, datasets }, { horizontal = false, x = '', y = '' } = {}) {
  const axis = (title, grid) => ({
    title: { display: Boolean(title), text: title, color: css('--ink-2') },
    ticks: { color: css('--ink-2') },
    grid: { color: css('--grid'), display: grid },
    border: { color: css('--axis') },
    beginAtZero: true,
  });
  charts.push(new Chart(document.getElementById(id), {
    type,
    data: { labels, datasets },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false, axis: horizontal ? 'y' : 'x' },
      plugins: { legend: { display: datasets.length > 1, labels: { color: css('--ink-2'), usePointStyle: true } } },
      // En barras horizontales se muestran todas las categorías.
      scales: { x: axis(x, horizontal), y: horizontal ? { ...axis(y, false), ticks: { color: css('--ink-2'), autoSkip: false } } : axis(y, true) },
    },
  }));
}

const bars = (label, values, color) => ({ label, data: values, backgroundColor: css(color), borderRadius: 4, maxBarThickness: 28 });
const line = (label, values, color, extra = {}) => ({
  label, data: values, borderColor: css(color), backgroundColor: css(color), borderWidth: 2, pointRadius: 0, ...extra,
});

// Cada vista devuelve su HTML y, opcionalmente, una función que dibuja los gráficos.
const VIEWS = {
  resumen() {
    const { pipeline: p, lint, codeless } = data;
    const html = tiles([
      ['Resultado global', badge(p.overall)],
      ['Duración total', `${(p.durationMs / 1000).toFixed(1)} s`],
      ['Errores / avisos ESLint', `${lint.errors} / ${lint.warnings}`],
      ['Flujos codeless', `${codeless.passed}/${codeless.totalFlows}`],
    ])
      + card('Etapas del pipeline CI/CD', table(['Etapa', 'Estado', 'Duración (ms)', 'Métricas', 'Observaciones'], p.stages.map((s) => [
        s.name, badge(s.status), s.durationMs,
        Object.entries(s.metrics).map(([k, v]) => `${k}: ${v}`).join(' · '), s.notes.join(' · '),
      ])))
      + `<div class="grid">${card('Duración por etapa', canvas('c-stages', 'Duración por etapa en milisegundos'))}
        ${card('Flujos codeless', table(['Flujo', 'Estado', 'Pasos', 'ms'], codeless.flows.map((f) => [f.name, badge(f.status), f.steps.length, f.durationMs])), 'casos_sin_codigo.csv y steps.json')}</div>`
      + (lint.issues.length ? card('Hallazgos de análisis estático', table(['Archivo', 'Línea', 'Regla', 'Mensaje'], lint.issues.map((i) => [i.file, i.line, i.rule, i.message]))) : '');
    return [html, () => chart('c-stages', 'bar', { labels: p.stages.map((s) => s.name.split(' · ').pop()), datasets: [bars('ms', p.stages.map((s) => s.durationMs), '--s1')] }, { horizontal: true, x: 'ms' })];
  },

  framework() {
    const { tests: t, mutation: m } = data;
    const of = (category) => t.evidence.filter((e) => e.category === category);
    const operators = [...new Set(m.mutants.map((x) => x.operator))];
    const count = (op, status) => m.mutants.filter((x) => x.operator === op && x.status === status).length;
    const html = tiles([
      ['Pruebas superadas', `${t.totals.passed}/${t.totals.total}`],
      ['Mutation Score', `${m.mutationScore}%`],
      ['Stryker', `${data.metrics.coverageVsDefects.target.defectDetection}%`],
      ['Casos auto-generados', t.cases.filter((c) => c.name.startsWith('[auto-tipos]')).length],
    ])
      + `<div class="grid">${card('Property-Based Testing', table(['Invariante', 'Ejecuciones', 'Resultado'], of('property').map((e) => [e.name, e.runs, yesNo(e.passed)])))}
        ${card('Contract Testing', table(['Cláusula', 'Tipo', 'Esperado', 'Resultado'], of('contract').map((e) => [e.clause, e.kind, e.expected, yesNo(e.passed)])))}</div>
        <div class="grid">${card('Mutantes por operador', canvas('c-mutants', 'Mutantes muertos y sobrevivientes por operador'))}
        ${card('Detalle de mutantes', table(['#', 'Línea', 'Mutación', 'Estado'], m.mutants.map((x) => [
          x.id, x.line, { html: `<code>${escapeHtml(x.mutated)}</code>` },
          badge(x.status, x.status === 'killed' ? `muerto (${x.reason})` : `sobrevive${x.equivalent ? ' (equivalente)' : ''}`),
        ])))}</div>`
      + card('Framework híbrido: integración y espías', table(['Caso', 'Estado', 'ms'], t.cases.filter((c) => /integra|espía/i.test(c.name)).map((c) => [c.name, badge(c.status), c.durationMs])));
    return [html, () => chart('c-mutants', 'bar', { labels: operators, datasets: [
      { ...bars('Muertos', operators.map((o) => count(o, 'killed')), '--s1'), stack: 'a' },
      { ...bars('Sobreviven', operators.map((o) => count(o, 'survived')), '--s2'), stack: 'a' },
    ] }, { horizontal: true, x: 'mutantes' })];
  },

  metricas() {
    const { complexity, flaky, timing, coverageVsDefects: cvd } = data.metrics;
    const modules = complexity.modules.slice(0, 12);
    const slowest = timing.cases.slice(0, 10);
    const coverage = [...cvd.modules].sort((a, b) => b.branches - a.branches);
    const html = tiles([
      ['Flakiness', `${flaky.flakinessRate}%`],
      ['Pruebas inestables', `${flaky.flakyCount}/${flaky.totalTests}`],
      ['Cobertura de ramas', `${cvd.total.branches}%`],
      ['Eficiencia de detección', cvd.target.detectionEfficiency],
    ])
      + `<div class="grid">${card('Complejidad ciclomática por módulo', canvas('c-cc', 'Complejidad ciclomática por módulo'), '12 módulos más complejos')}
        ${card('Casos más lentos', canvas('c-time', 'Tiempo promedio de los casos más lentos'), `Promedio de ${flaky.runs} ejecuciones`)}
        ${card('Cobertura de ramas por módulo', canvas('c-cov', 'Cobertura de ramas por módulo'))}
        ${card('Cobertura vs. defectos detectados', canvas('c-cvd', 'Cobertura de ramas frente a mutantes detectados'), cvd.target.file)}</div>`
      + card('Flaky tests', table(['Prueba', 'Fallos', 'Tasa de fallo'], flaky.tests.map((x) => [x.name, `${x.failures}/${flaky.runs}`, `${x.failureRate}%`])), flaky.note)
      + `<div class="grid">${card('Complejidad por prueba', table(['Prueba', 'CC'], complexity.tests.slice(0, 20).map((x) => [x.name, x.complexity])))}
        ${card('Tiempo por suite', table(['Suite', 'Promedio ms', 'Máximo ms'], timing.suites.map((x) => [x.name, x.avgMs, x.maxMs])))}</div>`;
    return [html, () => {
      chart('c-cc', 'bar', { labels: modules.map((m) => m.file.split('/').pop()), datasets: [bars('CC', modules.map((m) => m.complexity), '--s1')] }, { horizontal: true });
      chart('c-time', 'bar', { labels: slowest.map((c) => short(c.name.replace(/^\[[^\]]*\]\s*/, ''), 30)), datasets: [bars('ms', slowest.map((c) => c.avgMs), '--s1')] }, { horizontal: true, x: 'ms' });
      chart('c-cov', 'bar', { labels: coverage.map((m) => m.file.split('/').pop()), datasets: [bars('% ramas', coverage.map((m) => m.branches), '--s1')] }, { horizontal: true, x: '%' });
      chart('c-cvd', 'bar', { labels: ['Cobertura de ramas', 'Mutantes detectados'], datasets: [bars('%', [cvd.target.branchCoverage, cvd.target.defectDetection], '--s1')] }, { y: '%' });
    }];
  },

  combinatorio() {
    const o = data.orchestrator;
    const e = o.model.evaluation;
    const names = Object.keys(o.factors);
    const html = tiles([
      ['Combinaciones totales', o.exhaustiveCombinations],
      ['Casos pairwise', `${o.pairwiseCases} (−${o.reductionPct}%)`],
      ['Cobertura de pares', `${o.pairCoveragePct}%`],
      ['AUC del modelo', e.auc],
      ['Exactitud (base mayoritaria)', `${e.accuracy} (${e.majorityBaselineAccuracy})`],
    ])
      + card('Cola de ejecución priorizada', table(['Prioridad', 'Caso', ...names, 'P. previa', 'P. ML', 'Impacto', 'Riesgo ML', 'Puesto sin ML'], o.queue.map((c) => [
        c.priority, c.id, ...names.map((n) => c.factors[n]), c.probability, c.predictedFailure, c.impact, c.mlRiskScore, c.staticRank,
      ])), `Ordenada por P(fallo) predicha × impacto · ${o.dataSource}`)
      + `<div class="grid">${card('Curva de aprendizaje', canvas('c-loss', 'Pérdida durante el entrenamiento'), 'Log-loss de entrenamiento por época')}
        ${card('Factores que más elevan el fallo', canvas('c-weights', 'Pesos del modelo'), 'Pesos de la regresión logística')}</div>`;
    return [html, () => {
      chart('c-loss', 'line', { labels: o.model.lossCurve.map((p) => p.epoch), datasets: [line('log-loss', o.model.lossCurve.map((p) => p.loss), '--s1')] }, { x: 'época' });
      chart('c-weights', 'bar', { labels: o.model.topWeights.map((w) => w.feature), datasets: [bars('peso', o.model.topWeights.map((w) => w.weight), '--s1')] }, { horizontal: true });
    }];
  },

  estadistica() {
    const { statistics: s, reliability: r } = data;
    const tools = Object.keys(s.descriptive);
    const colors = ['--s1', '--s2', '--s3'];
    const metrics = Object.entries(s.metrics);
    const html = `<div class="card notice">${escapeHtml(s.disclaimer)} El historial de fallos de confiabilidad es sintético.</div>`
      + `<div class="grid">${metrics.map(([key, label]) => card(label, canvas(`c-${key}`, `${label} por herramienta`), 'Media de 24 sprints')).join('')}</div>`
      + card('Media y varianza (σ²)', table(['Métrica', ...tools.flatMap((t) => [`${t}: media`, `${t}: σ²`])], metrics.map(([key, label]) => [
        label, ...tools.flatMap((t) => [s.descriptive[t][key].mean, s.descriptive[t][key].variance]),
      ])))
      + `<div class="grid">${card('ANOVA de un factor', table(['Métrica', 'F', 'p', 'η²', 'H0'], s.hypothesis.map((h) => [
        h.label, h.anova.F, h.anova.pText, h.anova.etaSquared, h.anova.rejectH0 ? 'se rechaza' : 'no se rechaza',
      ])))}
        ${card('t de Student por pares', table(['Métrica', 'Par', 't', 'p', 'Significativa*'], s.hypothesis.flatMap((h) => h.tTests.map((t) => [
          h.label, t.pair, t.t, t.pText, t.significant ? 'sí' : 'no',
        ]))), '*con corrección de Bonferroni')}</div>`
      + card('Pearson: horas de mantenimiento ↔ ROI', table(['Grupo', 'r', 'r²', 'n', 'p'], [['Todas', s.correlation.pooled], ...Object.entries(s.correlation.byTool)].map(([g, c]) => [g, c.r, c.rSquared, c.n, c.pText])), 'El ROI se calcula a partir del mantenimiento: la relación es en parte estructural')
      + card('Confiabilidad por módulo', table(['Módulo', 'CC', 'Uso', 'Fallos obs.', 'Residuales (NHPP)', 'Esperados 100 h', 'MTBF (h)', 'R(24h)', 'Liberación'], r.modules.map((m) => [
        m.module, m.cyclomaticComplexity, m.usageWeight, m.observedFailures, m.hybrid.residualFailuresNhpp,
        m.hybrid.expectedFailuresNext100h, m.hybrid.mtbfHours, m.hybrid.reliability24h, badge(m.hybrid.release),
      ])), Object.entries(r.thresholds).map(([k, v]) => `${k}: ${v}`).join(' · '))
      + `<div class="grid">${r.modules.map((m, i) => card(`${m.module}: fallos acumulados`, canvas(`c-rel${i}`, `Curvas de confiabilidad de ${m.module}`), `RMSE log ${m.logarithmic.rmse} · NHPP ${m.nhpp.rmse}`)).join('')}</div>`;
    return [html, () => {
      metrics.forEach(([key]) => chart(`c-${key}`, 'bar', { labels: tools, datasets: [bars('media', tools.map((t) => s.descriptive[t][key].mean), '--s1')] }));
      r.modules.forEach((m, i) => chart(`c-rel${i}`, 'line', { labels: m.curve.map((p) => p.t), datasets: [
        line('Observado', m.curve.map((p) => p.observed), colors[0], { pointRadius: 4, showLine: false }),
        line('Logarítmico', m.curve.map((p) => p.logarithmic), colors[1]),
        line('NHPP', m.curve.map((p) => p.nhpp), colors[2], { borderDash: [6, 4] }),
      ] }, { x: 'horas de prueba', y: 'fallos' }));
    }];
  },
};

function show(tab) {
  const name = VIEWS[tab] ? tab : 'resumen';
  charts.forEach((c) => c.destroy());
  charts = [];
  document.querySelectorAll('main section').forEach((s) => { s.hidden = s.id !== `view-${name}`; });
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  const section = document.getElementById(`view-${name}`);
  try {
    const [html, draw] = VIEWS[name]();
    section.innerHTML = html;
    if (window.Chart) draw();
    else section.insertAdjacentHTML('afterbegin', '<div class="card notice">Chart.js no cargó (se necesita internet): solo se muestran las tablas.</div>');
  } catch (error) {
    section.innerHTML = `<div class="card notice">No se pudo mostrar esta pestaña. Ejecute <code>npm run pipeline</code> y recargue. (${escapeHtml(error.message)})</div>`;
  }
}

const current = () => window.location.hash.slice(1);

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('theme', theme);
}

async function load() {
  setTheme(new URLSearchParams(window.location.search).get('theme') || localStorage.getItem('theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  Object.assign(data, window.DASHBOARD_DATA || {});
  if (!window.DASHBOARD_DATA) await Promise.all(FILES.map(async (name) => {
    const response = await fetch(`data/${name}.json`, { cache: 'no-store' });
    if (response.ok) data[name] = await response.json();
  }));
  document.getElementById('generated').textContent = data.pipeline
    ? `Última ejecución: ${new Date(data.pipeline.generatedAt).toLocaleString('es')}`
    : 'Sin datos: ejecute npm run pipeline';
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { window.location.hash = b.dataset.tab; }));
  window.addEventListener('hashchange', () => show(current()));
  document.getElementById('theme').addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    show(current());
  });
  show(current());
}

load();
