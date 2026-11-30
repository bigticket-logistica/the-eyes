import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { sb } from "./supabase.js";
import { useAuth } from "./auth.jsx";
import { usePais } from "./pais.jsx";
import { sonarAlerta, cargarPreferencias } from "./sonidos.js";

// Contexto global de alertas de mensajes entrantes.
// Escucha Realtime sobre crm_inc_mensajes y expone:
//  - noLeidos: total de entrantes sin atender (para el badge)
//  - toasts: avisos efímeros en pantalla
//  - marcarVistos(): resetea el contador (al entrar a Consultas)
const AlertasCtx = createContext(null);

// SONIDO DE AVISO: vive en shared/sonidos.js desde el 26-nov-2026, con el
// mantenedor de sonidos por analista. Aquí solo se dice qué alerta sonó; si
// suena, con qué sonido y a qué volumen lo decide la preferencia del analista
// y el país de la ventana abierta.

export function AlertasProvider({ children }) {
  const { analista } = useAuth();
  const [noLeidos, setNoLeidos] = useState(0);
  const [correosNoLeidos, setCorreosNoLeidos] = useState(0);
  const [toasts, setToasts] = useState([]);
  // Suena lo de la ventana abierta. Todas las alarmas de este archivo son de
  // México —mensajes, correos y asignaciones de la base de México—, así que con
  // Chile elegido se callan. Hay analistas que cubren los dos países y cambian
  // de uno a otro: el que está mirando es el que lo llama. Por referencia, para
  // que cambiar el selector no desarme los canales en vivo.
  const { pais } = usePais();
  const paisRef = useRef(pais);
  paisRef.current = pais;

  // Las preferencias de sonido son de cada analista: se recargan al entrar.
  useEffect(() => { if (analista?.id) cargarPreferencias(); }, [analista?.id]);

  const quitarToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const marcarVistos = useCallback(() => setNoLeidos(0), []);

  // contador de correos entrantes sin leer (badge de la pestaña Correos)
  const cargarCorreos = useCallback(async () => {
    try {
      const { count } = await sb.from("crm_inc_correos")
        .select("id", { count: "exact", head: true })
        .eq("direccion", "entrante").eq("leido", false);
      setCorreosNoLeidos(count || 0);
    } catch { /* ignorar */ }
  }, []);
  useEffect(() => { cargarCorreos(); }, [cargarCorreos]);

  // Realtime: correo entrante nuevo → badge + toast + sonido
  useEffect(() => {
    const canal = sb.channel("alertas-correos")
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "crm_inc_correos", filter: "direccion=eq.entrante" },
        (payload) => {
          const c = payload.new || {};
          cargarCorreos();
          const id = "co-" + c.id + "-" + Date.now();
          const quien = c.nombre_de || c.remitente || "un cliente";
          if (paisRef.current === "MX") setToasts((prev) => [...prev, {
            id, titulo: "✉️ Correo nuevo",
            texto: `${quien}: ${String(c.asunto || "(sin asunto)").slice(0, 70)}`,
          }].slice(-4));
          sonarAlerta("MX", "correo", paisRef.current);
          setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 8000);
        })
      .on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "crm_inc_correos" },
        () => cargarCorreos())
      .subscribe();
    return () => { sb.removeChannel(canal); };
  }, [cargarCorreos]);

  // contador inicial de entrantes sin caso (consultas pendientes)
  const cargarContador = useCallback(async () => {
    try {
      const { count } = await sb.from("crm_inc_conversaciones")
        .select("id", { count: "exact", head: true })
        .gt("no_leidos", 0);
      setNoLeidos(count || 0);
    } catch { /* ignorar */ }
  }, []);

  useEffect(() => { cargarContador(); }, [cargarContador]);

  // Realtime: cada mensaje entrante nuevo dispara badge + toast + sonido
  useEffect(() => {
    const canal = sb.channel("alertas-mensajes")
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "crm_inc_mensajes", filter: "direccion=eq.entrante" },
        (payload) => {
          const m = payload.new;
          setNoLeidos((n) => n + 1);
          const id = m.id || Math.random().toString(36);
          const texto = m.texto ? (m.texto.length > 60 ? m.texto.slice(0, 60) + "…" : m.texto) : "[adjunto]";
          if (paisRef.current === "MX") setToasts((prev) => [...prev, { id, titulo: "Nuevo mensaje de conductor", texto }].slice(-4));  // máx 4 a la vez
          // Lo más importante que puede pasar: es alguien en la calle esperando.
          sonarAlerta("MX", "mensaje", paisRef.current);
          // auto-desvanecer a los 6s
          setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6000);
        })
      .subscribe();
    return () => { sb.removeChannel(canal); };
  }, []);

  // Realtime: aviso en vivo cuando OTRO analista (o Biggy) toma o recibe un
  // ticket. Fuente: crm_inc_asignaciones — cada toma/traspaso es un INSERT,
  // así el toast salta en el momento exacto, sin inferir transiciones.
  const nombresRef = useRef({});
  useEffect(() => {
    let vivo = true;
    sb.from("crm_analistas").select("id, nombre").then(({ data }) => {
      if (vivo) nombresRef.current = Object.fromEntries((data || []).map((a) => [a.id, a.nombre]));
    });

    const canal = sb.channel("alertas-asignaciones")
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "crm_inc_asignaciones" },
        (payload) => {
          const a = payload.new;
          if (analista?.id && a.analista_id === analista.id) return;  // mis tomas no me avisan
          const nombre = nombresRef.current[a.analista_id] || "Un analista";
          const cod = Number(a.case_id) >= 900000000
            ? "BT-" + String(Number(a.case_id) - 900000000).padStart(8, "0")
            : "#" + a.case_id;
          const id = "as-" + a.id + "-" + Date.now();
          if (paisRef.current === "MX") setToasts((prev) => [...prev, {
            id, titulo: "🎫 Ticket tomado",
            texto: `${nombre} tomó el ticket ${cod}`,
          }].slice(-4));
          // Informativo, no urgente: por defecto en "Suave".
          sonarAlerta("MX", "ticket", paisRef.current);
          setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6000);
        })
      .subscribe();
    return () => { vivo = false; sb.removeChannel(canal); };
  }, [analista?.id]);

  return (
    <AlertasCtx.Provider value={{ noLeidos, correosNoLeidos, toasts, marcarVistos, quitarToast }}>
      {children}
    </AlertasCtx.Provider>
  );
}

export function useAlertas() {
  const ctx = useContext(AlertasCtx);
  if (!ctx) throw new Error("useAlertas fuera de AlertasProvider");
  return ctx;
}

// Componente visual de los toasts (esquina inferior derecha)
export function ContenedorToasts() {
  const { toasts, quitarToast } = useAlertas();
  // Chile ve Chile, México ve México. Estos avisos son todos de México: con
  // Chile elegido no se crean, y si había alguno en pantalla al cambiar de
  // país, se esconde al instante. Los mensajes no se pierden: siguen en
  // Consultas y Correos con su contador.
  const { pais } = usePais();
  if (pais !== "MX" || !toasts.length) return null;
  return (
    <div style={{ position: "fixed", right: 18, bottom: 18, display: "flex", flexDirection: "column",
      gap: 8, zIndex: 9999, maxWidth: 320 }}>
      {toasts.map((t) => (
        <div key={t.id} onClick={() => quitarToast(t.id)}
          style={{ background: "var(--navy)", color: "#fff", borderRadius: 10, padding: "10px 14px",
            boxShadow: "0 4px 16px rgba(0,0,0,0.18)", cursor: "pointer", fontSize: 13,
            display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontWeight: 600, fontSize: 12 }}>{t.titulo || "Nuevo mensaje de conductor"}</span>
          <span style={{ opacity: 0.85 }}>{t.texto}</span>
        </div>
      ))}
    </div>
  );
}
