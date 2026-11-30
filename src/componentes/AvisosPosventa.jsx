import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { sb } from "../shared/supabase.js";
import { sonarAlerta } from "../shared/sonidos.js";
import { usePais } from "../shared/pais.jsx";

// ═══════════════════════════════════════════════════════════════════════════
// AVISOS DEL CANAL DE POSVENTA
//
// Aparecen abajo a la IZQUIERDA, con un sonido distinto al de la torre. Los dos
// canales atienden cosas que no se parecen: la torre es un conductor en ruta
// con un problema ahora, Posventa es un reclamo de una entrega de hace dos
// días. Que suenen igual obliga a mirar la pantalla para saber cuál es urgente.
//
// El sonido es la alerta "Mensaje de Posventa" del mantenedor de sonidos
// (shared/sonidos.js): por defecto, dos notas descendentes, distintas al ding de
// la torre. Cada analista la puede cambiar, bajar o apagar por separado.
// ═══════════════════════════════════════════════════════════════════════════

const VIDA_MS = 12000;   // más que el de la torre: acá no hay que reaccionar ya

export default function AvisosPosventa() {
  const [avisos, setAvisos] = useState([]);
  const navegar = useNavigate();
  // Los PNR de este aviso son de México: con Chile elegido no suenan. Suena lo
  // de la ventana abierta.
  const { pais } = usePais();
  const paisRef = useRef(pais);
  paisRef.current = pais;

  useEffect(() => {
    const canal = sb.channel("pnr-avisos-globales")
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "pnr_mensajes_mx" },
        async (payload) => {
          const m = payload.new;
          if (!m || m.direccion !== "entrante") return;

          // El nombre no viene en el mensaje. Una consulta chica por aviso es
          // barata: son unos pocos mensajes por hora.
          let quien = m.telefono;
          try {
            const { data } = await sb.from("pnr_conversaciones_mx")
              .select("conductor").eq("id", m.conversacion_id).maybeSingle();
            if (data && data.conductor) quien = data.conductor;
          } catch { /* se queda el teléfono */ }

          const resumen = m.texto
            ? m.texto.slice(0, 90)
            : { imagen: "envió una foto", audio: "envió una nota de voz",
                video: "envió un video", documento: "envió un documento",
                ubicacion: "compartió su ubicación" }[m.tipo_contenido] || "envió un adjunto";

          const aviso = { id: m.id, quien, resumen, caseId: m.case_id };
          if (paisRef.current === "MX") setAvisos((prev) => [...prev.slice(-2), aviso]);
          sonarAlerta("MX", "posventa", paisRef.current);
          setTimeout(() => setAvisos((prev) => prev.filter((a) => a.id !== aviso.id)), VIDA_MS);
        })
      .subscribe();
    return () => { sb.removeChannel(canal); };
  }, []);

  // Con Chile elegido, ni los nuevos ni los que ya estaban: México ve México.
  if (pais !== "MX" || !avisos.length) return null;

  return (
    <div style={{
      position: "fixed", left: 16, bottom: 16, zIndex: 9997,
      display: "flex", flexDirection: "column", gap: 8, maxWidth: 340,
    }}>
      {avisos.map((a) => (
        <div key={a.id}
          onClick={() => { navegar("/posventa"); setAvisos((p) => p.filter((x) => x.id !== a.id)); }}
          style={{
            background: "#1a3a6b", color: "#fff", borderRadius: 10,
            borderLeft: "4px solid #F47B20", padding: "10px 14px", cursor: "pointer",
            boxShadow: "0 6px 22px rgba(0,0,0,.28)", lineHeight: 1.35,
          }}>
          <div style={{ fontSize: 10.5, color: "#F47B20", fontWeight: 700,
            textTransform: "uppercase", letterSpacing: 0.4 }}>
            Posventa{a.caseId ? ` · caso ${a.caseId}` : ""}
          </div>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{a.quien}</div>
          <div style={{ fontSize: 12, color: "#bcd0ec" }}>{a.resumen}</div>
        </div>
      ))}
    </div>
  );
}
