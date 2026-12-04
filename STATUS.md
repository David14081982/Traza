# TRAZA — estado de implementación

Actualizado: 2026-12-03. Aplicación independiente en `traza-app`; `../Traza-proyecto` permanece intacto. Prioridad: fidelidad visual, geometría real compartida 2D/3D, validación honesta y móvil.

## Ejecución

Requiere Node 24. En PowerShell: `npm.cmd install`, `npm.cmd run dev`. URL desarrollo: http://localhost:5173. Entrega de producción local actualmente disponible: http://localhost:4173; misma red: http://192.168.1.76:4173 (sujeto al firewall). Servidor opcional: `npm.cmd run server` (127.0.0.1:8787). Compilación: `npm.cmd run build`; producción local: `npm.cmd run preview`. La PWA/offline se verifica sobre producción, no Vite dev. No hay despliegue remoto.

## Funcional comprobado

- Catálogo de 18 categorías y variantes extraídas del original; imágenes, Manrope, paleta, navegación, favoritos, comparación y flujo terreno → descripción → editor.
- Generador determinista local: caso 14×18 m / departamentos 4×7 m produce 6 unidades con baño, cocina y paso común (19 espacios). No demuestra máximo global. Vivienda básica disponible; otras tipologías conservan referencias, no generadores especializados.
- Modelo central en metros, niveles, habitaciones, paredes derivadas, puertas, ventanas, pisos, cubiertas y mobiliario. SVG 2D y Three.js 3D usan los mismos datos y segmentación de muros con huecos reales.
- Selección, arrastre con ajuste 10 cm, edición numérica, color, duplicación, rotación, borrado, puertas/ventanas, objetos, niveles, deshacer/rehacer. 3D orbital bajo demanda.
- Validación de dimensiones, límites, superposición, puertas sin conexión, espacios inaccesibles, aberturas y colisiones de muebles. Reglas geométricas; no dictamen de habitabilidad, estructura ni normativa.
- IndexedDB: autoguardado, recuperación desde Proyectos y últimas 30 versiones. Exportación/importación JSON editable y exportación de revisión. Importaciones malformadas rechazadas. Gratis limita a un proyecto local activo.
- Precios originales visibles (199/499/1299 MXN, anual -20%, proyecto399, paquetes99/299/699); operaciones locales sin consumo. No se inventan saldos ni pagos.

## Validación ejecutada

- TypeScript y compilación Vite/PWA aprobados.
- 20 pruebas del motor (`npm.cmd test`), incluyendo aperturas inválidas, ventanas bloqueadas, conectividad y espesor físico de muros. Caso de 19 espacios: 20 ciclos de validación y generación geométrica en 176 ms en esta computadora; no es una medición en teléfono físico.
- 12 pruebas del servidor (`node --test server/server.test.mjs`), con proveedores sustituidos en pruebas; ninguna llamada pagada.
- 4 E2E Edge desktop1440×900 / móvil390×844: creación, edición, undo/redo, WebGL/cubiertas, validación, JSON y persistencia tras recarga. Sin errores JS ni overflow. No carga Three al explorar.
- Capturas reales en `test-results/` (no versionadas). Comparación visual contra tokens, composición y recursos del original.
- Segundo pase E2E: 4/4 aprobados tras correcciones móviles y renderizado bajo demanda. Three.js no reconstruye la escena al cambiar panel/selección y deja de dibujar cuando no hay cambios.
- PWA de producción final: 3/3 pruebas aprobadas, con manifest/iconos, service worker, carga diferida de 3D incluso en caché, recarga offline, edición/guardado/3D/JSON sin internet, favoritos, comparación, límite Gratis e importación. Terreno 3×6 con solicitud de departamentos 4×7: rechazo explícito y cero proyectos guardados. Offline 3D requiere haber abierto esa vista con conexión primero.
- Total: 39 pruebas aprobadas (20 motor, 12 servidor, 4 E2E escritorio/móvil y 3 PWA). Compilación TypeScript/Vite/PWA y `git diff --check` aprobados. API local comprobada HTTP 200 y todos los proveedores externos reportados como desactivados.
- `npm audit`: cero vulnerabilidades. Retiradas dependencias sin uso y corregida cadena de herramientas Workbox mediante versiones verificadas de glob/minimatch.
- Comparación SHA-256 con ZIP original: 223 archivos idénticos, ninguno modificado. Tres archivos `com1.py`, `com2.py`, `com3.py` no pudieron leerse por restricciones/nombres reservados de Windows; no se intentó modificarlos. ZIP original intacto.

## Integraciones preparadas, no verificadas externamente

`.env.example` documenta Supabase, OpenAI y Stripe TEST. `supabase/schema.sql` incluye RLS, proyectos/versiones, guardado atómico con revisión y bucket privado. `src/services.ts` implementa auth/nube; servidor local protege origen, host, sesión, tamaño, claves y precios. AI devuelve requisitos estructurados, no geometría de boceto trazada. Desactivada por defecto; requiere autorización de costos antes de activar ENABLE_PAID_AI. Stripe rechaza claves/eventos live, verifica webhooks test y registra eventos; no concede suscripciones ni créditos.

## Limitaciones y pendientes reales

- Boceto: foto/carga y endpoint multimodal preparados; conversión de imagen a geometría, confirmación interactiva de cotas y prueba real pendientes.
- IA libre, materiales físicos/catálogos, terreno poligonal, muros libres, escaleras, dimensionado estructural y recorridos no implementados.
- Modelo rectangular, muros de 12 cm centrados en límites de habitaciones; dimensiones de referencia no son cotas libres de obra. Sin retiros ni normativa aplicados. Cubiertas simples, muebles prismáticos.
- PDF/DXF/GLB, enlaces compartidos, presupuestos y render avanzado pendientes; no habilitados como si funcionaran.
- Auth/nube requieren credenciales y migración. No se ha ejecutado SQL ni probado RLS en servidor real. Sincronización automática desde UI pendiente.
- Créditos, reservas/reembolsos, restricciones premium, cumplimiento comercial, administración real, equipos y suscripciones pendientes. Admin es pantalla de estado, no panel con datos inventados.
- Versiones locales limitadas por cantidad (30), no por vigencia comercial. IndexedDB puede borrarse por usuario/navegador: exportar respaldo.
- PWA instalable exige contexto seguro: localhost o HTTPS. HTTP por IP de LAN sirve para revisar interfaz pero no garantiza instalación/offline. No se ha probado teléfono físico.
- Normativa Hermosillo: fuente oficial https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf localizada; aplicación muestra no evaluado, no inventa mínimos ni artículos.

## Dependencias y continuación

React/Vite/Three.js/lucide/idb: licencias permisivas; Three.js MIT https://threejs.org/license/. Se evaluó Konva MIT https://github.com/konvajs/konva y se eligió SVG nativo para editor rectangular accesible y menor carga. Manrope OFL. Licencias de paquetes en node_modules. Recursos del prototipo se conservan tal como fueron aportados; titularidad externa no verificada.

Primer commit: `2a38ee8` (`feat: add editable local architecture app`). Segundo bloque: `fix: harden geometry and verify offline PWA`. Se añadieron advertencias visibles de revisión sin presentar geometría con advertencias como aprobada, límite Gratis atómico en IndexedDB, bloqueo de doble creación y rechazo de propuestas vacías.

No modificar prototipo ni otros proyectos. Mantener este único documento de estado. No activar proveedores de pago sin autorización. La prueba PWA se ejecuta con `npm.cmd run test:e2e -- --config playwright.pwa.config.ts`; sus capturas quedan en `artifacts/pwa-tests`.
