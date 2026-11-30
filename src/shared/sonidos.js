import { useState, useEffect, useCallback } from "react";
import { sb } from "./supabase.js";

// ═══════════════════════════════════════════════════════════════════════════
// SONIDOS DE THE EYES · MANTENEDOR POR ANALISTA (26-nov-2026)
//
// Cada analista elige, por país y por alerta, si suena, qué sonido y a qué
// volumen. Se guarda en su usuario (te_sonidos_analista, Supabase de México),
// así que lo sigue en cualquier equipo. Sin fila guardada, vale el valor por
// defecto de ALERTAS.
//
// REGLA DE PAÍS: una alerta suena solo si su país es el de la ventana abierta
// (el selector). Hay analistas que cubren los dos países: el que están mirando
// es el que los llama. sonarAlerta() recibe los dos países y lo decide aquí,
// en un solo lugar.
//
// Lo que ya se pagó caro en las versiones anteriores, y se mantiene:
//   · UN SOLO AudioContext para toda la sesión: Chrome permite unos seis por
//     pestaña y después deja de sonar hasta recargar.
//   · Se desbloquea con el primer clic o tecla: el navegador lo deja
//     "suspended" y el primer aviso de la mañana no sonaría.
//   · Frecuencias de 2 a 2,6 kHz y onda triangular: es donde el oído es más
//     sensible, se oye más a igual volumen.
//   · "Fuerte" pasa de 1.0 en el GainNode: única forma de sonar por encima del
//     máximo del sistema. Distorsiona un poco a propósito.
// ═══════════════════════════════════════════════════════════════════════════

export const VOLUMENES = {
  suave:  { etiqueta: "Suave",  valor: 0.3 },
  normal: { etiqueta: "Normal", valor: 0.85 },
  fuerte: { etiqueta: "Fuerte", valor: 1.7 },
};

// Cada sonido es una lista de notas: [segundo de inicio, frecuencia, duración].
// Se arma con la nota y su octava de abajo, que le da cuerpo.
export const SONIDOS = {
  ding1:    { etiqueta: "Ding (1 vez)",            notas: [[0, 2637, 0.13]] },
  ding2:    { etiqueta: "Ding (2 veces)",          notas: [[0, 2637, 0.13], [0.17, 2637, 0.13]] },
  ding3:    { etiqueta: "Ding (3 veces)",          notas: [[0, 2637, 0.13], [0.17, 2637, 0.13], [0.34, 2637, 0.13]] },
  bajando:  { etiqueta: "Dos notas bajando",       notas: [[0, 2637, 0.14], [0.25, 1976, 0.14]] },
  subiendo: { etiqueta: "Dos notas subiendo",      notas: [[0, 1976, 0.14], [0.25, 2637, 0.14]] },
  campana:  { etiqueta: "Campana",                 notas: [[0, 2093, 0.6], [0.3, 2093, 0.6]], forma: "sine" },
  alarma:   { etiqueta: "Alarma (insistente)",     notas: [[0, 2349, 0.12], [0.15, 1760, 0.12], [0.3, 2349, 0.12], [0.45, 1760, 0.12], [0.6, 2349, 0.12], [0.75, 1760, 0.12]] },
  pitido:   { etiqueta: "Pitido corto",            notas: [[0, 3136, 0.07]] },
  suave:    { etiqueta: "Toque suave",             notas: [[0, 1568, 0.22]], forma: "sine" },
};

// Las alertas de cada país, con su valor por defecto. Los de México repiten el
// comportamiento que ya tenía cada aviso antes del mantenedor.
export const ALERTAS = {
  MX: [
    { id: "mensaje",  nombre: "Mensaje de conductor",       pista: "Torre: un conductor escribe por WhatsApp",   sonido: "ding3",   volumen: "normal" },
    { id: "correo",   nombre: "Correo nuevo",               pista: "Torre: correo entrante en Correos",          sonido: "ding1",   volumen: "normal" },
    { id: "ticket",   nombre: "Ticket tomado por otro",     pista: "Otro analista o Biggy toma un ticket",       sonido: "ding1",   volumen: "suave" },
    { id: "posventa", nombre: "Mensaje de Posventa",        pista: "Respuesta de un conductor en un caso PNR",   sonido: "bajando", volumen: "normal" },
    { id: "evidencia", nombre: "Evidencia de supervisor",   pista: "Posventa: un supervisor carga fotos en una tarea PNR", sonido: "subiendo", volumen: "normal" },
  ],
  CL: [
    { id: "incidencia", nombre: "Incidencia nueva",            pista: "Pestaña Incidencias",                     sonido: "ding3",   volumen: "normal", pronto: true },
    { id: "detencion",  nombre: "Detención sin respaldo",      pista: "Pestaña Detenciones",                     sonido: "alarma",  volumen: "normal", pronto: true },
    { id: "ruta",       nombre: "Ruta demorada o detenida",    pista: "Pestaña Avance, alerta de MELI",          sonido: "campana", volumen: "normal", pronto: true },
  ],
};

// ── Audio ──────────────────────────────────────────────────────────────────
let ctxAudio = null;
function contextoAudio() {
  try {
    if (!ctxAudio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctxAudio = new AC();
    }
    if (ctxAudio.state === "suspended") ctxAudio.resume().catch(() => {});
    return ctxAudio;
  } catch { return null; }
}

if (typeof window !== "undefined") {
  const abrir = () => { contextoAudio(); };
  window.addEventListener("pointerdown", abrir, { once: true });
  window.addEventListener("keydown", abrir, { once: true });
}

function pulso(ctx, t0, freq, dur, vol, tipo) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = tipo;
  osc.frequency.setValueAtTime(freq, t0);
  osc.connect(g); g.connect(ctx.destination);
  // exponentialRamp no admite cero: de ahí los 0.0001 en los extremos.
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

// Suena un sonido del catálogo, sin mirar preferencias. Lo usa "Probar".
export function reproducir(sonido, volumen) {
  const s = SONIDOS[sonido] || SONIDOS.ding1;
  const vol = VOLUMENES[volumen]?.valor ?? VOLUMENES.normal.valor;
  const ctx = contextoAudio();
  if (!ctx) return;
  const base = ctx.currentTime + 0.02;
  for (const [t, f, d] of s.notas) {
    pulso(ctx, base + t, f, d, vol * 0.55, s.forma || "triangle");
    pulso(ctx, base + t, f / 2, d, vol * 0.42, "sine");
  }
}

// ── Preferencias ───────────────────────────────────────────────────────────
// Guardadas en la base; en memoria mientras dura la sesión. Los componentes se
// enteran de los cambios por suscripción.
let prefs = {};          // "MX|mensaje" → { activo, sonido, volumen }
let cargadas = false;
const oyentes = new Set();
const avisar = () => oyentes.forEach((f) => f());
const clave = (pais, alerta) => `${pais}|${alerta}`;

// Volúmenes que el analista ya había elegido en las campanas antiguas (T y P),
// guardados en su navegador. Se usan como punto de partida hasta que guarde
// algo en el mantenedor, para que nadie note el cambio.
function volumenAntiguo(alerta) {
  try {
    if (alerta === "posventa") {
      const g = JSON.parse(localStorage.getItem("pnr_sonido") || "{}");
      if (g.activo === false) return { activo: false };
      return g.nivel in VOLUMENES ? { volumen: g.nivel } : {};
    }
    const n = localStorage.getItem("the-eyes-nivel-sonido");
    return n in VOLUMENES ? { volumen: n } : {};
  } catch { return {}; }
}

export function prefDe(pais, alerta) {
  const def = (ALERTAS[pais] || []).find((a) => a.id === alerta) || { sonido: "ding1", volumen: "normal" };
  const base = { activo: true, sonido: def.sonido, volumen: def.volumen,
    ...(pais === "MX" ? volumenAntiguo(alerta) : {}) };
  const g = prefs[clave(pais, alerta)];
  return g ? { ...base, ...Object.fromEntries(Object.entries(g).filter(([, v]) => v !== null && v !== undefined)) } : base;
}

export const paisSilenciado = (pais) => prefs[clave(pais, "_todas")]?.activo === false;

export async function cargarPreferencias() {
  try {
    const { data, error } = await sb.from("te_sonidos_analista").select("pais, alerta, activo, sonido, volumen");
    if (error) throw error;
    prefs = Object.fromEntries((data || []).map((r) => [clave(r.pais, r.alerta),
      { activo: r.activo, sonido: r.sonido, volumen: r.volumen }]));
  } catch (e) {
    // Sin tabla o sin red: suenan los valores por defecto. Nunca se calla por error.
    console.warn("Sonidos: se usan los valores por defecto.", e?.message || e);
  }
  cargadas = true;
  avisar();
}

export async function guardarPreferencia(pais, alerta, cambios) {
  const actual = alerta === "_todas"
    ? { activo: !paisSilenciado(pais), sonido: null, volumen: null }
    : prefDe(pais, alerta);
  const nueva = { ...actual, ...cambios };
  prefs = { ...prefs, [clave(pais, alerta)]: nueva };
  avisar();
  const { error } = await sb.from("te_sonidos_analista").upsert({
    pais, alerta, activo: nueva.activo, sonido: nueva.sonido, volumen: nueva.volumen,
    actualizado_en: new Date().toISOString(),
  }, { onConflict: "user_id,pais,alerta" });
  if (error) throw error;
}

// El punto único por donde suena cualquier alerta de The Eyes.
//   pais        · país de la alerta ("MX" o "CL")
//   alerta      · id de ALERTAS
//   paisVentana · país elegido en el selector en este momento
//   factor      · opcional, para bajar un aviso puntual
export function sonarAlerta(pais, alerta, paisVentana, factor = 1) {
  if (pais !== paisVentana) return;          // Chile ve Chile, México ve México
  if (paisSilenciado(pais)) return;
  const p = prefDe(pais, alerta);
  if (!p.activo) return;
  if (factor >= 1) { reproducir(p.sonido, p.volumen); return; }
  // Factor < 1: un escalón de volumen más abajo.
  reproducir(p.sonido, p.volumen === "fuerte" ? "normal" : "suave");
}

// Hook para la pantalla del mantenedor y para la campana.
export function useSonidos() {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    oyentes.add(f);
    if (!cargadas) cargarPreferencias();
    return () => { oyentes.delete(f); };
  }, []);
  const guardar = useCallback((pais, alerta, cambios) => guardarPreferencia(pais, alerta, cambios), []);
  return { cargadas, prefDe, paisSilenciado, guardar, probar: reproducir };
}
