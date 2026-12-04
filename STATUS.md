# TRAZA — estado funcional

Actualizado: 2026-12-04. Trabajo exclusivo en `traza-app`. Continuación de `cc98802`, `5dc168d`, `26232dd` y `625b2c9`; conexiones y render opcional en `b9438fd`. Mantener este único archivo de contexto. Prototipo `../Traza-proyecto` intacto: verificación previa SHA-256 de 223 archivos contra el ZIP; esta continuación no lo modificó. No leer los nombres reservados Windows com1.py/com2.py/com3.py.

## Barrido del catálogo — 2026-12-04

Las 18 categorías tienen barrido maqueta/visualización realista. `CategoryImage.tsx` sustituye la condición exclusiva de la categoría 01. Conservados el diseño, navegación, favoritos, filtros, maquetas y `01-real.webp` originales; prototipo Claude sin modificaciones. Son ilustraciones del catálogo, no renders calculados del proyecto editable ni garantía de equivalencia geométrica exacta.

17 recursos nuevos `public/assets/02-real.webp` a `18-real.webp`, generados con la herramienta integrada ImageGen desde su correspondiente `traza-NN.webp`, inspeccionados visualmente y convertidos a WebP 768×576 (686,966 bytes en total). PNG originales copiados en `artifacts/catalog-originals/`; procedencia en `artifacts/catalog-sources.json`. Sin nuevas dependencias ni API externa de pago configurada.

Prompt compartido utilizado: “Use case: sketch-to-render. Edit the supplied TRAZA architectural maquette into one photorealistic architectural visualization. CRITICAL: keep the exact original elevated camera, 4:3 framing, projected silhouette, building footprints, floor count, all wall/window/door positions and furniture positions. It is a realistic-material overlay for a before/after wipe. Do not redesign, change perspective, add architecture, people, text, labels or comparison panels. Realistic cream plaster, appropriate natural materials, glass reflections, tactile surfaces, soft sunny daylight and realistic shadows. Keep original simple background and full composition.” Cada variante detalla sus elementos originales: estudios abiertos, voladizo/alberca, seis pisos, tres locales, ampliación/pérgola, lote estrecho, planta angular, dos plantas, cabaña, seis escritorios, jardín, alberca/pabellón, cuatro andenes, conjunto e interior. 02 usa casa económica con tinaco; 18 permite ventanas/entrada en la volumetría inicialmente ciega. La generación conserva la composición general, con variaciones de detalle propias de una ilustración generativa.

Carga de la segunda imagen solo al entrar en pantalla; pausa fuera de pantalla/pestaña oculta; movimiento reducido evita su descarga/animación. Ante fallo permanece la maqueta. Los renders quedan fuera del precache PWA y se almacenan tras visitarlos en caché limitada a 18 archivos. Comprobación real adicional del service worker: cero renders en precache, cuatro imágenes visitadas en caché móvil, recuperación del WebP sin conexión tras recargar y avance temporal de la animación confirmado.

Verificado en Edge a 1440×900 y 390×844: decodificación de los 18 pares, barridos, pausa fuera de pantalla, descarga inicial parcial (10/4 imágenes respectivamente), favoritos persistentes, filtros, apertura de categoría, movimiento reducido y fallo de imagen sin romper navegación. Capturas de barrido intermedio y versión completa inspeccionadas en `artifacts/catalog-check/`; sin errores JavaScript ni desbordamiento. Las dos regresiones existentes de catálogo pasan. TypeScript/build/PWA pasan: 145 recursos precargados / 2931.08 KiB; entrada 182.05 kB gzip. Las 266 comprobaciones de la sección anterior pertenecen al bloque funcional previo y no se repitieron íntegramente para este cambio visual.

## Ejecución y acceso

Node 24 / PowerShell. Desarrollo y preview escuchan solo en loopback; la LAN usa el servidor dedicado. `npm.cmd run dev` → http://localhost:5173. `npm.cmd run build` y `npm.cmd run preview` → http://localhost:4173. API: `npm.cmd run server`, exclusivamente loopback 8787. No hay despliegue público.

Acceso privado en la Wi-Fi actual: **http://192.168.1.143:4174/** para el editor local; **https://192.168.1.143:4443/** para contexto seguro cuando el dispositivo confíe en el certificado local. Se inicia con `npm.cmd run lan`; HTTP requiere `TRAZA_LAN_HTTP=1`. Certificado propio de 30 días con SAN de IP en `artifacts/lan-cert/`, excluido de Git. No se modificaron firewall, confianza global ni router. HTTP bloquea toda API local; HTTPS solo reenvía al servidor local con controles de origen, host y usuario. La IP puede cambiar al reconectar Wi-Fi. Acceso desde teléfono físico, confianza TLS y redirects de Auth/checkout LAN todavía no verificados.

## Funciona sin servicios externos

- Identidad y flujo de Claude: 18 categorías, recursos, Manrope, magenta, favoritos, comparaciones y terreno → descripción → editor. Herramientas nuevas integradas en el inspector existente.
- Generación por geometría y búsqueda acotada: departamentos con galería/patio, comercio con estacionamiento y maniobra, casas con programa, terrenos cóncavos, planta alta conservando planta baja y mejoras de aberturas. Hasta tres alternativas editables. No demuestra máximo global ni resuelve toda relación arquitectónica arbitraria.
- Caso 14×18 m / departamentos 4×7 m: seis unidades, 19 espacios en el flujo original incluidos baño, cocina y acceso común. Medidas explícitas del terreno prevalecen sobre formulario; las de unidades se interpretan separadamente. Programa libre de 1–12 espacios con medidas revisadas y búsqueda de hasta 512 candidatos. Rechaza propuestas incompletas.
- Modelo en metros compartido por 2D/3D/guardado/exportación: espacios poligonales, muros libres/diagonales, intersecciones, división/unión, vértices numéricos, puertas/ventanas sobre aristas, arrastre, dimensiones, rotación, duplicación, niveles y escaleras rectas entre elevaciones reales. Huecos de escalera en cubiertas/losas. Deshacer/rehacer. La edición libre puede producir errores: se muestran, no se certifica la construcción.
- Validación de contornos, contención, colisiones, aberturas y accesos conectados; ventanas no equivalen a puertas. Escaleras: huella, contrahuella, desembarcos, conexiones y colisiones. Gálibo, barandales, estructura y solución constructiva requieren revisión profesional.
- Propuesta opcional de mobiliario de tamaño real según uso, con contención y protección de vanos, obstáculos y corredores de aproximación. Omite piezas que no caben; no miniaturiza muebles.
- 3D: materiales/texturas procedurales, cristales, vegetación/mobiliario dimensional, sombras, vista aérea/fachada, corte horizontal y recorrido con colisiones. Modos Ligera y Detallada basados en geometría, sin promesa de fotorealismo.
- Recorrido automático desde un acceso exterior por espacios alcanzables de cada nivel, búsqueda acotada sin teletransportes. Captura PNG y video del visor mediante MediaRecorder (hasta 90 segundos, WebM/MP4 según navegador). Espera datos reales del codificador antes de indicar grabación. No sube escaleras ni evalúa accesibilidad normativa.
- Exportaciones: JSON editable, PDF vectorial A3 por nivel con escala/cotas/superficies, PDF de revisión, DXF en metros por capas/elevaciones, GLB del mismo modelo, SVG/PNG y CSV. Se distinguen superficies de contornos de área útil normativa/construida. Modelos inválidos incluyen incidencias. Sin SKP nativo; intercambio DXF con ediciones de SketchUp compatibles.
- Guardado automático IndexedDB, recuperación, 30 versiones locales y fotos. Boceto manual por cámara/archivo con calibración y medidas confirmadas, sin IA/créditos. Comparación original/reconstrucción.
- PWA con edición/guardado offline y actualización que guarda antes de activar; si guardar falla, no recarga. 3D/PDF bajo demanda y disponibles offline después de abrirlos con conexión.

## Servicios implementados; cuentas reales sin conectar

Las conexiones consultadas localmente devolvieron `not_configured`: Supabase, OpenAI, Stripe e Higgsfield. No hubo llamadas de generación pagadas, cobros ni publicación. Banderas de proveedores OFF. Pruebas con respuestas controladas no equivalen a integración alojada.

- Panel/endpoint protegido de diagnóstico por GET sin generar contenido. Acepta claves Supabase modernas y anteriores. Comprueba Auth, metadatos SQL, bucket privado, acceso al modelo OpenAI y credencial Stripe TEST. No acredita RLS alojado, cuota, generación ni entrega del webhook. Producción exige administrador autenticado.
- Multimodal OpenAI Responses con esquema estricto de muros, habitaciones, aberturas, medidas y anotaciones. Reconstruye polígonos/ciclos cerrados; conserva muros sueltos sin inventar habitaciones. Escala verificable o calibración explícita; confirmación de baja confianza/ambigüedades. Diagonales editables en 2D/3D. Pruebas usan fixtures declarados, no una fotografía reconocida por proveedor real.
- Supabase: registro/sesión/recuperación, proyectos/autoguardado opcional, sincronización con revisión optimista/conflictos, versiones/restauración. Restaurar desactiva autoguardado remoto. Fotos privadas por propietario/proyecto/SHA-256, verificación de hash/tamaño y descargas deduplicadas. RLS y transacciones probadas en PostgreSQL/WASM con roles de prueba; cuenta alojada pendiente.
- Comercial TEST: Gratis/Plus/Profesional/Equipos, proyecto individual 90 días, créditos, 30 de bienvenida, cuotas de proyectos, reservas/capturas/liberaciones/vencimientos, historial, checkout y webhook idempotentes. Anualidades asignan créditos mensuales. Precios/auditoría protegidos por rol de base de datos. Consulta administrativa de cuentas paginadas y detalle de saldos, operaciones, movimientos, órdenes TEST y costos estimados; sin datos privados de IA ni cambios de roles. Stripe live rechazado. Equipos todavía es tarifa: faltan miembros/invitaciones y espacios compartidos.
- Costos IA: reserva transaccional y presupuesto UTC en microUSD. Fallos liberan créditos según estado; costo desconocido tras llamar al proveedor se cuenta conservadoramente. Estimaciones configuradas, no facturas ni techo garantizado por proveedor.
- Imagen IA opcional: captura del modelo → PNG ilustrativo separado y asociado a firma del proyecto. API OpenAI Images/edit preparada, 15 créditos, idempotencia y reserva de costo. Requiere autorización de gasto. Nunca modifica geometría. El resultado puede alterar visualmente elementos; exige comparación y no certifica fidelidad.
- Higgsfield investigado: edición requiere URLs públicas; sin subida automática ni generación paga. Video generativo no operativo. Su credencial opcional se reconoce como configurada, no verificada.

## Configuración externa necesaria

Secretos únicamente en `.env` local o gestor de secretos; nunca chat ni variables `VITE_`. `.env*`, certificados, logs y artefactos excluidos de Git. `.env.example` documenta todas las variables sin valores secretos.

1. Supabase exclusivo de TRAZA: URL y publishable key en Settings/API, secret key solo servidor. Frontend `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; servidor `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`. Aplicar `supabase/schema.sql`, `commercial.sql`, `ai-budget.sql`, `image-enhancement.sql`, `admin-users.sql`, en ese orden. Configurar redirects del origen real. No usar bases de otros proyectos.
2. OpenAI: `OPENAI_API_KEY` del proyecto, `OPENAI_MODEL` compatible con visión/esquema, tarifas/contexto reales, límite por operación y presupuesto diario. Imagen: modelo/estimación específicos. Claves no autorizan gasto: `ENABLE_PAID_AI`/`ENABLE_IMAGE_ENHANCEMENT` permanecen false hasta autorización explícita.
3. Stripe sandbox/TEST: `STRIPE_SECRET_KEY=sk_test_…` en Developers/API keys y `STRIPE_WEBHOOK_SECRET=whsec_…` del webhook TEST. `ENABLE_STRIPE_TEST`/`ENABLE_COMMERCIAL_TEST` false. Admin se asigna mediante SQL confiable, nunca `user_metadata`.

La pregunta de configuración ya se envió; sin respuesta. Faltan credenciales para probar nube/pagos alojados y reconocer una fotografía real mediante IA.

## Normativa parcial de Hermosillo

Panel/reportes separan geometría, normativa y revisión profesional: regla, fuente/artículo, elemento, resultado y correcciones cuando corresponde. Datos insuficientes dan «sin verificar». Editar geometría invalida evidencias, incluidos polígonos/muros/escaleras.

Fuentes oficiales revisadas: [Reglamento municipal](https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf), [NTC-PA-2018](https://boletinoficial.sonora.gob.mx/boletin/images/boletinesPdf/2018/09/2018CCII19III.pdf), [reforma 18/05/2026](https://boletinoficial.sonora.gob.mx/boletin.php?id=405). Supuestos delimitados de iluminación/ventilación Art.16, circulación Art.9 y dimensiones de cajones Art.14.I con evidencia explícita. Patios, cantidad exigible de cajones, retiros, uso de suelo y área libre legal pendientes cuando faltan antecedentes. No equivale a licencia, cumplimiento integral ni dictamen estructural.

## Comprobación de esta continuación

- **266 comprobaciones aprobadas**: 162 unitarias, 63 servidor/SQL/LAN y 41 Playwright. PostgreSQL real sobre PGlite local; proveedores sustituidos, sin gasto.
- TypeScript y build Vite/PWA finales aprobados: precache 146 recursos / 3066.75 KiB; entrada 181.54 kB gzip, editor 11.26 kB y Three 151.76 kB diferidos.
- Playwright Edge: 6 nuevos flujos funcionales, 2 reconocimiento poligonal, 25 regresiones (incluido un perfil acotado del motor), 4 PWA y 4 consultas administrativas. Una repetición del perfil en móvil se omite deliberadamente y no cuenta. Las 4 regresiones iniciales por nombre de descarga/formato SVG se corrigieron y repitieron: contorno numérico completo y prefijo traza- conservados.
- Video frío de escritorio/móvil decodificado en navegador: dimensiones, avance temporal y colores reales comprobados. Inicio del codificador ya no se anuncia como grabación activa antes de recibir datos. Recorrido del caso principal alcanza 19/19 espacios, sin certificar accesibilidad normativa.
- Reconocimiento: preservación triangular, apertura diagonal, muro libre, ventana, escala 5m/200px y bloqueo ante escala editada. Corrige orientación de aberturas en ciclos rectangulares recorridos en otro orden. Son fixtures explícitos, no una llamada real de visión.
- PWA: edición/guardado/3D visitado offline; actualización REAL del worker con fallo de guardado y recuperación, conservando proyecto. Worker restaurado tras la prueba.
- LAN: HTTP 200 y HTTPS 200 con certificado específico verificado (authorized=true), sin desactivar TLS global. Diagnóstico API final: los cuatro proveedores siguen not_configured.
- PDF de cinco páginas renderizado e inspeccionado. Capturas reales de editor 2D/3D, polígonos, escaleras, recorrido y panel admin inspeccionadas en escritorio/móvil, sin desbordamiento horizontal. Evidencia en `artifacts/`, excluida de Git.
- `npm.cmd audit --audit-level=low`: cero vulnerabilidades, incluidas dependencias de desarrollo.
- Rendimiento: objetos 3D agrupados por material/elemento, sombras una vez, render bajo demanda/20 FPS móvil/30 escritorio; editor/3D diferidos y PDF fuera del precache. No son mediciones en teléfono físico.

Comandos: `npm.cmd test`, `npm.cmd run test:server`, `npm.cmd run build`, `npm.cmd run test:functional`, `npx.cmd playwright test --config=playwright.recognition.config.ts`, `playwright.regression.config.ts`, `playwright.pwa.config.ts` y `tests/playwright.admin.config.ts` (harness exclusivo de pruebas, componente/APIclient reales con fixtures HTTP). Navegador secuencial, sin reconstruir dist durante suites. La prueba PWA cambia/restaura temporalmente el worker generado.

## Límites restantes

No es aún un producto comercial completamente conectado. Faltan cuentas reales/pruebas alojadas; colaboración Equipos; cuotas comerciales de exportación; despliegue HTTPS autorizado; normativa integral/estructura; muros curvos, perspectiva automática de fotos, recorridos entre pisos y video generativo. Detallado no iguala un motor profesional de trazado de rayos. Teléfono físico pendiente: emulación no lo sustituye.

Nuevas dependencias `polygon-clipping`/`jsPDF` MIT; React/Vite/Three/lucide/idb/Supabase/Stripe permisivas, PGlite dev Apache/PostgreSQL, Manrope OFL. Texturas propias. Titularidad externa de recursos del prototipo no verificada.

Referencias: [OpenAI Images](https://developers.openai.com/api/reference/resources/images/methods/edit), [claves Supabase](https://supabase.com/docs/guides/getting-started/api-keys), [Stripe TEST](https://docs.stripe.com/api/balance/balance_retrieve), [Higgsfield](https://open.higgsfield.ai/models/alibaba/qwen-image-3/edit/api-reference), [facturación Higgsfield](https://docs.higgsfield.ai/docs/concepts/billing-and-retention.md), [alternativa FAL](https://fal.ai/models/fal-ai/flux/dev/image-to-image/api), [SketchUp CAD](https://help.sketchup.com/en/sketchup/importing-and-exporting-cad-files).
