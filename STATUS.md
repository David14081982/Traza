# TRAZA — estado de implementación

Actualizado: 2026-12-04. Trabajo exclusivo en `traza-app`. Continuación desde `cc98802`; bloques nuevos: `5dc168d` (planificación, normativa parcial y 3D), `26232dd` (nube, reconocimiento y comercial TEST); cierre de programa medido y PWA en el commit más reciente. Prototipo `../Traza-proyecto` conservado intacto; no se modificaron otros proyectos. Mantener este único archivo de estado.

## Continuación funcional activa (después de 625b2c9)

- Backend completado y probado: diagnóstico real de conexiones por lecturas, claves Supabase modernas/legacy, mejora de imagen OpenAI separada del Project con firma, 15 créditos, reserva diaria de costo e idempotencia. Nueva migración `supabase/image-enhancement.sql`, aplicar después de `ai-budget.sql`. 59 pruebas HTTP/SQL/LAN aprobadas. Credenciales siguen ausentes y todos los proveedores pagados desactivados; sin cobros ni publicación.
- En comprobación final: geometría libre/poligonal, escaleras, reconocimiento diagonal, mobiliario proporcional, PDF/DXF/PNG/GLB, recorridos y video. Trazado y exportaciones pasaron en Edge escritorio y móvil. Se corrigió dt negativo inicial del recorrido; repetir suite final y verificar grabación antes de declarar cierre.
- Rendimiento: geometría estática agrupada por material/elemento, sombras calculadas una vez, límite de render 20 FPS móvil/30 escritorio. PDF y 3D diferidos. No son mediciones en teléfono físico.
- LAN activa: http://192.168.1.143:4174 (solo editor, API bloqueada) y https://192.168.1.143:4443 (certificado autofirmado local). No se cambió firewall ni confianza global. Es necesario confiar el certificado en el dispositivo para contexto seguro; redirects de Auth/checkout LAN no verificados.
- Mantener el prototipo intacto; ninguna credencial, certificado o artefacto debe entrar a Git. Las secciones inferiores describen el cierre anterior y se consolidarán al terminar las pruebas actuales.

## Ejecución y estado externo

Node 24. PowerShell: `npm.cmd run dev` → http://localhost:5173; `npm.cmd run build` y `npm.cmd run preview` → http://localhost:4173. API opcional `npm.cmd run server`, loopback 8787. La PWA se verifica sobre producción, no Vite dev. No existe despliegue público. HTTPS es necesario fuera de localhost para instalar y usar service workers.

Supabase, OpenAI y Stripe no están conectados ni se han probado con cuentas reales. No se activaron servicios pagados ni se generaron cobros. Todas las banderas de proveedores permanecen OFF. La configuración y las migraciones pertenecen exclusivamente a un proyecto nuevo/dedicado TRAZA.

## Funciona localmente

- Catálogo original de 18 categorías, recursos de Claude, Manrope, paleta magenta, favoritos, comparaciones y flujo terreno → descripción → editor conservados.
- Generación acotada por restricciones: departamentos con galerías o patio central, locales con estacionamiento y maniobra, viviendas con cantidades y medidas, contención en parcelas cóncavas, propuestas de planta alta que conservan exactamente la planta baja. Hasta tres alternativas editables. No se demuestra máximo global.
- Caso 14×18 m / departamentos 4×7 m: seis unidades. El flujo original conserva sus 19 espacios; las nuevas alternativas representan los pasos abiertos como áreas del terreno. Terreno/solar/lote explícitos en el texto prevalecen sobre el formulario; las dimensiones de unidades se interpretan por separado. Contradicciones con un polígono o construcción existente se rechazan.
- Programa a medida: nombres, cantidades y dimensiones arbitrarias de 1–12 espacios; busca particiones con circulación común, dos orientaciones y traslaciones. Conserva todos los espacios o rechaza la propuesta completa. Revisa las medidas ausentes/ambiguas antes de generar. Búsqueda limitada a 512 candidatos ordenados; dimensiones entre ejes y supuestos visibles.
- Parcelas poligonales editables, patios, estacionamientos y reservas de escalera. Mejora de aberturas solo en caras exteriores con espacio libre comprobado; no promete caudal, ventilación reglamentaria ni permiso para abrir colindancias.
- Modelo en metros compartido por SVG 2D, Three.js 3D y GLB. Habitaciones rectangulares, muros de 12 cm con huecos reales, niveles, cubiertas, puertas y ventanas. Edición numérica/arrastre, rotación, duplicación, objetos, materiales, deshacer/rehacer.
- 3D: texturas procedurales, materiales, sombras opcionales, mobiliario dimensional (sofá, cama, mesa, árbol, automóvil), vista aérea/fachada, corte horizontal y recorrido con colisiones. Modo ligero inicial en móvil, carga diferida y renderizado bajo demanda. No es render fotorrealista.
- Validación geométrica: medidas, espesor de muros, contención real en parcela, colisiones, aberturas, conectividad y accesos. Planta alta advierte acceso vertical y estructura pendientes.
- Boceto manual: cámara/archivo, normalización, calibración de escala, trazado rectangular y cotas confirmadas, imagen persistida. No usa IA ni consume créditos.
- PWA instalable/offline y aviso de actualización que guarda el editor antes de activar; fallo de guardado impide la recarga.
- Guardado automático IndexedDB, recuperación local, últimas 30 versiones, JSON editable, SVG, GLB y reporte de revisión. Cuota local Gratis de un proyecto; caché temporal por cuenta de la cuota comercial. La autoridad para nube y créditos es el servidor.

## Reconocimiento e integraciones implementadas, pendientes de conexión real

- API multimodal Responses con esquema estricto: habitaciones, muros, puertas, ventanas, dimensiones y anotaciones. Resultado normalizado → escala escrita verificable o calibración manual → revisión de ambigüedades/alturas → proyecto editable 2D/3D. Muros diagonales o detecciones incompatibles se señalan; no se inventa su conversión. Pruebas usan fixtures explícitos, no reconocimiento real.
- Interpretación de texto conectada al programa métrico editable. Medidas y observaciones del proveedor se revisan antes de convertir; relaciones especiales quedan señaladas como no resueltas.
- Supabase: registro/sesión/recuperación, proyectos, autoguardado opcional, sincronización con revisión optimista, conflictos, versiones y recuperación. Recuperar una versión desactiva autoguardado remoto para evitar sobrescribir la nube.
- Fotos en bucket privado por propietario/proyecto/SHA-256; SQL guarda metadatos, no base64. Verifica hash, propietario y tamaño al recuperar; 100 versiones con la misma foto comparten una descarga por consulta.
- RLS y operaciones transaccionales ejecutadas sobre PostgreSQL/WASM local con roles auth/storage de prueba. Eso no acredita Supabase alojado, JWT/PostgREST reales ni concurrencia de varias conexiones.
- Comercial exclusivamente TEST: Gratis/Plus/Profesional/Equipos, proyecto individual de 90 días, paquetes de créditos, 30 de bienvenida, límites, reservas/capturas/liberaciones, vencimiento, historial, órdenes y webhooks idempotentes. Suscripción anual entrega créditos mensualmente, no todo el año por adelantado.
- Panel de cuenta, checkout TEST, cancelación de renovación, administración protegida por rol de base de datos, precios y auditoría. Cambio de precios afecta órdenes futuras; no cambia suscripciones existentes.
- Control de costo estimado por operación y presupuesto global diario UTC transaccional en microUSD. Reservas cuentan antes de llamar al proveedor. Si ya se llamó al proveedor y no hay usage confiable, se contabiliza el máximo conservador; liberar créditos no equivale a reembolsar dinero del proveedor. Son estimaciones, no facturas.

## Normativa de Hermosillo: alcance parcial y verificable

Panel distingue geometría, criterios normativos y revisión profesional. Requiere evidencia explícita de municipio/uso, áreas netas, orientación geográfica, área efectiva de ventanas, ventilación libre, circulación y características de estacionamiento. La firma de geometría invalida la evidencia al editar.

Fuentes oficiales revisadas: [Reglamento municipal](https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf), [NTC-PA-2018, Boletín Oficial 03/09/2018](https://boletinoficial.sonora.gob.mx/boletin/images/boletinesPdf/2018/09/2018CCII19III.pdf), [reforma 18/05/2026](https://boletinoficial.sonora.gob.mx/boletin.php?id=405). Criterios implementados con ámbito limitado: iluminación/ventilación Art.16, circulación Art.9 y medidas de cajones Art.14.I. Patios, cantidad exigible de estacionamientos, uso de suelo/retiros y otros criterios permanecen sin evaluar cuando no hay evidencia suficiente. Ningún resultado declara cumplimiento integral ni viabilidad estructural.

## Verificación final

- **186 pruebas aprobadas**: 118 unitarias, 40 servidor/PostgreSQL y 28 recorridos de navegador.
- Unitarias: 9 archivos, geometría, parcelación, programa a medida, normativa, reconocimiento, sincronización, fotos privadas y colisiones 3D. JSON rectangular mantiene compatibilidad; polígonos explícitos se conservan.
- Servidor: 23 HTTP +11 PostgreSQL comercial +6 presupuesto global diario. Proveedores sustituidos, SQL real sobre PGlite con políticas RLS. Cero llamadas pagadas. `npm.cmd run test:server` ejecuta los tres archivos en secuencia.
- Edge escritorio1440×900/móvil390×844: 4 originales,4 continuación,6 avanzados,6 ampliación/patio/ventilación y4 programa medido. Capturas reales inspeccionadas, sin desbordamiento horizontal. Tiempo agotado bajo concurrencia resuelto al repetir el caso móvil aislado (30.7s). Un reinicio por HMR durante una edición del código afectó el boceto desktop; repetición sin cambios concurrentes aprobada (22.4s). La corrección rectangular pasó en ambos tamaños.
- PWA producción: 4/4 aprobadas. Manifest/iconos, 3D diferido, recarga/edición/guardado/exportación offline y actualización REAL del service worker. La prueba cambia temporalmente el worker generado y restaura todos sus bytes: guardar falla deliberadamente y no se envía SKIP_WAITING; reintento guarda antes de activar/recargar y conserva el proyecto. 3D offline requiere abrirlo previamente con conexión.
- TypeScript y build Vite/PWA finales aprobados. Precache137 recursos,2596.66KiB; Three.js150.83kB gzip separado y diferido. Perfil puntual en esta computadora: alternativas departamentos134ms, locales33ms, vivienda30ms. No es medición en teléfono físico.
- Último npm audit: cero vulnerabilidades. Artefactos y capturas excluidos de Git, bajo `artifacts/`.
- Original: verificación previa SHA-256 de223archivos idénticos al ZIP. No intentar leer nombres reservados Windows com1.py/com2.py/com3.py. Esta continuación no escribió fuera de TRAZA.

## Conexión necesaria y limitaciones restantes

Se necesitan en `.env` (no enviar secretos al chat):
- URL y clave pública/publishable del proyecto Supabase dedicado TRAZA, más service role solo en servidor. Configurar redirects Auth. Aplicar en orden `supabase/schema.sql`, `commercial.sql`, `ai-budget.sql`.
- OpenAI API key, modelo multimodal compatible, tarifas actuales y contexto máximo real del modelo, límite por operación y presupuesto diario. Activar IA requiere autorización expresa de gasto; las banderas continúan apagadas.
- Stripe clave secreta TEST y secreto del webhook TEST. Nunca claves live. Admin se asigna desde base de datos confiable, no user_metadata.

Pendiente: miembros/invitaciones y espacios compartidos de Equipos (solo existe tarifa TEST); PDF/DXF, enlaces compartidos, presupuesto de obra y fotorealismo; muros arbitrarios/curvos y corrección de perspectiva de bocetos; cálculo/diseño de escaleras y estructura; normativa integral, retiros y licencia de uso del suelo; despliegue HTTPS y verificación en teléfonos físicos. No presentar estas capacidades como implementadas ni vender el estado actual como producto comercial terminado.

## Continuación técnica

Comandos internos: `npm.cmd test`; `npm.cmd run test:server` (HTTP y PostgreSQL local en secuencia); `npm.cmd run build`. Configs Playwright: original, continuation, advanced, planner, program y pwa. Evitar ejecutar varias suites de navegador simultáneamente en este host: produjo timeouts de carga, resueltos al aislarlas. Capturas/logs/artefactos se excluyen de Git.

Dependencias: React/Vite/Three/lucide/idb y Supabase/Stripe con licencias permisivas; PGlite solo dev (Apache-2.0/PostgreSQL), Manrope OFL. Texturas procedurales propias. Recursos del prototipo conservados tal como fueron aportados; titularidad externa no verificada.
