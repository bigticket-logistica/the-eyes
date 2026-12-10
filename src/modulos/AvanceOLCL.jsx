import { useState, useEffect, useMemo, useCallback } from "react";
import { sbCL } from "../shared/supabase.js";

// ═══════════════════════════════════════════════════════════════════════════
//  AVANCE · OPERADOR LOGÍSTICO · CHILE (10-dic-2026)
//
//  Las rutas de los clientes del canal Operador Logístico (Canontex, Hypnos…),
//  que no son de MELI y viven en DispatchTrack. Se muestra dentro de la pestaña
//  Avance con el selector "MELI · Operador logístico".
//
//  Lee fn_torre_avance_ol_cl (de vw_avance_dt_ruta del Brain, cada 5 min con
//  canon-maestro-cl en el VPS de Chile) y, al abrir una ruta, sus guías con
//  fn_torre_guias_ol_cl. CECO, supervisor y jefe salen de la patente en el
//  maestro. Solo lectura.
//    % gestionado  = guías ya resueltas (entregadas o no) sobre el total
//    % efectividad = entregadas sobre gestionadas (el equivalente al NS)
// ═══════════════════════════════════════════════════════════════════════════

const hoyCL = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const ayerCL = () => new Date(Date.now() - 864e5).toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const n = (v) => Number(v || 0);
const pctTxt = (v) => (v == null ? "—" : `${Math.round(n(v))}%`);
const colorEf = (v) => (v == null ? "var(--texto-suave)" : n(v) >= 95 ? "#13724f" : n(v) >= 85 ? "#9a4d00" : "#a32d2d");
const hace = (s) => {
  if (!s) return "—";
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h`;
};
const ESTADO = {
  delivered:     { t: "Entregada",    fondo: "#e7f6ef", color: "#13724f" },
  on_route:      { t: "En ruta",      fondo: "#eef2f8", color: "#1f3a68" },
  not_delivered: { t: "No entregada", fondo: "#fdecea", color: "#a32d2d" },
};

function Barra({ pct }) {
  const p = Math.max(0, Math.min(100, Math.round(n(pct))));
  const color = p >= 100 ? "#1D9E75" : p >= 50 ? "var(--navy)" : "#C25A08";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 110 }}>
      <div style={{ flex: 1, height: 6, background: "#e8edf3", borderRadius: 999, overflow: "hidden" }}>
        <div style={{ width: `${p}%`, height: "100%", background: color, borderRadius: 999 }} />
      </div>
      <span style={{ fontSize: 11, fontVariantNumeric: "tabular-nums", minWidth: 32, textAlign: "right" }}>{p}%</span>
    </div>
  );
}

function Kpi({ titulo, valor, color }) {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, padding: "9px 14px", minWidth: 110 }}>
      <div style={{ fontSize: 10.5, color: "var(--texto-suave)" }}>{titulo}</div>
      <div style={{ fontSize: 21, fontWeight: 600, color: color || "inherit", fontVariantNumeric: "tabular-nums" }}>{valor}</div>
    </div>
  );
}

// Guías de una ruta, al abrirla.
function Guias({ fecha, idRuta }) {
  const [g, setG] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let vivo = true;
    sbCL.rpc("fn_torre_guias_ol_cl", { p_fecha: fecha, p_id_ruta: String(idRuta) }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setError(error.message); else setG(data || []);
    });
    return () => { vivo = false; };
  }, [fecha, idRuta]);
  const td = { padding: "5px 8px", fontSize: 11.5, borderTop: "1px solid var(--borde)", verticalAlign: "top" };
  if (error) return <div style={{ padding: 10, color: "#791F1F", fontSize: 12 }}>No se pudieron leer las guías: {error}</div>;
  if (!g) return <div style={{ padding: 10, color: "var(--texto-suave)", fontSize: 12 }}>Cargando guías…</div>;
  if (!g.length) return <div style={{ padding: 10, color: "var(--texto-suave)", fontSize: 12 }}>Sin guías.</div>;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", background: "var(--fondo, #f7f8fa)" }}>
      <thead><tr style={{ textAlign: "left", color: "var(--texto-suave)", fontSize: 10 }}>
        {["Folio", "Cliente", "Estado", "Dirección", "Cargados"].map((h) => <th key={h} style={{ padding: "5px 8px" }}>{h}</th>)}
      </tr></thead>
      <tbody>
        {g.map((x) => {
          const e = ESTADO[x.estado] || { t: x.estado, fondo: "#f1f2f4", color: "#475569" };
          return (
            <tr key={x.folio}>
              <td style={{ ...td, fontVariantNumeric: "tabular-nums" }}>{x.folio}</td>
              <td style={td}>{x.cliente}</td>
              <td style={td}>
                <span style={{ background: e.fondo, color: e.color, fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 999 }}>{e.t}</span>
                {x.subestado && <div style={{ fontSize: 10, color: "var(--texto-tenue)", marginTop: 2 }}>{x.subestado}</div>}
              </td>
              <td style={td}>{x.direccion}{x.comuna ? `, ${x.comuna}` : ""}</td>
              <td style={{ ...td, textAlign: "right" }}>
                {x.entregados_api != null ? `${n(x.entregados_api)}/` : ""}{n(x.cargados)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function AvanceOLCL() {
  const [fecha, setFecha] = useState(hoyCL());
  const [rutas, setRutas] = useState(null);
  const [error, setError] = useState("");
  const [visto, setVisto] = useState(null);
  const [cliente, setCliente] = useState("");
  const [busca, setBusca] = useState("");
  const [abierta, setAbierta] = useState(null);

  const cargar = useCallback(async () => {
    if (!sbCL) { setError("Faltan las variables de Chile en el despliegue."); return; }
    // Por función y no por la vista: la vista de origen revisa permisos con anon.
    const { data, error } = await sbCL.rpc("fn_torre_avance_ol_cl", { p_fecha: fecha });
    if (error) { setError(error.message); return; }
    setError(""); setRutas(data || []); setVisto(new Date());
  }, [fecha]);

  useEffect(() => {
    setRutas(null);
    cargar();
    // DispatchTrack se sincroniza cada 5 minutos; releer cada minuto basta.
    const t = setInterval(() => { if (!document.hidden) cargar(); }, 60000);
    return () => clearInterval(t);
  }, [cargar]);

  const clientes = useMemo(() => [...new Set((rutas || []).flatMap((r) =>
    String(r.clientes || "").split(",").map((c) => c.trim()).filter(Boolean)))].sort(), [rutas]);

  const visibles = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (rutas || []).filter((r) => (!cliente || String(r.clientes || "").includes(cliente))
      && (!q || [r.id_ruta, r.patente, r.conductor].some((v) => String(v || "").toLowerCase().includes(q))));
  }, [rutas, cliente, busca]);

  const tot = useMemo(() => {
    const s = (k) => visibles.reduce((a, r) => a + n(r[k]), 0);
    const guias = s("guias"), ent = s("entregadas"), no = s("no_entregadas"), gest = ent + no;
    return { rutas: visibles.length, guias, ent, no, enRuta: s("en_ruta"),
      gestionado: guias ? (100 * gest) / guias : 0, efectividad: gest ? (100 * ent) / gest : null,
      terminadas: visibles.filter((r) => n(r.pct_gestionado) >= 100).length };
  }, [visibles]);

  const th = { padding: "6px 10px", fontWeight: 600 };
  const td = { padding: "7px 10px", borderTop: "1px solid var(--borde)", verticalAlign: "top" };
  const num = { textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const ctl = { fontSize: 12.5, padding: "5px 9px", borderRadius: 7, border: "1px solid var(--borde)", background: "#fff" };
  const ultima = (rutas || []).map((r) => r.actualizado).filter(Boolean).sort().pop();

  if (error) return <div style={{ padding: 20, color: "#791F1F", fontSize: 13 }}>No se pudo leer el avance del operador logístico: {error}</div>;
  if (rutas === null) return <div style={{ padding: 20, color: "var(--texto-suave)", fontSize: 13 }}>Cargando…</div>;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 15 }}>Avance de rutas · Operador logístico</strong>
        <span style={{ fontSize: 11.5, color: "var(--texto-suave)" }}>rutas de DispatchTrack, cada 5 min</span>
        <span style={{ marginLeft: "auto", fontSize: 11, color: "var(--texto-tenue)" }}>
          {ultima ? `DispatchTrack ${hace(ultima)}` : ""}{visto ? ` · visto ${visto.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}` : ""}
        </span>
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Kpi titulo="Rutas" valor={tot.rutas} />
        <Kpi titulo="Terminadas" valor={tot.terminadas} color="#1D9E75" />
        <Kpi titulo="Gestionado" valor={pctTxt(tot.gestionado)} />
        <Kpi titulo="Guías" valor={tot.guias} />
        <Kpi titulo="Entregadas" valor={tot.ent} color="#1D9E75" />
        <Kpi titulo="En ruta" valor={tot.enRuta} />
        <Kpi titulo="No entregadas" valor={tot.no} color={tot.no ? "#a32d2d" : undefined} />
        <Kpi titulo="Efectividad" valor={pctTxt(tot.efectividad)} color={colorEf(tot.efectividad)} />
      </div>

      <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
        <select style={ctl} value={fecha} onChange={(e) => setFecha(e.target.value)}>
          <option value={hoyCL()}>Hoy</option>
          <option value={ayerCL()}>Ayer</option>
        </select>
        <select style={ctl} value={cliente} onChange={(e) => setCliente(e.target.value)}>
          <option value="">Todos los clientes</option>
          {clientes.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input style={{ ...ctl, minWidth: 190 }} value={busca} onChange={(e) => setBusca(e.target.value)}
          placeholder="Ruta, conductor o patente" />
      </div>

      {visibles.length === 0 ? (
        <div style={{ padding: 24, textAlign: "center", color: "var(--texto-suave)", fontSize: 13,
          background: "#fff", border: "1px solid var(--borde)", borderRadius: 10 }}>
          {rutas.length ? "Ninguna ruta con este filtro." : "Todavía no hay rutas del operador logístico en esta fecha."}
        </div>
      ) : (
        <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 900 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "var(--texto-suave)", fontSize: 10.5, textTransform: "uppercase",
                letterSpacing: 0.3, background: "var(--fondo, #f7f8fa)" }}>
                <th style={{ ...th, width: 20 }}></th>
                <th style={th}>Ruta · cliente</th>
                <th style={th}>Conductor · patente</th>
                <th style={th}>CECO · supervisor</th>
                <th style={th}>Gestionado</th>
                <th style={{ ...th, ...num }}>Entreg.</th>
                <th style={{ ...th, ...num }}>En ruta</th>
                <th style={{ ...th, ...num }}>No entreg.</th>
                <th style={{ ...th, ...num }}>Efectividad</th>
                <th style={{ ...th, ...num }}>Dato</th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((r) => {
                const abiertaEsta = abierta === r.id_ruta;
                return [
                  <tr key={r.id_ruta} onClick={() => setAbierta(abiertaEsta ? null : r.id_ruta)}
                    style={{ cursor: "pointer", background: abiertaEsta ? "#eef2f8" : undefined }}>
                    <td style={{ ...td, color: "var(--texto-tenue)", fontSize: 10 }}>{abiertaEsta ? "▾" : "▸"}</td>
                    <td style={td}>
                      <div style={{ fontVariantNumeric: "tabular-nums" }}>{r.id_ruta}</div>
                      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{r.clientes || "—"}</div>
                    </td>
                    <td style={td}>
                      <div>{r.conductor || "—"}</div>
                      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{r.patente || ""}</div>
                    </td>
                    <td style={td}>
                      <div>{r.ceco || <span style={{ color: "var(--texto-tenue)" }}>sin CECO</span>}</div>
                      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>
                        {r.supervisor || "sin supervisor"}{r.jefe ? ` · ${r.jefe}` : ""}
                      </div>
                    </td>
                    <td style={td}>
                      <Barra pct={r.pct_gestionado} />
                      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{n(r.entregadas) + n(r.no_entregadas)} de {n(r.guias)} guías</div>
                    </td>
                    <td style={{ ...td, ...num, color: "#13724f" }}>{n(r.entregadas)}</td>
                    <td style={{ ...td, ...num }}>{n(r.en_ruta)}</td>
                    <td style={{ ...td, ...num, color: n(r.no_entregadas) ? "#a32d2d" : "var(--texto-tenue)", fontWeight: 600 }}>{n(r.no_entregadas)}</td>
                    <td style={{ ...td, ...num, fontWeight: 600, color: colorEf(r.pct_efectividad) }}>{pctTxt(r.pct_efectividad)}</td>
                    <td style={{ ...td, ...num, fontSize: 11, color: "var(--texto-tenue)", whiteSpace: "nowrap" }}>{hace(r.actualizado)}</td>
                  </tr>,
                  abiertaEsta && (
                    <tr key={`${r.id_ruta}-guias`}>
                      <td colSpan={10} style={{ padding: 0, borderTop: "1px solid var(--borde)" }}>
                        <Guias fecha={fecha} idRuta={r.id_ruta} />
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ fontSize: 11, color: "var(--texto-tenue)", marginTop: 8 }}>
        Ordenadas de la más atrasada a la más avanzada. Gestionado: guías entregadas o no entregadas sobre el total.
        Efectividad: entregadas sobre gestionadas (equivale al nivel de servicio). Clic en una ruta para ver sus guías.
      </div>
    </div>
  );
}
