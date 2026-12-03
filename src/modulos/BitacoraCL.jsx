import { useState, useEffect, useCallback, useRef } from "react";
import { sbCL } from "../shared/supabase.js";
import { useAuth } from "../shared/auth.jsx";
import { motivoLegible } from "../shared/constantes.js";

// ═══════════════════════════════════════════════════════════════════════════
//  BITÁCORA DEL DÍA · CHILE (3-dic-2026)
//
//  Como la bitácora de México: la analista revisa el día y, cuando terminaron
//  las rutas y las incidencias, aprieta "Cerrar y enviar". Con botón y no con
//  un cron, para no dejar fuera lo que pase tarde.
//
//  Datos: fn_bitacora_cl (una sola fuente para esta vista y para el PDF).
//  Envío: el botón deja el día 'pendiente' en bitacora_cierres_cl; el proceso
//  bitacora-cl del VPS de Chile arma el PDF, lo envía por Brevo y lo marca
//  'enviada'. Mientras se prueba, el correo llega solo a Camilo.
//  Ambulancias: fuera por ahora (se ordenan con la Bitácora del supervisor).
// ═══════════════════════════════════════════════════════════════════════════

const hoyCL = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
const num = (v) => Number(v || 0).toLocaleString("es-CL");
const pctNs = (e, c) => (Number(c) > 0 ? Math.round((1000 * Number(e)) / Number(c)) / 10 : null);
const fmtPct = (v) => (v == null ? "—" : `${v.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
const colorNs = (v) => (v == null ? "var(--texto-suave)" : v >= 98 ? "#13724f" : v >= 95 ? "#9a4d00" : "#a32d2d");

const FLOTA = {
  en_ruta: "En ruta", salio: "Salió", por_salir: "Con viaje · por salir", en_bodega: "Con viaje · en bodega",
  alerta_domicilio: "Alerta · en domicilio", alerta_gps: "Alerta · GPS", no_salida: "No salida",
  jefatura: "Asignada a jefatura", otra_operacion: "Otra operación",
};
const DETENCION = {
  sin_respaldo: "Sin respaldo", entrega_con_exceso: "Entrega con exceso",
  interrupcion_excedida: "Interrupción excedida", fuera_de_ruta: "Fuera de ruta",
};

function Bloque({ titulo, children, nota }) {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, padding: "12px 14px", marginBottom: 12 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4,
        color: "var(--navy)", marginBottom: 8 }}>{titulo}</div>
      {children}
      {nota && <div style={{ fontSize: 10.5, color: "var(--texto-tenue)", marginTop: 6 }}>{nota}</div>}
    </div>
  );
}

function Kpi({ titulo, valor, color }) {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--borde)", borderRadius: 10, padding: "10px 14px", minWidth: 130 }}>
      <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 600, color: color || "var(--texto)" }}>{valor}</div>
    </div>
  );
}

const th = { padding: "6px 9px", fontSize: 10.5, color: "var(--texto-suave)", textAlign: "left", fontWeight: 600,
  textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap" };
const td = { padding: "6px 9px", fontSize: 12.5, borderTop: "1px solid var(--borde)", verticalAlign: "top" };
const tdn = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

export default function BitacoraCL() {
  const { analista } = useAuth();
  const [fecha, setFecha] = useState(hoyCL());
  const [d, setD] = useState(null);
  const [cierre, setCierre] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const espera = useRef(null);

  const leerCierre = useCallback(async (f) => {
    const { data } = await sbCL.from("bitacora_cierres_cl")
      .select("fecha, estado, pedida_por, pedida_en, enviada_en, destinatarios, error").eq("fecha", f).maybeSingle();
    setCierre(data || null);
    return data;
  }, []);

  const cargar = useCallback(async (f) => {
    if (!sbCL) { setError("Faltan las variables de Chile en el despliegue."); return; }
    setError(""); setD(null);
    const [{ data, error }] = await Promise.all([sbCL.rpc("fn_bitacora_cl", { p_fecha: f }), leerCierre(f)]);
    if (error) { setError(error.message); return; }
    setD(data || {});
  }, [leerCierre]);

  useEffect(() => { cargar(fecha); }, [fecha, cargar]);
  useEffect(() => () => clearInterval(espera.current), []);

  // Mientras está pendiente o enviando, se revisa cada 5 s hasta que el VPS conteste.
  const esperar = (f) => {
    clearInterval(espera.current);
    let vueltas = 0;
    espera.current = setInterval(async () => {
      const c = await leerCierre(f);
      vueltas++;
      if (c && (c.estado === "enviada" || c.estado === "error")) {
        clearInterval(espera.current);
        setAviso(c.estado === "enviada"
          ? `📧 Enviada a ${(c.destinatarios || []).join(", ")}`
          : `No se pudo enviar: ${c.error || "error sin detalle"}`);
      } else if (vueltas >= 36) {
        clearInterval(espera.current);
        setAviso("El envío sigue pendiente: el proceso del VPS no respondió en 3 minutos.");
      }
    }, 5000);
  };

  async function cerrarYEnviar() {
    const accion = cierre?.estado === "enviada" ? "reenviar" : "cerrar y enviar";
    if (!window.confirm(`¿${accion.charAt(0).toUpperCase() + accion.slice(1)} la bitácora de Chile del ${fecha} por correo (PDF adjunto)?`)) return;
    setAviso("Enviando…");
    const { error } = await sbCL.from("bitacora_cierres_cl").upsert({
      fecha, estado: "pendiente", pedida_por: analista?.nombre || analista?.correo || "la torre",
      pedida_en: new Date().toISOString(), error: null,
    }, { onConflict: "fecha" });
    if (error) { setAviso(`No se pudo pedir el envío: ${error.message}`); return; }
    await leerCierre(fecha);
    esperar(fecha);
  }

  const ns = d?.ns || {};
  const g = ns.general || {};
  const nsG = pctNs(g.entregados, g.cargados);
  const motivos = d?.incidencias?.motivos || [];
  const incTotal = motivos.reduce((a, r) => a + Number(r.total || 0), 0);
  const incCerr = motivos.reduce((a, r) => a + Number(r.cerrados || 0), 0);
  const neg = d?.negocios || {};
  const riesgo = neg.riesgo || {};
  const det = d?.detenciones || {};
  const tipos = det.tipos || {};
  const flota = d?.flota || {};
  const enCurso = cierre && (cierre.estado === "pendiente" || cierre.estado === "enviando");

  // CECO agrupados por jefatura, con subtotal.
  const jefaturas = [];
  for (const c of ns.cecos || []) {
    let j = jefaturas.find((x) => x.jefe === c.jefe);
    if (!j) { j = { jefe: c.jefe, cecos: [], rutas: 0, cargados: 0, entregados: 0, fallidas: 0 }; jefaturas.push(j); }
    j.cecos.push(c);
    ["rutas", "cargados", "entregados", "fallidas"].forEach((k) => { j[k] += Number(c[k] || 0); });
  }

  return (
    <div style={{ height: "100%", overflow: "auto", padding: "16px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700 }}>Bitácora del día · Chile</div>
          <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>
            Nivel de servicio, incidencias, negocios cerrados, detenciones, flota y conductores. Al cerrar el día se envía en PDF.
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="date" value={fecha} max={hoyCL()} onChange={(e) => e.target.value && setFecha(e.target.value)}
            style={{ fontSize: 12, padding: "6px 9px", border: "1px solid var(--borde)", borderRadius: 7 }} />
          {fecha !== hoyCL() && <button onClick={() => setFecha(hoyCL())} style={{ fontSize: 12, padding: "6px 12px" }}>Hoy</button>}
          <button onClick={() => cargar(fecha)} style={{ fontSize: 12, padding: "6px 12px" }}>Actualizar</button>
          <button onClick={cerrarYEnviar} disabled={!d || enCurso}
            style={{ fontSize: 13, padding: "7px 14px", border: cierre?.estado === "enviada" ? "1px solid var(--borde)" : "none",
              background: cierre?.estado === "enviada" ? "#fff" : "var(--naranja)",
              color: cierre?.estado === "enviada" ? "var(--navy)" : "#fff", borderRadius: 8, cursor: "pointer", fontWeight: 600 }}>
            {enCurso ? "Enviando…" : cierre?.estado === "enviada" ? "📧 Reenviar" : "📧 Cerrar y enviar bitácora"}
          </button>
        </div>
      </div>

      {cierre && (
        <div style={{ fontSize: 12, marginBottom: 10, padding: "8px 12px", borderRadius: 8,
          background: cierre.estado === "enviada" ? "#e7f6ef" : cierre.estado === "error" ? "#fdecea" : "#fff4e5",
          color: cierre.estado === "enviada" ? "#13724f" : cierre.estado === "error" ? "#a32d2d" : "#9a4d00" }}>
          {cierre.estado === "enviada" && `Cerrada por ${cierre.pedida_por || "la torre"} · enviada ${new Date(cierre.enviada_en).toLocaleString("es-CL")} a ${(cierre.destinatarios || []).join(", ")}`}
          {cierre.estado === "error" && `El último envío falló: ${cierre.error || "sin detalle"}`}
          {enCurso && `Envío pedido por ${cierre.pedida_por || "la torre"} a las ${new Date(cierre.pedida_en).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}; esperando al VPS…`}
        </div>
      )}
      {aviso && !enCurso && <div style={{ fontSize: 12, marginBottom: 10, color: "var(--texto-suave)" }}>{aviso}</div>}
      {error && <div style={{ color: "#791F1F", marginBottom: 10 }}>No se pudo leer la bitácora: {error}</div>}
      {!d && !error && <div style={{ color: "var(--texto-suave)" }}>Cargando…</div>}

      {d && <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <Kpi titulo="Nivel de servicio" valor={fmtPct(nsG)} color={colorNs(nsG)} />
          <Kpi titulo="Rutas" valor={num(g.rutas)} />
          <Kpi titulo="Entregados / cargados" valor={`${num(g.entregados)} / ${num(g.cargados)}`} />
          <Kpi titulo="Fallidas" valor={num(g.fallidas)} color={g.fallidas ? "#a32d2d" : undefined} />
          <Kpi titulo="Incidencias" valor={`${num(incTotal)}`} />
          <Kpi titulo="Negocios cerrados" valor={num(neg.casos)} color="#9a4d00" />
        </div>

        <Bloque titulo="Nivel de servicio por jefatura y CECO"
          nota="Entregados sobre cargados. Sin troncales ni rutas vacías; cada ruta cuenta en el día en que empezó.">
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>CECO · supervisor</th><th style={{ ...th, textAlign: "right" }}>Rutas</th>
              <th style={{ ...th, textAlign: "right" }}>Entregados</th><th style={{ ...th, textAlign: "right" }}>Cargados</th>
              <th style={{ ...th, textAlign: "right" }}>Fallidas</th><th style={{ ...th, textAlign: "right" }}>NS</th>
            </tr></thead>
            <tbody>
              {jefaturas.map((j) => [
                <tr key={`j-${j.jefe}`} style={{ background: "#f3f5f9", fontWeight: 600 }}>
                  <td style={td}>{j.jefe}</td><td style={tdn}>{num(j.rutas)}</td><td style={tdn}>{num(j.entregados)}</td>
                  <td style={tdn}>{num(j.cargados)}</td><td style={tdn}>{num(j.fallidas)}</td>
                  <td style={{ ...tdn, color: colorNs(pctNs(j.entregados, j.cargados)) }}>{fmtPct(pctNs(j.entregados, j.cargados))}</td>
                </tr>,
                ...j.cecos.map((c) => {
                  const v = pctNs(c.entregados, c.cargados);
                  return (
                    <tr key={`${j.jefe}-${c.ceco}`}>
                      <td style={td}>{c.ceco}<div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{c.supervisor || "sin supervisor"}</div></td>
                      <td style={tdn}>{num(c.rutas)}</td><td style={tdn}>{num(c.entregados)}</td><td style={tdn}>{num(c.cargados)}</td>
                      <td style={{ ...tdn, color: c.fallidas ? "#a32d2d" : undefined }}>{num(c.fallidas)}</td>
                      <td style={{ ...tdn, fontWeight: 600, color: colorNs(v) }}>{fmtPct(v)}</td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          </table>
        </Bloque>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 12 }}>
          <Bloque titulo={`Incidencias del día · ${num(incTotal)} (${num(incCerr)} cerradas)`}>
            {motivos.length === 0 ? <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>Sin incidencias.</div> : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
                {motivos.map((m) => (
                  <tr key={m.motivo_id}>
                    <td style={td}>{motivoLegible(m.motivo_id)}</td>
                    <td style={tdn}>{num(m.total)}</td>
                    <td style={{ ...tdn, color: "var(--texto-tenue)" }}>{incTotal ? Math.round((100 * m.total) / incTotal) : 0} %</td>
                    <td style={{ ...tdn, color: "var(--texto-tenue)" }}>{num(m.cerrados)} cerradas</td>
                  </tr>
                ))}
              </tbody></table>
            )}
            {(d.incidencias?.centros || []).length > 0 && (
              <div style={{ fontSize: 11.5, color: "var(--texto-suave)", marginTop: 8 }}>
                Por centro: {d.incidencias.centros.map((c) => `${c.sc} ${c.total}`).join(" · ")}
              </div>
            )}
          </Bloque>

          <Bloque titulo={`Negocios cerrados · ${num(neg.casos)} casos`}
            nota={`${num(neg.en_locales_repetidos)} en locales que ya habían estado cerrados (60 días). Hoy en riesgo: ${num(riesgo.not_delivered)} fallidos, ${num(riesgo.delivered)} entregados, ${num(riesgo.pending)} pendientes.`}>
            {(neg.locales || []).length === 0 ? <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>Sin casos.</div> : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
                {neg.locales.map((l, i) => (
                  <tr key={i}>
                    <td style={td}>
                      <div style={{ fontWeight: 500 }}>{l.nombre}</div>
                      <div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{l.direccion}{l.comuna ? `, ${l.comuna}` : ""} · {l.sc} · {l.horas}</div>
                    </td>
                    <td style={{ ...tdn, whiteSpace: "nowrap", color: l.veces >= 3 ? "#a32d2d" : l.veces === 2 ? "#9a4d00" : undefined }}>
                      {l.veces} en 60 d{l.casos_dia > 1 ? ` · ${l.casos_dia} hoy` : ""}
                    </td>
                  </tr>
                ))}
              </tbody></table>
            )}
          </Bloque>

          <Bloque titulo="Detenciones no autorizadas" nota="Clasificación de Cuidado de Activo (Geotab). Solo flota de MELI.">
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {Object.entries(DETENCION).map(([k, t]) => (
                <span key={k} style={{ fontSize: 11.5, padding: "3px 9px", borderRadius: 999, background: "#f3f5f9" }}>
                  {t}: <b>{num(tipos[k])}</b>
                </span>
              ))}
            </div>
            {(det.jefaturas || []).map((j) => (
              <div key={j.jefe} style={{ fontSize: 12, padding: "3px 0" }}>
                {j.jefe}: <b>{num(j.total)}</b>{j.sin_respaldo ? <span style={{ color: "#a32d2d" }}> · {j.sin_respaldo} sin respaldo</span> : null}
              </div>
            ))}
          </Bloque>

          <Bloque titulo="Flota propia" nota="Estado de flota de Cuidado de Activo, solo MELI.">
            {Object.keys(flota).length === 0 ? <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>Sin datos.</div> : (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {Object.entries(flota).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                  <span key={k} style={{ fontSize: 11.5, padding: "3px 9px", borderRadius: 999,
                    background: k === "no_salida" || k.startsWith("alerta") ? "#fdecea" : "#f3f5f9" }}>
                    {FLOTA[k] || k}: <b>{num(n)}</b>
                  </span>
                ))}
              </div>
            )}
          </Bloque>
        </div>

        <Bloque titulo="Conductores con más fallidas del día">
          {(d.conductores || []).length === 0 ? <div style={{ fontSize: 12, color: "var(--texto-suave)" }}>Sin fallidas.</div> : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>Conductor</th><th style={th}>CECO · jefatura</th>
                <th style={{ ...th, textAlign: "right" }}>Rutas</th><th style={{ ...th, textAlign: "right" }}>Paquetes</th>
                <th style={{ ...th, textAlign: "right" }}>Fallidas</th><th style={{ ...th, textAlign: "right" }}>%</th>
              </tr></thead>
              <tbody>
                {d.conductores.map((c) => (
                  <tr key={c.conductor}>
                    <td style={td}>{c.conductor}</td>
                    <td style={td}>{c.ceco}<div style={{ fontSize: 10.5, color: "var(--texto-tenue)" }}>{c.jefe}</div></td>
                    <td style={tdn}>{num(c.rutas)}</td><td style={tdn}>{num(c.paquetes)}</td>
                    <td style={{ ...tdn, fontWeight: 600, color: "#a32d2d" }}>{num(c.fallidas)}</td>
                    <td style={tdn}>{c.paquetes ? Math.round((100 * c.fallidas) / c.paquetes) : 0} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Bloque>

        {(d.eventos || []).length > 0 && (
          <Bloque titulo="Eventos operativos">
            {d.eventos.map((e, i) => (
              <div key={i} style={{ fontSize: 12.5, padding: "3px 0" }}>
                {e.hora_desde != null ? `${e.hora_desde}:00 · ` : ""}{(e.facility_ids || []).join(", ")} · {e.descripcion}
              </div>
            ))}
          </Bloque>
        )}
      </>}
    </div>
  );
}
