import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { sbCL } from "../shared/supabase.js";
import { usePais } from "../shared/pais.jsx";
import { sonarAlerta } from "../shared/sonidos.js";
import { motivoLegible } from "../shared/constantes.js";

// ═══════════════════════════════════════════════════════════════════════════
// AVISOS DE CHILE (26-nov-2026) · paso 2 del mantenedor de sonidos
//
// Vigía en segundo plano que corre SOLO con Chile elegido en el selector (Chile
// ve Chile, México ve México) y revisa cada 2 minutos tres cosas:
//   · incidencia  — un caso nuevo en inc_casos_cl
//   · detencion   — una detención "sin respaldo" nueva en vw_torre_detenciones_cl
//   · ruta        — una ruta que pasa a "demorada" o "detenida" (alertas de MELI
//                   en vw_torre_avance_cl)
// Cada una suena con lo que el analista eligió en "Mis sonidos" y deja un aviso
// abajo a la derecha que lleva a su pestaña.
//
// Al entrar a Chile, la primera lectura de cada tipo solo toma nota de lo que ya
// existe, sin sonar: si no, al abrir la torre sonaría todo lo acumulado del día.
// Lo ya avisado no vuelve a sonar aunque desaparezca y reaparezca (una
// "sin respaldo" puede pasar a entrega y volver).
//
// Polling y no Realtime: la torre lee Chile con la clave anon, y la frecuencia
// de los datos es de 5 min (rutas) a 1 hora (Geotab). Cada 2 min basta.
// ═══════════════════════════════════════════════════════════════════════════

const CADA_MS = 2 * 60 * 1000;
const VIDA_MS = 10000;

const hoyCL = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" });

// Cada tipo: cómo leer, cómo identificar cada cosa y cómo contarla en el aviso.
const TIPOS = [
  {
    alerta: "incidencia", ruta: "/incidencias", icono: "⚠️",
    leer: async () => {
      const { data, error } = await sbCL.from("inc_casos_cl")
        .select("case_id, motivo_id, route_code, sc")
        .gte("fecha_caso", hoyCL()).order("case_id", { ascending: false }).limit(1000);
      if (error) throw error;
      return (data || []).map((c) => ({ id: String(c.case_id), c }));
    },
    titulo: (n) => n === 1 ? "Incidencia nueva" : `${n} incidencias nuevas`,
    texto: ([x]) => `${motivoLegible(x.c.motivo_id)}${x.c.route_code ? ` · ruta ${x.c.route_code}` : ""}${x.c.sc ? ` · ${x.c.sc}` : ""}`,
  },
  {
    alerta: "detencion", ruta: "/detenciones", icono: "🛑",
    leer: async () => {
      const { data, error } = await sbCL.from("vw_torre_detenciones_cl")
        .select("id, conductor, patente, minutos, ceco")
        .eq("fecha", hoyCL()).eq("clasificacion", "sin_respaldo").limit(1000);
      if (error) throw error;
      return (data || []).map((d) => ({ id: String(d.id), d }));
    },
    titulo: (n) => n === 1 ? "Detención sin respaldo" : `${n} detenciones sin respaldo`,
    texto: ([x]) => `${x.d.conductor || x.d.patente} · ${x.d.minutos} min en la calle${x.d.ceco ? ` · ${x.d.ceco}` : ""}`,
  },
  {
    alerta: "ruta", ruta: "/", icono: "🚚",
    leer: async () => {
      const { data, error } = await sbCL.from("vw_torre_avance_cl")
        .select("id_ruta, driver_name, ceco, alerta_ruta_demorada, alerta_inactividad_vehiculo")
        .or("alerta_ruta_demorada.eq.true,alerta_inactividad_vehiculo.eq.true").limit(1000);
      if (error) throw error;
      const out = [];
      for (const r of data || []) {
        if (r.alerta_ruta_demorada) out.push({ id: `${r.id_ruta}|demorada`, r, que: "demorada" });
        if (r.alerta_inactividad_vehiculo) out.push({ id: `${r.id_ruta}|detenida`, r, que: "detenida" });
      }
      return out;
    },
    titulo: (n) => n === 1 ? "Ruta con alerta" : `${n} rutas con alerta`,
    texto: ([x]) => `Ruta ${x.r.id_ruta} ${x.que}${x.r.driver_name ? ` · ${x.r.driver_name}` : ""}${x.r.ceco ? ` · ${x.r.ceco}` : ""}`,
  },
];

export default function AvisosChile() {
  const { pais } = usePais();
  const paisRef = useRef(pais);
  paisRef.current = pais;
  const navegar = useNavigate();
  const [avisos, setAvisos] = useState([]);
  // Por tipo: ids ya vistos (null = todavía sin primera lectura).
  const vistos = useRef({});

  useEffect(() => {
    if (pais !== "CL" || !sbCL) return;
    // Al entrar a Chile se parte de cero: la primera lectura solo toma nota.
    vistos.current = {};
    let vivo = true;

    const revisar = async () => {
      for (const t of TIPOS) {
        try {
          const filas = await t.leer();
          if (!vivo || paisRef.current !== "CL") return;
          const prev = vistos.current[t.alerta];
          const set = prev || new Set();
          const nuevas = prev ? filas.filter((f) => !set.has(f.id)) : [];
          filas.forEach((f) => set.add(f.id));
          vistos.current[t.alerta] = set;
          if (nuevas.length) {
            sonarAlerta("CL", t.alerta, paisRef.current);
            const aviso = { id: `${t.alerta}-${Date.now()}`, ruta: t.ruta, icono: t.icono,
              titulo: t.titulo(nuevas.length), texto: t.texto(nuevas) };
            setAvisos((p) => [...p.slice(-3), aviso]);
            setTimeout(() => setAvisos((p) => p.filter((a) => a.id !== aviso.id)), VIDA_MS);
          }
        } catch (e) {
          // Un tipo que falla no calla a los otros; se reintenta en la próxima vuelta.
          console.warn(`Avisos Chile (${t.alerta}):`, e?.message || e);
        }
      }
    };

    revisar();
    const iv = setInterval(revisar, CADA_MS);
    return () => { vivo = false; clearInterval(iv); };
  }, [pais]);

  // Con México elegido no se muestra nada de Chile.
  if (pais !== "CL" || !avisos.length) return null;

  return (
    <div style={{ position: "fixed", right: 18, bottom: 18, display: "flex", flexDirection: "column",
      gap: 8, zIndex: 9999, maxWidth: 340 }}>
      {avisos.map((a) => (
        <div key={a.id}
          onClick={() => { navegar(a.ruta); setAvisos((p) => p.filter((x) => x.id !== a.id)); }}
          style={{ background: "var(--navy)", color: "#fff", borderRadius: 10, padding: "10px 14px",
            borderLeft: "4px solid #d52b1e", boxShadow: "0 6px 22px rgba(0,0,0,.25)", cursor: "pointer",
            display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontWeight: 600, fontSize: 12 }}>{a.icono} {a.titulo} · Chile</span>
          <span style={{ fontSize: 12.5, opacity: 0.88 }}>{a.texto}</span>
        </div>
      ))}
    </div>
  );
}
