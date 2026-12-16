# Decisión automática PNR México: especificación para el VPS posventa-mx

Estado: documento de trabajo. Los archivos criterio-pnr.cjs y pnr-vision-auto.cjs viven en el VPS, fuera de este repositorio. Opra no tiene acceso a ellos, por eso aquí va la especificación y el plan de ensayo, no el código. Los nombres de columnas son los que reporta el SQL de Santino y la pantalla (decision_origen, decision_robot_en, decision_motivo, decision_espera_hasta, decision_corregida_por). Deben confirmarse en el paso 0.

## Punto abierto para Camilo (bloquea el encendido)
Corte dentro de la zona gris (puntaje 50 a 79) cuando el robot decide a los 5 minutos. Opciones:
- A) Desde 65 aprueba y bajo 65 rechaza.
- B) Todo lo que no llega a 80 se rechaza con motivo (el supervisor vuelve a cargar).
Mientras Camilo no elija, el robot no debe encender. El corte debe quedar como valor de configuración, no fijo en el código.

## Paso 0 · Verificación en solo lectura (quien tenga acceso al VPS)
1. Anotar de dónde sale hoy el modelo, cómo se calcula el puntaje y dónde se guarda la decisión.
2. Confirmar el valor actual del modelo en pnr_asistente_config y que el nombre de la fila sea el correcto.
3. Confirmar si activo=false apaga la decisión automática. Si no la apaga, el interruptor es el de la tabla pnr_decision_auto_config.
4. Comparar el veredicto de visión (80 o más, menos de 50) con lo que decidió Katherine antes. Entregar el resultado a Camilo.
5. Guardar copia de los dos archivos antes de cambiarlos.

## Cambios en el VPS
- pnr-vision: leer el modelo de pnr_asistente_config en cada ciclo (valor claude-sonnet-4-6). Sin modelo fijo ni de reserva. Si la API dice modelo no encontrado, registrar el error y avisar.
- Reintentos: máximo 3 con espera creciente. Si sigue fallando, la evidencia pasa a revisión humana con aviso a ambos correos. Nunca se decide a ciegas.
- pnr-vision-auto: solo evidencias posteriores a la marca de encendido. 80 o más aprueba. Menos de 50 rechaza con motivo. De 50 a 79 queda en espera hasta ahora más la espera máxima (5 min), avisa, y al vencer decide con el corte que defina Camilo.
- Si un humano decide durante la espera, el robot no la pisa. La decisión humana siempre tiene prioridad.
- Cada decisión del robot se guarda con decision_origen = robot, motivo, puntaje, modelo y hora.
- Katherine y Adriana siempre pueden cambiar la decisión del robot. La acción manual no debe bloquearse porque ya exista decisión. Al cambiarla se guarda quién la corrigió (decision_corregida_por).
- No tocar casos BILLED ni NOT_BILLED. No tocar Chile. No cambiar los umbrales 80 y 50. No reprocesar casos anteriores al encendido.

## Avisos por correo
- Destinatarios leídos de pnr_decision_auto_config, no del código (adriana.giummarra y katherine.ortega, arroba bigticket.cl).
- Un aviso por decisión del robot (caso, SC, aprobado o rechazado, puntaje, motivo, texto "puedes cambiarla en The Eyes, Posventa").
- Aviso aparte al entrar en zona gris y otro si falla la lectura.
- Agrupar en un solo correo si caen varias decisiones en el mismo ciclo.
- Usar el canal de correo que ya usan los avisos de México. Ninguna llave en logs.

## Plan de ensayo
1. Caso 235346047: la lectura ya no da "No se pudo evaluar" y queda registrado el modelo.
2. Casos de prueba en las tres zonas, con el robot en modo ensayo.
3. Zona gris: aviso inmediato, decisión a los 5 min, y una decisión humana a los 3 min gana.
4. Modelo inválido forzado: 3 reintentos, revisión humana, aviso y ninguna decisión.
5. Un caso BILLED o NOT_BILLED y uno anterior a la marca no se tocan.
6. Un humano cambia la decisión del robot: queda registrado y la pantalla muestra el motivo nuevo.
7. Llegan correos a las dos direcciones.
8. Encender, vigilar el primer día y reportar cuántas decisiones tomó el robot y cuántas corrigió un humano.

## Entrega
Subir los archivos y reiniciar pnr-vision y pnr-vision-auto con pm2 lo hace Camilo. El SQL de Santino (_entrega/01-config-decision-auto-clave.sql) se corre antes del encendido.
