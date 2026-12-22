# Manage: arquitectura

Aplicación de escritorio para que el responsable de un proyecto (project leader / manager) lo
tenga bajo control: tareas e incidencias, planificación con hitos, riesgos y decisiones, carga
del equipo, gastos, documentación e informe de estado. Mismo stack y misma disposición que
RackMap (pantalla de inicio, barra superior, panel lateral, menús), que sirve de referencia de
interfaz, con un estilo visual propio, sobrio y neutro.

## 1. Stack

| Capa | Tecnología | Por qué |
|---|---|---|
| Contenedor | **Tauri 2** | Usa el WebView del sistema (WebView2 en Windows 11, WKWebView en macOS): binario de pocos MB y ~40-80 MB de RAM, frente a los 200+ de Electron. Tauri 2 ya compila para iOS/iPadOS. |
| Backend | **Rust** | Dueño del disco: el fichero del proyecto, la sincronización y las notificaciones nativas. |
| Almacenamiento | **SQLite** (`rusqlite`, compilado dentro) | Un único fichero `.manage` por proyecto, sin servidor. |
| Frontend | **React 19 + Zustand + TypeScript + Vite** | Igual que RackMap. Sin librerías de componentes ni de calendario: el calendario es propio (~200 líneas). |
| Pruebas | `cargo test` (almacenamiento y sincronización) y `vitest` (lógica del frontend) | |

## 2. Estructura del repositorio

```
Cargo.toml                    workspace de Rust (perfil release con LTO, como RackMap)
crates/manage-storage/        formato .manage y sincronización (sin dependencias de Tauri: se prueba solo)
  migrations/0001_init.sql
  src/lib.rs                  Store: abrir, aplicar cambios, fusionar, exportar
  src/sync.rs                 SharedProject: copia de trabajo ↔ copia compartida
src-tauri/                    la app nativa
  src/commands.rs             IPC (project_open, project_apply, project_sync…)
  src/menu.rs                 menús nativos (Archivo, Edición, Ver, Ventana) → evento `menu`
  src/recents.rs              recientes de la pantalla de inicio
  tauri.conf.json, capabilities/
src/
  core/        modelo, fechas, detección de conflictos (lógica pura, con pruebas)
  platform/    backend.ts: contrato IPC (y un backend en localStorage para el navegador)
  store/       estado (Zustand): proyecto abierto, vista y filtros, selectores
  app/         sesión (crear/abrir/cerrar/sincronizar) y menú
  ui/          pantalla de inicio, barra superior, panel lateral y vistas
```

## 3. Modelo de datos

Todas las entidades se guardan en una sola tabla como JSON:

```sql
entities(kind, id, json, updated_at, updated_by)   -- json NULL = borrado (lápida)
meta(key, value)                                    -- project_id, name, revision
```

Así añadir un campo o una columna personalizada no necesita migraciones, y la fusión entre
copias es genérica (ver §4). Tipos (`src/core/model.ts`):

| kind | Campos |
|---|---|
| `subdivision` | nombre, color, orden y `general`. Un sitio, una planta, una fase… La **General** (la que se crea con el proyecto, o la que se llame así) abarca todas: al filtrarla se ve todo y lo suyo aparece en cualquier subdivisión |
| `person` | el equipo (propio y de subcontratas): nombre corto, color, `values` (una por columna de la tabla Equipo), sitios con acceso (`siteIds`) y empresa (`companyId`). Se asignan a tareas |
| `company` | empresa subcontratada: nombre y color |
| `task` | nombre, descripción, **criticidad** (baja/media/alta/crítica), estado, **asignados** (`assigneeIds`; `assigneeId` guarda el primero para versiones antiguas), inicio (opcional), **fecha límite**, subdivisión |
| `reminder` | título, fecha y hora, tipo (prueba / hito), subdivisión o tarea, hecho. Sin tarea, sale como elemento propio en la lista de tareas y en el calendario |
| `accessColumn` | columnas de la tabla Equipo. Las de serie (nombre, apellidos, DNI, matrícula) tienen ids fijos para que no se dupliquen al crearlas dos personas a la vez |
| `accessPerson` | tabla de accesos de la 0.2: al abrir el proyecto se pasa a `person` con el mismo id (`src/app/migrate.ts`) |
| `attendance` | día en que una persona de una subcontrata fue a la obra; id fijo `fecha:persona` para que marcarlo dos personas a la vez no lo duplique |
| `order` | pedido: nº, nombre, descripción, proveedor, importe, fecha, subdivisión |
| `expense` | gasto de un pedido: nombre, descripción, importe, fecha, facturado, nº de factura. Lo disponible se calcula (`src/core/money.ts`) |
| `milestone` | hito: nombre, descripción, fecha, **fecha comprometida** (`baseline`, la de cuando se creó; el desvío es la diferencia), subdivisión, cumplido |
| `risk` | riesgo (puede pasar) o incidencia (ya ha pasado): título, detalle, **probabilidad e impacto** (1-3; exposición = producto, alta ≥ 6), responsable, estado (abierto / en seguimiento / cerrado), plan de respuesta, fecha de revisión, subdivisión |
| `decision` | decisión: qué, contexto, quién la tomó, fecha, subdivisión |
| `projectInfo` | ficha del proyecto (una fila, id `project`): cliente, responsable, objetivo, inicio y fin previstos, **estado** (verde / ámbar / rojo) y una frase sobre cómo va |
| `doc` | documento: apartado (plano / factura / certificación), serie y versión (A0, A1…), estado (sin iniciar / realizado / firmado), enlaces por formato, gasto (facturas) |

**Enlaces a ficheros**: se guardan relativos a la carpeta del `.manage` cuando están en la misma biblioteca (hasta cuatro carpetas por encima), porque la ruta de OneDrive cambia de un usuario a otro. Rust los abre con la aplicación del sistema (`open_link`) y se niega a abrir ejecutables.

Una tarea ocupa en el calendario del inicio a la fecha límite; si no tiene inicio, solo el día límite.

**Conflictos** (`src/core/conflicts.ts`): una persona con tareas no terminadas en **dos
subdivisiones distintas** cuyas fechas se solapan (las de General no cuentan). Se avisa en la barra superior, en la tarea,
en el día del calendario y al editar.

## 4. Almacenamiento y sincronización con SharePoint/Teams

Requisito: nada en una base de datos en la nube; los datos en local y, si acaso, en la
biblioteca de SharePoint del canal de Teams del departamento.

**Decisión: el proyecto es un fichero `.manage` (SQLite) en la carpeta del canal de Teams,
sincronizada en cada equipo con OneDrive** («Sincronizar» o «Agregar acceso directo a Mis
archivos» en SharePoint). Nada sale del tenant de Microsoft 365 de la empresa y no hace falta
registrar una app en Azure ni pedir permisos de Graph a IT.

Nunca se trabaja directamente sobre el fichero compartido: OneDrive podría subirlo a medio
escribir o bloquearlo. En su lugar:

```
 Carpeta de Teams (OneDrive)                  Datos locales de la app
 ┌──────────────────────────┐   traer/fusionar  ┌──────────────────────────┐
 │ Obra Norte.manage        │ ───────────────▶ │ trabajo/<hash>.manage    │ ◀── cada cambio (al momento)
 │ (la versión publicada)   │ ◀─────────────── │ (copia de trabajo)       │
 └──────────────────────────┘   publicar        └──────────────────────────┘
        (temporal + renombrar)
```

1. **Cada cambio** se guarda al momento en la copia de trabajo local (rápido, funciona sin conexión).
2. **Sincronizar** (a los pocos segundos de un cambio, cada minuto, al volver a la ventana, con ⌘S y al cerrar):
   - **Traer**: si el compartido cambió (tamaño + fecha), se copia a un temporal y se fusiona **fila a fila**: gana la versión más reciente de cada tarea/nota/persona (`updated_at`, desempate por usuario). Los borrados viajan como lápidas.
   - **Publicar**: si hay cambios propios, la copia de trabajo se escribe entera en el compartido con `VACUUM INTO` a un temporal y un renombrado atómico. OneDrive sube un fichero siempre completo.
3. **Dos personas a la vez**: si dos equipos publican casi a la vez, OneDrive deja una de las versiones como `Obra Norte-PORTATIL-ANA.manage`. Manage detecta esas **copias de conflicto** y también las fusiona, así que no se pierde nada.
4. **Sin conexión**: lo pendiente queda en la copia de trabajo y se publica la próxima vez.

Lo que esto **no** es: edición en tiempo real. Dos personas editando a la vez ven los cambios
del otro en cuanto OneDrive sincroniza (normalmente segundos o pocos minutos). Para un equipo
de departamento con un proyecto cada uno o pocos a la vez es suficiente; si algún día no lo
fuera, el mismo modelo (filas con fecha y autor) sirve para sincronizar contra Microsoft Graph
sin cambiar el formato.

**Excel**: el formato de trabajo es SQLite porque Excel no aguanta bien escrituras
concurrentes ni fusiones por fila. Para compartir con quien no use la app, o preparar un
proyecto en Excel, se exporta e importa un `.xlsx` (`src/core/excel.ts`, sin dependencias: el
escritor y el lector mínimos de RackMap en `src/core/xlsx/`). Una hoja por tipo con cabecera
fija: Proyecto, Subdivisiones, Empresas, Equipo (una columna por cada columna de la tabla y otra
por sitio, con «Sí»), Tareas, Recordatorios, Pedidos, Gastos, Planos y docs, Facturas y partes,
Certificaciones y Asistencia. Lo calculado (gastado, disponible…) se exporta pero no se lee. La columna ID enlaza cada
fila con su elemento: al importar se actualiza lo que existe, se crea lo nuevo (filas sin ID)
y no se borra nada; las filas sin cambios se ignoran. Las subdivisiones, personas y tareas se
pueden escribir por nombre y se crean si no existen. Las fechas valen como fecha de Excel,
`2026-11-03` o `03/11/2026`.

**Microsoft Project**: se importa el XML de Project (MSPDI, «Guardar como → XML»), que también
escriben ProjectLibre y GanttProject; el `.mpp` es binario y cerrado. `src/core/msproject.ts`
lo lee con un analizador XML mínimo (sin DOM, para poder probarlo) y `src/core/planImport.ts`
lo pasa al modelo: fases (resumen de nivel 1) → subdivisiones, resúmenes más profundos →
`outline` de cada tarea, duración 0 → hitos, recursos → personas. Las tareas guardan además
`planOrder` (Id de Project), `deps` (predecesoras con id de Manage, tipo FS/SS/FF/SF y
posposición en días laborables), `progress`, `planDays` y `baseline`. Los ids salen del GUID de
cada tarea (`msp-<guid>`), así que reimportar actualiza en vez de duplicar.

**PDF de la planificación**: `src/core/planRows.ts` arma las filas como en Project (fases, grupos,
numeración y predecesoras con los números de fila) y `src/core/ganttPdf.ts` las pinta con un
generador de PDF propio y sin dependencias (`src/core/pdf/`: Helvetica estándar sin incrustar,
WinAnsiEncoding, rectángulos, líneas, polígonos y recortes para las tramas). Rust solo guarda los
bytes (`export_pdf`), igual que con el `.xlsx`.

## 5. Interfaz

Disposición de RackMap y estilo propio, técnico y monocromo (como un roadmap de ingeniería
impreso): blanco, negro y grises, reglas negras, bandas grises por subdivisión, esquinas rectas.
El estado se distingue por trama (vacío, rayado, punteado, gris) y el rojo solo marca lo vencido
o bloqueado. Los colores de subdivisión y persona quedan en marcas pequeñas. Tres temas (claro por defecto, híbrido y oscuro, en Opciones ⌘,). Misma pantalla de inicio (barra lateral Inicio/Nuevo/Abrir, «Buenos días»,
plantillas y Recientes), misma barra superior con hueco para los semáforos de macOS y los
mismos menús nativos.

Flujo: **Inicio → elegir proyecto → espacio de trabajo** con:

- **Panel izquierdo**: vistas agrupadas (Resumen ⌘1; Trabajo: Tareas, Planificación, Calendario, Recordatorios ⌘2…⌘5; Control: Riesgos y decisiones, Gastos, Documentación, Equipo ⌘6…⌘9), subdivisiones y personal propio. Clic en una subdivisión o persona filtra; doble clic renombra.
- **Barra superior**: proyecto y estado de sincronización, búsqueda global (⌘F), filtros por persona y subdivisión, ocultar hechas y el aviso de conflictos.
- **Resumen** (al abrir un proyecto): estado verde/ámbar/rojo que pone el responsable, con el que sugieren los datos y sus motivos (`src/core/health.ts`); avance frente a plazo transcurrido; vencidas, bloqueadas, riesgos, incidencias, presupuesto gastado y próximo hito; lo que pide atención, hitos, carga por persona, avance por subdivisión, riesgos y decisiones recientes.
- **Informe de estado** (⌘P): hecho en la semana, próximas dos semanas, hitos, problemas, riesgos y decisiones (`src/core/report.ts`). Se imprime o guarda en PDF (`print_page`) o se copia en texto para un correo o Teams.
- **Planificación**: Gantt por subdivisión con hitos y fecha comprometida, línea de hoy y fin del proyecto; arrastrar mueve, los bordes cambian inicio y fin.
- **Riesgos y decisiones**: riesgos con matriz probabilidad × impacto, incidencias y registro de decisiones.
- **Tareas**: agrupadas por subdivisión, ordenables por fecha límite, criticidad o nombre; fondo según el estado (gris sin iniciar, azul en curso, rojo bloqueada, verde completada). Crear, editar, borrar y cambiar estado en línea; arrastrar una fila a otra subdivisión la mueve.
- **En cualquier vista**, clic derecho en una tarea o recordatorio: editar, estado, mover a otra subdivisión, duplicar y borrar.
- **Recordatorios**: vencidos, próximos y hechos. Notificación nativa a su hora mientras la app está abierta (se comprueba cada 30 s) y, al abrir el proyecto, de los que vencieron con la app cerrada. Lo ya avisado se recuerda por equipo, no en el proyecto, para que cada persona reciba su aviso.
- **Gastos**: pedidos con sus gastos; disponible, facturado y sin facturar por pedido y en total.
- **Documentación**: planos y docs (versiones, estado, enlaces por formato), facturas y partes (con su gasto) y certificaciones.
- **Equipo**: tabla editable con columnas propias, nombre corto, empresa y una casilla por sitio; pestañas por personal propio y por empresa.
- **Calendario**: mes de lunes a domingo, eventos de varios días en carriles (como Calendario de Apple). Arrastrar mueve, tirar de los bordes alarga o acorta (también entre semanas), doble clic en un día crea una tarea. Color por subdivisión o por persona. Pestaña **Subcontratas**: quién de cada empresa fue cada día y el resumen del mes.

## 6. Plan

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Esqueleto, formato `.manage`, sincronización, inicio, tareas, calendario, búsqueda, filtros y conflictos | este PR |
| 2 | Anotaciones por subdivisión; recordatorios con notificación nativa; tabla de accesos con columnas propias y sitios | hecho |
| 2.1 (v0.2.0) | Excel (exportar, importar, nuevo desde Excel), temas, colores por estado, menú contextual, General abarca todo, recordatorios como elementos | hecho |
| 2.2 (v0.3.0) | Gastos, Documentación, Equipo con subcontratas, calendario de subcontratas, varias personas por tarea; fuera Anotaciones | hecho |
| 2.3 (v0.4.0) | Arrastrar personal al calendario, jornadas de subcontratas en pedidos, filtros globales (empresa, persona, estado, criticidad), sitio por jornada | hecho |
| 2.4 (v0.5.0) | Nombre propio «Manage» y estilo minimalista; Resumen, Planificación (Gantt), hitos, riesgos e incidencias, decisiones, carga del equipo e informe de estado | hecho |
| 2.5 (v0.6.0) | Importar planificaciones de Microsoft Project (XML) y exportar la planificación en PDF (A3/A4) | hecho |
| 3 | Avisos con la app cerrada (icono en la bandeja / al iniciar sesión), presencia («Ana tiene el proyecto abierto»), historial de cambios por tarea, firma y publicación de instaladores | |
| 4 | iPad/iOS: misma app con Tauri 2 móvil; la sincronización pasa a Microsoft Graph, porque en iOS no hay carpeta de OneDrive sincronizada | |
