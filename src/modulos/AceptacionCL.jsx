import { useState, useEffect, useMemo, useCallback } from "react";
import { sbCL } from "../shared/supabase.js";

// ═══════════════════════════════════════════════════════════════════════════
//  ACEPTACIÓN DE RUTAS · CHILE (9-dic-2026)
//
//  Cuántas rutas ofreció MELI a cada SC para el día siguiente y cuántas se
//  aceptaron, por SC, supervisor y jefatura. Dos vistas:
//    · En vivo    — cl_aceptacion_fotos: una foto por SC cada 5 minutos. Se
//                   muestra la última de cada SC y su curva de la tarde.
//    · Por hito   — cl_aceptacion_hitos: las fotos fijas de las 14:00, 15:00,
//                   17:30 y 20:30 (corte), con selector para moverse entre
//                   ellas y la diferencia contra el hito anterior.
//  Supervisor y jefe salen de vw_sc_supervisor_cl (los CECO con que salieron
//  las rutas de cada SC en los últimos 30 días).
//  "No aceptadas" = ofrecidas − aceptadas (pendientes, rechazadas y canceladas).
// ═══════════════════════════════════════════════════════════════════════════

const HITOS = ["14:00", "15:00", "17:30", "20:30"];
const n = (v) => Number(v || 0);
const num = (v) => n(v).toLocaleString("es-CL");
const pctAc = (a, t) => (n(t) > 0 ? (100 * n(a)) / n(t) : null);
const fmt = (v) => (v == null ? "—" : `${v.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
const color = (v) => (v == null ? "var(--texto-suave)" : v >= 95 ? "#13724f" : v >= 80 ? "#9a4d00" : "#a32d2d");
const hora = (s) => new Date(s).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" });
const fechaLarga = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });

function Kpi({ titulo, valor, color: c, nota }) {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, padding: "10px 14px", minWidth: 130 }}>
      <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 600, color: c || "var(--texto)" }}>{valor}</div>
      {nota && <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{nota}</div>}
    </div>
  );
}

// Curva del % de aceptación de un SC durante la tarde (0 a 100 %).
function Curva({ puntos }) {
  if (!puntos || puntos.length < 2) return <span style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>—</span>;
  const W = 140, H = 28;
  const t0 = puntos[0].t, t1 = puntos[puntos.length - 1].t || t0 + 1;
  const xy = puntos.map((p) => [((p.t - t0) / Math.max(1, t1 - t0)) * W, H - (Math.min(100, p.v) / 100) * H]);
  const ult = puntos[puntos.length - 1].v;
  return (
    <svg width={W} height={H + 2} style={{ display: "block" }}>
      <line x1="0" y1={H - 0.95 * H} x2={W} y2={H - 0.95 * H} stroke="#d8dee8" strokeDasharray="3 3" />
      <polyline fill="none" stroke={color(ult)} strokeWidth="1.8" points={xy.map((p) => p.join(",")).join(" ")} />
    </svg>
  );
}

const th = { padding: "7px 9px", fontSize: 10.5, color: "var(--texto-suave)", textAlign: "left", fontWeight: 600,
  textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap", background: "#fff" };
const td = { padding: "7px 9px", fontSize: 12.5, borderTop: "1px solid var(--borde)", verticalAlign: "middle" };
const tdn = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

// Tabla por SC, agrupada por jefatura con subtotal. "prev" (opcional) da la
// diferencia en aceptadas contra otra foto (el hito anterior).
function TablaSC({ filas, sup, curvas, prev, etiquetaPrev }) {
  const grupos = useMemo(() => {
    const m = new Map();
    for (const f of filas) {
      const s = sup[f.facility_id] || {};
      const jefe = s.jefe || "Sin jefatura";
      if (!m.has(jefe)) m.set(jefe, []);
      m.get(jefe).push({ ...f, supervisor: s.supervisor, cecos: s.cecos });
    }
    return [...m.entries()]
      .sort((a, b) => (a[0] === "Sin jefatura") - (b[0] === "Sin jefatura") || a[0].localeCompare(b[0]))
      .map(([jefe, fs]) => ({ jefe, fs: fs.sort((a, b) => (pctAc(a.aceptadas, a.totales) ?? 999) - (pctAc(b.aceptadas, b.totales) ?? 999)) }));
  }, [filas, sup]);

  const suma = (fs, k) => fs.reduce((a, f) => a + n(f[k]), 0);
  const conCurva = !!curvas;
  const conPrev = !!prev;
  const cols = 8 + (conCurva ? 1 : 0) + (conPrev ? 1 : 0);

  const fila = (f, esTotal, clave) => {
    const p = pctAc(f.aceptadas, f.totales);
    const no = n(f.totales) - n(f.aceptadas);
    const d = conPrev && !esTotal && prev[f.facility_id] ? n(f.aceptadas) - n(prev[f.facility_id].aceptadas) : null;
    return (
      <tr key={clave} style={esTotal ? { background: "#f3f5f9", fontWeight: 600 } : undefined}>
        <td style={td}>
          {esTotal ? f.nombre : <>
            <div style={{ fontWeight: 600 }}>{f.facility_id} <span style={{ fontWeight: 400, color: "var(--texto-suave)" }}>{f.nombre || ""}</span></div>
            <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{f.supervisor || "sin supervisor"}{f.cecos ? ` · ${f.cecos}` : ""}</div>
          </>}
        </td>
        <td style={tdn}>{num(f.totales)}</td>
        <td style={{ ...tdn, color: "#13724f" }}>{num(f.aceptadas)}</td>
        <td style={{ ...tdn, color: no ? "#a32d2d" : "var(--texto-tenue)", fontWeight: 600 }}>{num(no)}</td>
        <td style={{ ...tdn, color: "var(--texto-suave)" }}>{num(f.pendientes)}</td>
        <td style={{ ...tdn, color: "var(--texto-suave)" }}>{num(f.rechazadas)}</td>
        <td style={{ ...tdn, color: "var(--texto-suave)" }}>{num(f.canceladas)}</td>
        <td style={{ ...tdn, fontWeight: 700, color: color(p) }}>{fmt(p)}</td>
        {conPrev && <td style={{ ...tdn, color: d > 0 ? "#13724f" : "var(--texto-tenue)" }}>{d == null ? "" : d > 0 ? `+${d}` : d}</td>}
        {conCurva && <td style={td}>{esTotal ? null : <Curva puntos={curvas[f.facility_id]} />}</td>}
      </tr>
    );
  };

  if (!filas.length) return <div style={{ padding: 20, textAlign: "center", color: "var(--texto-suave)" }}>Sin datos para esta fecha.</div>;
  const total = { nombre: "Total Chile", totales: suma(filas, "totales"), aceptadas: suma(filas, "aceptadas"),
    pendientes: suma(filas, "pendientes"), rechazadas: suma(filas, "rechazadas"), canceladas: suma(filas, "canceladas") };

  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
        <thead><tr>
          <th style={th}>SC · supervisor</th>
          <th style={{ ...th, textAlign: "right" }}>Ofrecidas</th>
          <th style={{ ...th, textAlign: "right" }}>Aceptadas</th>
          <th style={{ ...th, textAlign: "right" }}>No aceptadas</th>
          <th style={{ ...th, textAlign: "right" }}>Pendientes</th>
          <th style={{ ...th, textAlign: "right" }}>Rechazadas</th>
          <th style={{ ...th, textAlign: "right" }}>Canceladas</th>
          <th style={{ ...th, textAlign: "right" }}>% aceptación</th>
          {conPrev && <th style={{ ...th, textAlign: "right" }} title={`Aceptadas de más contra ${etiquetaPrev}`}>vs {etiquetaPrev}</th>}
          {conCurva && <th style={th}>Curva de la tarde</th>}
        </tr></thead>
        <tbody>
          {grupos.map((g) => [
            <tr key={`j-${g.jefe}`}><td colSpan={cols} style={{ ...td, background: "#eef2f8", fontWeight: 700, color: "var(--navy)", fontSize: 12 }}>
              {g.jefe} <span style={{ fontWeight: 400, color: "var(--texto-suave)" }}>
                · {num(suma(g.fs, "aceptadas"))} de {num(suma(g.fs, "totales"))} · {fmt(pctAc(suma(g.fs, "aceptadas"), suma(g.fs, "totales")))}</span>
            </td></tr>,
            ...g.fs.map((f) => fila(f, false, `${g.jefe}-${f.facility_id}`)),
          ])}
          {fila(total, true, "total")}
        </tbody>
      </table>
    </div>
  );
}

export default function AceptacionCL() {
  const [vista, setVista] = useState("vivo");
  const [fechas, setFechas] = useState([]);
  const [fecha, setFecha] = useState(null);
  const [fotos, setFotos] = useState(null);
  const [hitos, setHitos] = useState(null);
  const [hito, setHito] = useState(null);
  const [sup, setSup] = useState({});
  const [error, setError] = useState("");
  const [visto, setVisto] = useState(null);

  // Supervisores por SC y fechas de ruta disponibles (las más recientes).
  useEffect(() => {
    if (!sbCL) { setError("Faltan las variables de Chile en el despliegue."); return; }
    sbCL.from("vw_sc_supervisor_cl").select("*").then(({ data }) =>
      setSup(Object.fromEntries((data || []).map((r) => [r.sc, r]))));
    sbCL.from("cl_aceptacion_hitos").select("fecha_ruta").order("fecha_ruta", { ascending: false }).limit(400)
      .then(async ({ data, error }) => {
        if (error) { setError(error.message); return; }
        const { data: ult } = await sbCL.from("vw_aceptacion_foto_actual").select("fecha_ruta")
          .order("fecha_ruta", { ascending: false }).limit(1);
        const fs = [...new Set([...(ult || []), ...(data || [])].map((r) => r.fecha_ruta))].sort().reverse().slice(0, 14);
        setFechas(fs);
        setFecha((f) => f || fs[0] || null);
      });
  }, []);

  const cargar = useCallback(async () => {
    if (!fecha) return;
    const [f, h] = await Promise.all([
      sbCL.from("cl_aceptacion_fotos").select("*").eq("fecha_ruta", fecha).order("tomada_at", { ascending: true }).limit(10000),
      sbCL.from("cl_aceptacion_hitos").select("*").eq("fecha_ruta", fecha).limit(1000),
    ]);
    if (f.error) { setError(f.error.message); return; }
    if (h.error) { setError(h.error.message); return; }
    setError(""); setFotos(f.data || []); setHitos(h.data || []); setVisto(new Date());
  }, [fecha]);

  useEffect(() => {
    setFotos(null); setHitos(null);
    cargar();
    const t = setInterval(() => { if (!document.hidden) cargar(); }, 5 * 60000);
    return () => clearInterval(t);
  }, [cargar]);

  // En vivo: la última foto de cada SC y su curva.
  const { ultimas, curvas, ultimaHora } = useMemo(() => {
    const ult = {}, cur = {};
    for (const r of fotos || []) {
      ult[r.facility_id] = r;
      (cur[r.facility_id] ||= []).push({ t: new Date(r.tomada_at).getTime(), v: pctAc(r.aceptadas, r.totales) ?? 0 });
    }
    const filas = Object.values(ult);
    const max = filas.map((r) => r.tomada_at).sort().pop();
    return { ultimas: filas, curvas: cur, ultimaHora: max };
  }, [fotos]);

  // Por hito: los disponibles de esa fecha; por defecto el más reciente.
  const hitosDisp = useMemo(() => HITOS.filter((x) => (hitos || []).some((r) => r.tipo === x)), [hitos]);
  useEffect(() => {
    if (hitosDisp.length && !hitosDisp.includes(hito)) setHito(hitosDisp[hitosDisp.length - 1]);
  }, [hitosDisp, hito]);
  const delHito = (x) => (hitos || []).filter((r) => r.tipo === x);
  const anterior = hito ? hitosDisp[hitosDisp.indexOf(hito) - 1] : null;
  const prevMap = anterior ? Object.fromEntries(delHito(anterior).map((r) => [r.facility_id, r])) : null;

  const filasVista = vista === "vivo" ? ultimas : delHito(hito);
  const tot = filasVista.reduce((a, r) => ({ t: a.t + n(r.totales), a: a.a + n(r.aceptadas) }), { t: 0, a: 0 });
  const pTot = pctAc(tot.a, tot.t);
  const bajo = filasVista.filter((r) => (pctAc(r.aceptadas, r.totales) ?? 100) < 80).length;

  const boton = (activo) => ({ fontSize: 12.5, padding: "6px 14px", borderRadius: 999, cursor: "pointer",
    border: "1px solid var(--borde)", fontWeight: activo ? 600 : 400,
    background: activo ? "var(--navy)" : "#fff", color: activo ? "#fff" : "var(--texto)" });
  const ctl = { padding: "6px 10px", border: "1px solid var(--borde)", borderRadius: 8, fontSize: 13, background: "#fff" };

  return (
    <div style={{ height: "100%", overflow: "auto", padding: "16px 20px" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Aceptación de rutas · Chile</h2>
        <span style={{ fontSize: 12, color: "var(--texto-suave)" }}>
          rutas ofrecidas por MELI y aceptadas, por SC y supervisor{fecha ? ` · rutas del ${fechaLarga(fecha)}` : ""}
        </span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--texto-tenue)" }}>
          {visto ? `visto ${visto.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })} · se actualiza cada 5 min` : ""}
        </span>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <button style={boton(vista === "vivo")} onClick={() => setVista("vivo")}>En vivo (cada 5 min)</button>
        <button style={boton(vista === "hito")} onClick={() => setVista("hito")}>Por hito</button>
        <select style={ctl} value={fecha || ""} onChange={(e) => setFecha(e.target.value)}>
          {fechas.map((f) => <option key={f} value={f}>Rutas del {fechaLarga(f)}</option>)}
        </select>
        {vista === "hito" && (
          <div style={{ display: "flex", gap: 4 }}>
            {HITOS.map((x) => {
              const hay = hitosDisp.includes(x);
              return (
                <button key={x} disabled={!hay} onClick={() => setHito(x)}
                  title={hay ? `Foto de las ${x}` : `Aún no hay foto de las ${x}`}
                  style={{ ...boton(hito === x), opacity: hay ? 1 : 0.4, cursor: hay ? "pointer" : "default" }}>
                  {x}{x === "20:30" ? " · corte" : ""}
                </button>
              );
            })}
          </div>
        )}
        <button style={{ ...ctl, cursor: "pointer" }} onClick={cargar}>Actualizar</button>
      </div>

      {error && <div style={{ color: "#791F1F", marginBottom: 10 }}>No se pudo leer la aceptación: {error}</div>}

      {(vista === "vivo" ? fotos : hitos) === null ? <div style={{ color: "var(--texto-suave)" }}>Cargando…</div> : <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <Kpi titulo="Rutas ofrecidas" valor={num(tot.t)} />
          <Kpi titulo="Aceptadas" valor={num(tot.a)} color="#13724f" />
          <Kpi titulo="No aceptadas" valor={num(tot.t - tot.a)} color={tot.t - tot.a ? "#a32d2d" : undefined} />
          <Kpi titulo="% aceptación" valor={fmt(pTot)} color={color(pTot)} />
          <Kpi titulo="SC bajo 80 %" valor={bajo} color={bajo ? "#a32d2d" : "#13724f"} />
          <Kpi titulo={vista === "vivo" ? "Última foto" : "Hito"} valor={vista === "vivo" ? (ultimaHora ? hora(ultimaHora) : "—") : (hito || "—")}
            nota={vista === "hito" && anterior ? `comparado con ${anterior}` : null} />
        </div>

        <TablaSC filas={filasVista} sup={sup}
          curvas={vista === "vivo" ? curvas : null}
          prev={vista === "hito" ? prevMap : null} etiquetaPrev={anterior} />

        <div style={{ fontSize: 11, color: "var(--texto-tenue)", marginTop: 8, lineHeight: 1.5 }}>
          % aceptación = aceptadas sobre ofrecidas. No aceptadas = pendientes + rechazadas + canceladas. Verde desde 95 %, naranjo desde 80 %.
          {vista === "vivo"
            ? " En vivo muestra la última foto de cada SC (cada 5 minutos) y la curva del % durante la tarde; la línea punteada es el 95 %."
            : " Los hitos son fotos fijas de las 14:00, 15:00, 17:30 y 20:30 (el corte de aceptación). La columna \"vs\" son las rutas aceptadas desde el hito anterior."}
          {" "}Supervisor y jefatura: los de los CECO con que salieron las rutas de cada SC en los últimos 30 días.
        </div>
      </>}
    </div>
  );
}
