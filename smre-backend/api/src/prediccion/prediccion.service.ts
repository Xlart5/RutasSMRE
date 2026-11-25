import { Injectable, NotFoundException } from '@nestjs/common';
import {
  ELECCIONES,
  Eleccion,
  MUNICIPIOS,
  SERIES,
  TipoEleccion,
  TOTALES_DEPARTAMENTO,
  ValorMaletas,
} from './datos-maletas';

/** Ventana elegida por validación leave-one-election-out (ver `validacion`). */
const VENTANA_DESDE = 2021;

/** Valores críticos t de Student para 95% bilateral. */
const T975: Record<number, number> = {
  1: 12.706,
  2: 4.303,
  3: 3.182,
  4: 2.776,
  5: 2.571,
  6: 2.447,
  7: 2.365,
  8: 2.306,
  9: 2.262,
  10: 2.228,
  15: 2.131,
  20: 2.086,
  30: 2.042,
  60: 2.0,
  120: 1.98,
};

function tCrit(gl: number): number {
  if (T975[gl]) return T975[gl];
  const claves = Object.keys(T975)
    .map(Number)
    .sort((a, b) => a - b);
  for (const k of claves) if (k >= gl) return T975[k];
  return 1.96;
}

function media(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Mínimos cuadrados ordinarios: resuelve (X'X)b = X'y por Gauss con pivoteo. */
function mco(X: number[][], y: number[]): number[] {
  const n = X.length;
  const p = X[0].length;
  const A: number[][] = Array.from({ length: p }, () => new Array(p + 1).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      const xij = X[i][j];
      for (let k = 0; k <= p; k++) {
        A[j][k] += xij * (k === p ? y[i] : X[i][k]);
      }
    }
  }
  for (let col = 0; col < p; col++) {
    let piv = col;
    for (let r = col + 1; r < p; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    }
    if (Math.abs(A[piv][col]) < 1e-12) continue;
    [A[col], A[piv]] = [A[piv], A[col]];
    const d = A[col][col];
    for (let k = col; k <= p; k++) A[col][k] /= d;
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (f === 0) continue;
      for (let k = col; k <= p; k++) A[r][k] -= f * A[col][k];
    }
  }
  return A.map((fila) => fila[p]);
}

interface Ajuste {
  intercepto: number;
  pendiente: number;
  r2: number;
  rmse: number;
  s: number;
  xbar: number;
  sxx: number;
  n: number;
  gl: number;
}

/** y = a + b·año para un municipio (MCO). */
function ajustarMunicipio(anios: number[], valores: number[]): Ajuste {
  const n = anios.length;
  const X = anios.map((a) => [1, a]);
  const [a, b] = mco(X, valores);
  let sse = 0;
  let sst = 0;
  const ym = media(valores);
  for (let i = 0; i < n; i++) {
    const e = valores[i] - (a + b * anios[i]);
    sse += e * e;
    sst += (valores[i] - ym) ** 2;
  }
  const xbar = media(anios);
  const sxx = anios.reduce((acc, x) => acc + (x - xbar) ** 2, 0);
  const gl = n - 2;
  return {
    intercepto: a,
    pendiente: b,
    r2: sst > 0 ? 1 - sse / sst : 0,
    rmse: Math.sqrt(sse / n),
    s: Math.sqrt(sse / Math.max(gl, 1)),
    xbar,
    sxx,
    n,
    gl,
  };
}

function predecirMunicipio(f: Ajuste, anio: number) {
  const valor = f.intercepto + f.pendiente * anio;
  const t = tCrit(f.gl);
  const ancho =
    t * f.s * Math.sqrt(1 + 1 / f.n + (anio - f.xbar) ** 2 / f.sxx);
  return { valor, ancho, se: ancho / t };
}

interface AjustePanel {
  coefs: number[];
  r2: number;
  rmse: number;
  s: number;
  xbar: number;
  sxx: number;
  n: number;
  gl: number;
  conTipo: boolean;
}

/**
 * Panel con efectos fijos por municipio y una pendiente común:
 *   y_it = a_i + b·año [+ g·general + s·subnacional]
 */
function ajustarPanel(
  elecciones: { anio: number; tipo: TipoEleccion }[],
  conTipo: boolean,
): AjustePanel {
  const X: number[][] = [];
  const y: number[] = [];
  for (let m = 0; m < MUNICIPIOS.length; m++) {
    for (const e of elecciones) {
      const valor = SERIES[MUNICIPIOS[m]][indiceAnio(e.anio)];
      if (valor === null) continue;
      const fila = new Array(MUNICIPIOS.length).fill(0);
      fila[m] = 1;
      fila.push(e.anio);
      if (conTipo) {
        fila.push(e.tipo === 'general' ? 1 : 0);
        fila.push(e.tipo === 'subnacional' ? 1 : 0);
      }
      X.push(fila);
      y.push(valor);
    }
  }
  const coefs = mco(X, y);
  let sse = 0;
  let sst = 0;
  const ym = media(y);
  for (let i = 0; i < X.length; i++) {
    const yhat = X[i].reduce((acc, v, j) => acc + v * coefs[j], 0);
    sse += (y[i] - yhat) ** 2;
    sst += (y[i] - ym) ** 2;
  }
  const anios = elecciones.map((e) => e.anio);
  const xbar = media(anios);
  const sxx = anios.reduce((acc, x) => acc + (x - xbar) ** 2, 0);
  const gl = y.length - X[0].length;
  return {
    coefs,
    r2: sst > 0 ? 1 - sse / sst : 0,
    rmse: Math.sqrt(sse / y.length),
    s: Math.sqrt(sse / Math.max(gl, 1)),
    xbar,
    sxx,
    n: elecciones.length,
    gl,
    conTipo,
  };
}

function predecirPanel(
  f: AjustePanel,
  municipio: string,
  anio: number,
  tipo: TipoEleccion,
) {
  const fila = new Array(MUNICIPIOS.length).fill(0);
  fila[MUNICIPIOS.indexOf(municipio)] = 1;
  fila.push(anio);
  if (f.conTipo) {
    fila.push(tipo === 'general' ? 1 : 0);
    fila.push(tipo === 'subnacional' ? 1 : 0);
  }
  const valor = fila.reduce((acc, v, j) => acc + v * f.coefs[j], 0);
  const t = tCrit(f.gl);
  const ancho =
    t * f.s * Math.sqrt(1 + 1 / f.n + (anio - f.xbar) ** 2 / f.sxx);
  return { valor, ancho, se: ancho / t };
}

function indiceAnio(anio: number): number {
  return ELECCIONES.findIndex((e) => e.anio === anio);
}

/** Pares (anio, maletas) con dato observado; ignora posiciones null. */
function observados(m: string, elecciones: Eleccion[]) {
  const anios: number[] = [];
  const valores: number[] = [];
  for (const e of elecciones) {
    const v = SERIES[m][indiceAnio(e.anio)];
    if (v !== null) {
      anios.push(e.anio);
      valores.push(v);
    }
  }
  return { anios, valores };
}

interface Candidato {
  id: string;
  nombre: string;
  detalle: string;
  tipo: 'simple' | 'panel';
  desde?: number;
  conTipo?: boolean;
}

/**
 * Especificaciones evaluadas. Se ordenan de la ventana mas larga a la mas
 * corta para que la tabla de validacion muestre el costo de usar historia
 * antigua: el panel 2014-2026 incluye elecciones previas al cambio de regimen
 * del padron y por eso extrapola peor.
 */
const CANDIDATOS: Candidato[] = [
  {
    id: 'simple-2014',
    nombre: 'Regresión por municipio',
    detalle: 'Ventana 2014-2026 · y = a + b·año',
    tipo: 'simple',
    desde: 2014,
  },
  {
    id: 'simple-2017',
    nombre: 'Regresión por municipio',
    detalle: 'Ventana 2017-2026 · y = a + b·año',
    tipo: 'simple',
    desde: 2017,
  },
  {
    id: 'simple-2019',
    nombre: 'Regresión por municipio',
    detalle: 'Ventana 2019-2026 · y = a + b·año',
    tipo: 'simple',
    desde: 2019,
  },
  {
    id: 'simple-2020',
    nombre: 'Regresión por municipio',
    detalle: 'Ventana 2020-2026 · y = a + b·año',
    tipo: 'simple',
    desde: 2020,
  },
  {
    id: 'simple-2021',
    nombre: 'Regresión por municipio',
    detalle: 'Ventana 2021-2026 · y = a + b·año',
    tipo: 'simple',
    desde: 2021,
  },
  {
    id: 'panel-2021',
    nombre: 'Panel con efectos fijos',
    detalle: 'Ventana 2021-2026 · pendiente común',
    tipo: 'panel',
    desde: 2021,
  },
  {
    id: 'panel-2014',
    nombre: 'Panel con efectos fijos',
    detalle: 'Todas las elecciones (2014-2026) · pendiente común',
    tipo: 'panel',
  },
];

function metricas(real: number[], pred: number[]) {
  const n = real.length;
  let sumaAbs = 0;
  let sumaPct = 0;
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const e = pred[i] - real[i];
    sumaAbs += Math.abs(e);
    sumaPct += Math.abs(e) / Math.max(real[i], 1);
    sse += e * e;
  }
  const totalReal = real.reduce((a, b) => a + b, 0);
  const totalPred = pred.reduce((a, b) => a + b, 0);
  return {
    mape: (sumaPct / n) * 100,
    mae: sumaAbs / n,
    rmse: Math.sqrt(sse / n),
    totalReal,
    totalPred,
    errorTotal: ((totalPred - totalReal) / totalReal) * 100,
  };
}

export interface PrediccionMunicipio {
  municipio: string;
  historico: ValorMaletas[];
  valor: number;
  li: number;
  ls: number;
  operativo: number;
  r2: number;
  rmse: number;
  intercepto: number;
  pendiente: number;
}

export interface Escenario {
  anio: number;
  tipo: TipoEleccion;
  etiqueta: string;
  total: {
    valor: number;
    li: number;
    ls: number;
    operativo: number;
    variacion: number;
  };
  municipios: PrediccionMunicipio[];
}

@Injectable()
export class PrediccionService {
  private cache: any = null;
  private ajustes: Ajuste[] = [];
  private elegido: Candidato | null = null;
  private panelFit: AjustePanel | null = null;

  /** Payload completo: modelo, serie, escenarios y validación. */
  obtener(anio?: number, tipo?: TipoEleccion) {
    if (!this.cache) this.construir();
    if (!anio && !tipo) return this.cache;

    const objetivo: TipoEleccion =
      tipo || (anio && anio % 5 === 1 ? 'subnacional' : 'general');
    const escenario = this.escenario(anio || 2030, objetivo);
    return {
      ...this.cache,
      escenarios: [escenario],
      consulta: { anio: anio || 2030, tipo: objetivo },
    };
  }

  /** Detalle de un municipio: serie, ajuste y predicciones. */
  municipio(nombre: string) {
    const buscado = MUNICIPIOS.find(
      (m) => m.toLowerCase() === nombre.trim().toLowerCase(),
    );
    if (!buscado) {
      throw new NotFoundException(
        'Municipio no encontrado. Use uno de los 48 municipios de Cochabamba.',
      );
    }
    if (!this.cache) this.construir();
    const idx = MUNICIPIOS.indexOf(buscado);
    const ajuste = this.ajustes[idx];
    return {
      municipio: buscado,
      historico: ELECCIONES.map((e, i) => ({
        anio: e.anio,
        tipo: e.tipo,
        nombre: e.nombre,
        maletas: SERIES[buscado][i],
      })),
      ajuste: {
        ecuacion: `maletas = ${ajuste.intercepto.toFixed(2)} ${
          ajuste.pendiente >= 0 ? '+' : '−'
        } ${Math.abs(ajuste.pendiente).toFixed(4)} · año`,
        intercepto: Number(ajuste.intercepto.toFixed(4)),
        pendiente: Number(ajuste.pendiente.toFixed(4)),
        r2: Number(ajuste.r2.toFixed(4)),
        rmse: Number(ajuste.rmse.toFixed(2)),
        n: ajuste.n,
      },
      predicciones: this.cache.escenarios.map((esc: Escenario) => ({
        anio: esc.anio,
        tipo: esc.tipo,
        etiqueta: esc.etiqueta,
        ...esc.municipios[idx],
      })),
    };
  }

  private construir() {
    const ventana = ELECCIONES.filter((e) => e.anio >= VENTANA_DESDE);

    this.ajustes = MUNICIPIOS.map((m) => {
      const o = observados(m, ventana);
      return ajustarMunicipio(o.anios, o.valores);
    });

    // R² global sobre las observaciones de la ventana
    const reales: number[] = [];
    const estimados: number[] = [];
    MUNICIPIOS.forEach((m, mi) => {
      const o = observados(m, ventana);
      o.anios.forEach((anio, k) => {
        reales.push(o.valores[k]);
        estimados.push(
          this.ajustes[mi].intercepto + this.ajustes[mi].pendiente * anio,
        );
      });
    });
    let sse = 0;
    let sst = 0;
    const ym = media(reales);
    for (let i = 0; i < reales.length; i++) {
      sse += (reales[i] - estimados[i]) ** 2;
      sst += (reales[i] - ym) ** 2;
    }
    const r2Global = 1 - sse / sst;
    const rmseGlobal = Math.sqrt(sse / reales.length);

    const validacion = this.validar();
    // Criterio primario: MAPE, porque el insumo operativo es la maleta de cada
    // municipio y el error del total puede ocultar compensaciones entre ellos.
    // El error del total departamental solo desempata.
    const filaElegida = validacion.filas.reduce((a, b) => {
      if (a.promedioMape !== b.promedioMape) {
        return a.promedioMape < b.promedioMape ? a : b;
      }
      return a.promedioError <= b.promedioError ? a : b;
    });
    const candidato = CANDIDATOS.find((c) => c.id === filaElegida.id)!;
    this.elegido = candidato;
    this.panelFit =
      candidato.tipo === 'panel'
        ? ajustarPanel(ventana, !!candidato.conTipo)
        : null;

    this.cache = {
      meta: {
        ambito: 'Departamento de Cochabamba',
        unidad: 'maletas electorales',
        equivalencia: '1 maleta electoral = 1 mesa de sufragio',
        observaciones: MUNICIPIOS.reduce(
          (acc, m) => acc + SERIES[m].filter((v) => v !== null).length,
          0,
        ),
        observacionesModelo: reales.length,
        municipios: MUNICIPIOS.length,
        elecciones: ELECCIONES.length,
        ultimaEleccion: {
          anio: 2026,
          maletas: TOTALES_DEPARTAMENTO[TOTALES_DEPARTAMENTO.length - 1],
        },
        fuentes: ELECCIONES.map((e) => ({
          anio: e.anio,
          nombre: e.nombre,
          fuente: e.fuente,
        })),
      },
      modelo: {
        id: candidato.id,
        nombre: candidato.nombre,
        detalle: candidato.detalle,
        ecuacion:
          candidato.tipo === 'simple'
            ? 'maletas_m = a_m + b_m · año'
            : 'maletas_it = a_i + b · año',
        variableDependiente: 'Maletas electorales del municipio en la elección',
        variableIndependiente: 'Año de la elección',
        ventana: ventana.map((e) => e.anio),
        nPorMunicipio: ventana.length,
        r2Global: Number(r2Global.toFixed(5)),
        r2MedioMunicipio: Number(
          media(this.ajustes.map((a) => a.r2)).toFixed(4),
        ),
        rmseGlobal: Number(rmseGlobal.toFixed(2)),
        mapeValidacion: filaElegida.promedioMape,
        errorTotalValidacion: filaElegida.promedioError,
        metodoValidacion:
          'Leave-one-election-out sobre 2024, 2025 y 2026 · panel 2014-2026',
      },
      elecciones: ELECCIONES.map((e) => ({
        anio: e.anio,
        tipo: e.tipo,
        nombre: e.nombre,
      })),
      serieDepartamental: ELECCIONES.map((e, i) => ({
        anio: e.anio,
        tipo: e.tipo,
        nombre: e.nombre,
        maletas: TOTALES_DEPARTAMENTO[i],
      })),
      escenarios: [
        this.escenario(2030, 'general'),
        this.escenario(2031, 'subnacional'),
      ],
      validacion,
    };
  }

  private validar() {
    const holds = [2024, 2025, 2026];
    const filas = CANDIDATOS.map((c) => {
      const pruebas = holds.map((hold) => {
        const train = ELECCIONES.filter(
          (e) => e.anio !== hold && (c.desde === undefined || e.anio >= c.desde),
        );
        let pred: number[];
        if (c.tipo === 'simple') {
          pred = MUNICIPIOS.map((m) => {
            const o = observados(m, train);
            const f = ajustarMunicipio(o.anios, o.valores);
            return f.intercepto + f.pendiente * hold;
          });
        } else {
          const f = ajustarPanel(train, !!c.conTipo);
          const tipoHold =
            ELECCIONES.find((e) => e.anio === hold)?.tipo || 'general';
          pred = MUNICIPIOS.map(
            (m) => predecirPanel(f, m, hold, tipoHold).valor,
          );
        }
        const real: number[] = [];
        const estimado: number[] = [];
        MUNICIPIOS.forEach((m, mi) => {
          const v = SERIES[m][indiceAnio(hold)];
          if (v === null) return;
          real.push(v);
          estimado.push(pred[mi]);
        });
        return { anio: hold, ...metricas(real, estimado) };
      });
      return {
        id: c.id,
        nombre: c.nombre,
        detalle: c.detalle,
        pruebas: pruebas.map((p) => ({
          anio: p.anio,
          mape: Number(p.mape.toFixed(2)),
          errorTotal: Number(p.errorTotal.toFixed(2)),
          totalReal: p.totalReal,
          totalPred: Math.round(p.totalPred),
        })),
        promedioError: Number(
          media(pruebas.map((p) => Math.abs(p.errorTotal))).toFixed(2),
        ),
        promedioMape: Number(media(pruebas.map((p) => p.mape)).toFixed(2)),
      };
    });
    return {
      metodo: 'Leave-one-election-out (2024, 2025 y 2026)',
      filas,
    };
  }

  private escenario(anio: number, tipo: TipoEleccion): Escenario {
    const municipios: PrediccionMunicipio[] = [];
    const ses: number[] = [];

    MUNICIPIOS.forEach((m, i) => {
      const p = this.panelFit
        ? predecirPanel(this.panelFit, m, anio, tipo)
        : predecirMunicipio(this.ajustes[i], anio);
      ses.push(p.se);
      municipios.push({
        municipio: m,
        historico: SERIES[m],
        valor: Number(p.valor.toFixed(2)),
        li: Number((p.valor - p.ancho).toFixed(2)),
        ls: Number((p.valor + p.ancho).toFixed(2)),
        operativo: Math.ceil(p.valor),
        r2: Number(
          (this.panelFit ? this.panelFit.r2 : this.ajustes[i].r2).toFixed(4),
        ),
        rmse: Number(
          (this.panelFit ? this.panelFit.rmse : this.ajustes[i].rmse).toFixed(2),
        ),
        intercepto: Number(
          (this.panelFit
            ? this.panelFit.coefs[i]
            : this.ajustes[i].intercepto
          ).toFixed(4),
        ),
        pendiente: Number(
          (this.panelFit
            ? this.panelFit.coefs[MUNICIPIOS.length]
            : this.ajustes[i].pendiente
          ).toFixed(4),
        ),
      });
    });

    const valor = municipios.reduce((a, b) => a + b.valor, 0);
    const varianza = ses.reduce((a, b) => a + b * b, 0);
    const ancho = 1.96 * Math.sqrt(varianza);
    const operativo = municipios.reduce((a, b) => a + b.operativo, 0);
    const ultimo = TOTALES_DEPARTAMENTO[TOTALES_DEPARTAMENTO.length - 1];

    return {
      anio,
      tipo,
      etiqueta:
        tipo === 'general'
          ? `Elecciones generales ${anio}`
          : tipo === 'subnacional'
            ? `Elecciones subnacionales ${anio}`
            : `Elecciones judiciales ${anio}`,
      total: {
        valor: Number(valor.toFixed(1)),
        li: Math.round(valor - ancho),
        ls: Math.round(valor + ancho),
        operativo,
        variacion: Number((((valor - ultimo) / ultimo) * 100).toFixed(2)),
      },
      municipios,
    };
  }
}
