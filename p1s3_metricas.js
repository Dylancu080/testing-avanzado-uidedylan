// Parte 1 · Sección 3: métricas avanzadas de calidad de las pruebas.
// Complejidad ciclomática por prueba, pruebas inestables (flaky), tiempo de ejecución y relación cobertura/defectos.
// Ejecutar: node p1s3_metricas.js   (antes: npm run cobertura y npm run mutacion)
const fs = require('fs'); // leer y escribir archivos
const path = require('path'); // construir rutas en Windows y Linux
const { analyzeTests, analyzeFile, analyzeFunction, listJsFiles } = require('./src/metrics/complexity'); // McCabe sobre el AST
const { runNode } = require('./src/utils/runNode'); // ejecuta Jasmine en un proceso aparte
const { writeJson, round } = require('./src/utils/io'); // guardar resultados en data/

const ARCHIVOS = require('./jasmine.json').spec_files; // las mismas pruebas que ejecuta npm test
const FLAKY = 'src/metrics/networkLatency.flaky.js'; // prueba inestable simulada para validar el detector
const REPETICIONES = 10; // veces que se ejecuta la suite para detectar inestabilidad
const promedio = (valores) => valores.reduce((a, b) => a + b, 0) / valores.length; // media aritmética

// ---------------- 1. Complejidad ciclomática por prueba ----------------
function complejidadPorPrueba(archivo) {
  const codigo = fs.readFileSync(archivo, 'utf8'); // contenido del archivo de pruebas
  return analyzeTests(codigo).map((p) => ({ // un elemento por cada it(...)
    archivo: archivo.split(path.sep).join('/'), // ruta con barras normales
    prueba: p.name, // título del caso
    ciclomatica: p.complexity, // V(G) = 1 + puntos de decisión
  }));
}

function archivosDePruebas() { // expande "src/**/*.spec.js" a archivos concretos
  const propios = ARCHIVOS.filter((a) => !a.includes('*')); // los de la raíz
  const internos = listJsFiles('src').filter((a) => a.endsWith('.spec.js')); // los de src/
  return [...propios, ...internos]; // lista completa
}

function complejidadPorModulo() {
  const modulos = [...listJsFiles('src').filter((a) => !/\.(spec|flaky)\.js$/.test(a)), 'p1s3_metricas.js'] // código propio
    .map((a) => ({ file: a.split(path.sep).join('/'), ...analyzeFile(a) })); // V(G) de cada archivo
  const busqueda = analyzeFunction(fs.readFileSync('p1s2_busqueda_avanzada.spec.js', 'utf8'), 'busquedaBinaria'); // solo la función
  modulos.push({ file: 'p1s2_busqueda_avanzada.spec.js#busquedaBinaria', ...busqueda }); // la usa el modelo de confiabilidad
  return modulos.sort((a, b) => b.complexity - a.complexity); // los más complejos primero
}

// ---------------- 2 y 3. Inestabilidad y tiempo de ejecución ----------------
function ejecutarVarias() {
  const historial = {}; // nombre de la prueba → { estados: [], tiempos: [] }
  const suites = {}; // nombre de la suite → tiempos
  const corridas = []; // resumen de cada repetición
  for (let i = 1; i <= REPETICIONES; i += 1) { // repite la suite
    const salida = path.resolve('data', '.tmp', `run-${i}.json`); // reporte temporal
    runNode(['src/utils/runTests.js'], { // proceso nuevo: evita que la caché de require falsee la repetición
      env: { TEST_SPECS: [...ARCHIVOS, FLAKY].join(','), TEST_OUTPUT: salida, TEST_QUIET: '1', FLAKY_SEED: String(i), NODE_V8_COVERAGE: '' },
    });
    const reporte = JSON.parse(fs.readFileSync(salida, 'utf8')); // resultado de la repetición
    corridas.push({ run: i, ...reporte.totals, durationMs: reporte.durationMs }); // totales y tiempo
    reporte.cases.forEach((c) => { // acumula cada prueba
      const h = (historial[c.name] ??= { estados: [], tiempos: [] }); // crea la entrada si no existe
      h.estados.push(c.status); // passed / failed
      h.tiempos.push(c.durationMs); // milisegundos medidos con performance.now()
    });
    reporte.suites.forEach((s) => (suites[s.name] ??= []).push(s.durationMs)); // tiempo por suite
  }
  fs.rmSync(path.resolve('data', '.tmp'), { recursive: true, force: true }); // limpia temporales

  const pruebas = Object.entries(historial).map(([prueba, h]) => { // decide la inestabilidad
    const fallas = h.estados.filter((e) => e === 'failed').length; // cuántas veces falló
    return {
      prueba,
      inestable: fallas > 0 && fallas < h.estados.length, // pasa y falla sin cambiar el código
      fallas,
      tiempo_ms: round(promedio(h.tiempos), 3), // tiempo promedio
      tiempo_max_ms: round(Math.max(...h.tiempos), 3), // peor tiempo
    };
  });
  const tiemposSuite = Object.entries(suites) // promedio y máximo por suite
    .map(([name, t]) => ({ name, avgMs: round(promedio(t), 3), maxMs: round(Math.max(...t), 3) }))
    .sort((a, b) => b.avgMs - a.avgMs);
  return { pruebas, suites: tiemposSuite, corridas };
}

// ---------------- 4. Relación cobertura / defectos detectados ----------------
function coberturaVsDefectos() {
  const rutaCobertura = 'coverage/coverage-summary.json'; // generado por c8
  const rutaMutacion = 'reports/mutation/mutation.json'; // generado por Stryker
  if (!fs.existsSync(rutaCobertura) || !fs.existsSync(rutaMutacion)) { // faltan insumos
    throw new Error('Ejecuta antes: npm run cobertura  y  npm run mutacion'); // instrucción clara
  }
  const cobertura = JSON.parse(fs.readFileSync(rutaCobertura, 'utf8')); // porcentajes por archivo
  const stryker = JSON.parse(fs.readFileSync(rutaMutacion, 'utf8')); // estado de cada mutante
  const modulos = Object.entries(cobertura).filter(([k]) => k !== 'total').map(([archivo, c]) => ({
    file: path.relative(process.cwd(), archivo).split(path.sep).join('/'), // ruta relativa
    lines: c.lines.pct, branches: c.branches.pct, functions: c.functions.pct, // porcentajes
  }));
  return Object.entries(stryker.files).map(([archivo, datos]) => { // por cada archivo mutado
    const estados = datos.mutants.map((m) => m.status); // Killed, Timeout, Survived, Ignored...
    const detectados = estados.filter((e) => e === 'Killed' || e === 'Timeout').length; // defectos atrapados
    const sembrados = detectados + estados.filter((e) => e === 'Survived' || e === 'NoCoverage').length; // válidos
    const modulo = modulos.find((m) => archivo.replaceAll('\\', '/').endsWith(m.file)); // cobertura del mismo archivo
    const deteccion = round((detectados / sembrados) * 100); // mutation score
    return {
      total: { lines: cobertura.total.lines.pct, branches: cobertura.total.branches.pct },
      modules: modulos,
      target: {
        file: modulo.file,
        branchCoverage: modulo.branches,
        defectsSeeded: sembrados,
        defectsDetected: detectados,
        defectDetection: deteccion,
        detectionEfficiency: round(deteccion / modulo.branches, 3), // detección por punto de cobertura
      },
    };
  });
}

function calcularMetricas() {
  const complejidad = archivosDePruebas().flatMap(complejidadPorPrueba); // métrica 1
  const ejecucion = ejecutarVarias(); // métricas 2 y 3
  const relacion = coberturaVsDefectos(); // métrica 4
  const inestables = ejecucion.pruebas.filter((p) => p.inestable); // pruebas flaky

  fs.writeFileSync('metricas.json', JSON.stringify({ // formato pedido por el programa de inicio
    complejidad, ejecucion: ejecucion.pruebas, cobertura_vs_defectos: relacion,
  }, null, 2));

  const informe = { // formato que lee el dashboard
    generatedAt: new Date().toISOString(),
    complexity: {
      modules: complejidadPorModulo(),
      tests: complejidad.map((c) => ({ file: c.archivo, name: c.prueba, complexity: c.ciclomatica }))
        .sort((a, b) => b.complexity - a.complexity),
    },
    flaky: {
      runs: REPETICIONES,
      totalTests: ejecucion.pruebas.length,
      flakyCount: inestables.length,
      flakinessRate: round((inestables.length / ejecucion.pruebas.length) * 100), // porcentaje
      tests: inestables.map((p) => ({ name: p.prueba, failures: p.fallas, failureRate: round((p.fallas / REPETICIONES) * 100) })),
      history: ejecucion.corridas,
      note: 'La prueba [flaky-simulada] es artificial y existe para validar el detector.',
    },
    timing: {
      suites: ejecucion.suites,
      cases: ejecucion.pruebas.map((p) => ({ name: p.prueba, avgMs: p.tiempo_ms, maxMs: p.tiempo_max_ms }))
        .sort((a, b) => b.avgMs - a.avgMs),
      avgRunMs: round(promedio(ejecucion.corridas.map((c) => c.durationMs))),
    },
    coverageVsDefects: relacion[0],
  };
  writeJson('metrics.json', informe); // data/metrics.json
  return informe;
}

if (require.main === module) { // ejecución directa desde la terminal
  const m = calcularMetricas(); // calcula y guarda
  console.log(`Pruebas medidas: ${m.flaky.totalTests} · complejidad máxima por prueba: ${m.complexity.tests[0].complexity}`);
  console.log(`Flakiness: ${m.flaky.flakinessRate} % (${m.flaky.flakyCount}/${m.flaky.totalTests}) en ${m.flaky.runs} ejecuciones`);
  console.table(m.flaky.tests); // detalle de inestables
  const t = m.coverageVsDefects.target; // archivo mutado
  console.log(`Cobertura de ramas: ${t.branchCoverage} % · defectos detectados: ${t.defectsDetected}/${t.defectsSeeded} (${t.defectDetection} %)`);
}
