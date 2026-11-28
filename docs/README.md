# Documentación técnica · NEUMET Gestión

Punto de partida: el [README](../README.md) de la raíz (qué es NEUMET, arquitectura, roles, panel, API, pruebas y despliegue). Los documentos de esta carpeta amplían cada tema. Estado de cada uno: **vigente** (se mantiene al día) o **referencia/histórico** (registro de decisiones; el estado actual está en el tablero).

## Vigentes
| Documento | Contenido |
|---|---|
| [07 · API de proveedor](07-api-proveedor.md) y [`api/openapi.yaml`](api/openapi.yaml) | Contrato, mapeo `mm1..mm4`, seguridad y decisiones de implementación (Apéndice A) |
| [08 · Esquema de datos](08-esquema-datos.md) | Tablas, RLS, RPC y un apéndice por migración (vistas, sucursales, cambio de neumático, mediciones por neumático, número de quema) |
| [10 · Tablero](10-tablero.md) | Estado de la infraestructura, lo hecho y los pendientes |
| [11 · Runbook de operación](11-runbook-operacion.md) | Crear administrador y cuentas de API, migraciones y funciones, regenerar el demo, rotación de claves, cutover |
| [12 · Mapa de navegación](12-mapa-navegacion.md) | Qué ve cada rol y a dónde lleva cada elemento |
| [13 · Checklist de revisión de PR](13-checklist-revision-prs.md) | Criterio de pruebas y de revisión |
| [14 · Guía de textos y de simplicidad del panel](14-guia-de-textos.md) | Reglas de redacción de la interfaz y de la documentación; sección 5, simplicidad para el operario |
| [15 · Rotación, alertas y rendimiento](15-rotacion-alertas-rendimiento.md) | Diseño de la recomendación de rotación y de la alerta única de estado crítico (pendientes); rendimiento y robustez del indicador de desgaste (tasa robusta, vista rápida y `MIN_MUESTRAS` = 5 implementados) |
| [16 · Hoja de ruta de producto](16-hoja-de-ruta.md) | Fases propuestas sin machine learning (stock individual, km por cubierta, calidad de datos, costo por km, recauchutado, alertas); decisiones del 2026-11-13: F8 (sugerencia de rotación) como siguiente fase y F10 (admin del equipo Neumet y admin de empresa) |
| [17 · Plan de roles: equipo Neumet y administrador de empresa](17-plan-roles-admin.md) | Plan (estado: en curso, F10; migraciones A, B, C1 y C2 aplicadas) para separar el perfil `admin` interno de Neumet del administrador de cada empresa: modelo, cambios por capa, uso por cliente, riesgos, orden de PR y decisiones |
| [18 · Rotación y reposición para vehículos pesados](18-rotacion-vehiculos-pesados.md) | Propuesta histórica de diseño (F8, 2026-11-13): reglas por eje y posición para camiones y buses, datos que faltan, casos de prueba, plan en PR en serie y reposición; superada en parte por [23](23-reglas-negocio.md). Código en `main` desde el PR 157 (solo JS) |
| [19 · Migración gradual a un framework con build](19-migracion-framework.md) | Plan (estado: planificado, F11): sistema de diseño, evaluación de stack, estrategia de islas dentro del panel actual, validación del stack en el piloto, olas, reparto de agentes, riesgos y preguntas al dueño; sin código |
| [20 · Carga inicial del listado de un cliente](20-carga-inicial.md) | Script de carga del listado de neumáticos de un cliente (dry-run, transacción única, idempotente), decisiones de mapeo, km del tramo actual sin dato y el bloqueo de los descartes como baja; sin migración |
| [21 · Especificación de la interfaz web](21-spec-ui-web.md) | Spec de UI del panel (W-01..W-10, criterios de aceptación y casos de prueba); el detalle de vehículo la cumple, el resto del panel se alinea en PR posteriores |
| [22 · Tokens de la interfaz web](22-tokens-ui-web.json) | Tokens de diseño de esa spec (colores por estado, bandera, chips, gráfico); manda sobre la spec en caso de conflicto |
| [23 · Reglas de negocio](23-reglas-negocio.md) | Reglas de negocio vigentes (RN-01 a RN-32): estado por ola, criterio de aceptación y decisiones del 2026-11-25 (P-01 a P-12) |
| [24 · Asistente de reportes con IA](24-asistente-reportes-ia.md) | Asistente conversacional de Reportes: informes con gráficos, reportes listos (RN-22 a RN-27), memoria por empresa, tools con el JWT del usuario, proveedor y prompt. Ampliación del #169 pendiente de despliegue |
| [03 · Despliegue Vercel + Supabase](03-despliegue-vercel-supabase.md) | Plan de despliegue y decisiones de la CSP (la sección final está al día) |
| [06 · Identidad visual](06-identidad-visual.md) | Paleta, contraste, logos y tipografía (assets en [`assets/brand/`](../assets/brand/README.md)) |

## Referencia e histórico
| Documento | Contenido |
|---|---|
| [01 · Revisión de arquitectura](01-revision-arquitectura.md) | Diagnóstico inicial (2026-11-06) |
| [02 · Auditoría de seguridad](02-auditoria-seguridad.md) | Hallazgos iniciales y prioridades |
| [04 · Observabilidad y logging](04-observabilidad-logging.md) | Ingesta, auditoría, errores y alertas |
| [05 · Roadmap](05-roadmap.md) | Plan por fases, con notas de avance, y decisiones abiertas |
| [09 · Benchmark de gestión de neumáticos](09-benchmark-gestion-neumaticos.md) | Competidores, modelo de dominio, KPIs y backlog |

Otros: política de reporte de vulnerabilidades en [`../SECURITY.md`](../SECURITY.md); estructura del panel en [`../assets/js/README.md`](../assets/js/README.md); pruebas en `../tests/*/README.md`.
