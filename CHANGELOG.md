# Notas de versión

Todos los cambios de Manage, la versión más nueva arriba. Las descargas de cada versión están en [Descargas / Releases](README.md#descargas--releases).

## 0.6.0 · 2026-12-22

### Planificaciones de Microsoft Project
- **Importar una planificación de Project** guardada como XML (en Project: Archivo → Guardar como → «Formato XML»; también lo exportan ProjectLibre y GanttProject). Desde Planificación › «PDF / Project», desde Archivo › «Importar planificación de Project (XML)…» o, para empezar un proyecto, desde «Desde Project…» en la pantalla de inicio.
- Cada fase de Project (tarea resumen de primer nivel) pasa a ser una subdivisión; las tareas resumen de dentro se ven como grupos con su barra; las tareas de duración 0 son hitos (con la línea base como fecha comprometida) y lo que está suelto en el primer nivel va a General. Se traen el % completado (y con él el estado), la duración en días laborables (también 0,5 d), las predecesoras con su tipo y posposición, la línea base y los recursos, que pasan a ser personas del equipo. Si la ficha del proyecto no tiene plazo, toma el del plan.
- Volver a importar una versión nueva del mismo plan **actualiza** lo que vino de él (no duplica) y respeta lo que se haya añadido en Manage: descripción, criticidad o una tarea bloqueada. Como con Excel, no se borra nada.
- Planificación ordena lo importado como en Project y lo creado en Manage detrás, por fecha.

### Planificación en PDF
- **Exportar la planificación en PDF**, A3 o A4 apaisado (⇧⌘P), con los filtros puestos: a la izquierda Id, nombre (con sangría por fase y grupo), duración, inicio, fin, % completado, desvío sobre la línea base y predecesoras; a la derecha la escala de meses (o semanas, o trimestres, según lo largo que sea) con las barras.
- Mismo estilo que el resto de Manage: blanco y negro, trama por estado (vacío, rayado con el avance en gris, punteado, gris), fases y grupos con barra negra y banda gris, hitos como rombos con su fecha y la comprometida, línea de hoy, rojo solo para lo vencido o bloqueado, leyenda y «Página X de Y» en cada hoja.
- El PDF lo genera la app (sin pasar por el diálogo de impresión), con texto real que se puede buscar y copiar.

### Opciones
- **Marcar en rojo lo que se pasa de fecha** (sí / no): con la casilla quitada, las tareas, hitos y recordatorios vencidos se ven como los demás, en la app y en el PDF de la planificación. Lo bloqueado sigue en rojo.
- **Marcar el día de hoy** (sí / no): quita la línea de hoy de la planificación, de la línea de hitos del informe y del PDF.

## 0.5.0 · 2026-12-08

### Manage, con nombre propio
- La app pasa a llamarse **Manage**: nombre, icono, menús, ventana, instaladores y tipo de fichero. Los proyectos `.manage` se abren igual.
- Al arrancar por primera vez, la versión nueva copia los proyectos recientes y las copias de trabajo de la anterior (incluidos los cambios aún sin publicar). En Windows se instala como una app nueva: después se puede desinstalar «IMPLANTA Manage» desde Configuración › Aplicaciones.

### Estilo técnico, en blanco y negro
- Aspecto de roadmap de ingeniería: blanco, negro y grises, reglas negras bajo las cabeceras, bandas grises para las subdivisiones, esquinas rectas y tipografía Helvetica/Arial.
- El estado se distingue por **trama** y no por color: vacío (sin iniciar), rayado (en curso), punteado (bloqueada) y gris (completada). Lo mismo en tareas, calendario y planificación, con leyenda.
- El rojo queda solo para lo vencido o bloqueado. Los colores de subdivisión y persona se quedan en una marca pequeña (y la paleta anterior pasa a tonos apagados al abrir el proyecto).
- El estado del proyecto se ve como círculo vacío (en plazo), medio lleno (en riesgo) o rojo (comprometido).
- **Claro** es ahora el tema por defecto (híbrido y oscuro siguen en Opciones, también en blanco y negro).

### Para llevar el proyecto
- **Resumen** (⌘1), la vista con la que se abre el proyecto: estado verde / ámbar / rojo que pone el responsable junto al que sugieren los datos y por qué; avance frente al plazo transcurrido; vencidas, bloqueadas, riesgos, incidencias, presupuesto gastado y próximo hito; lo que pide atención, hitos, carga de cada persona, avance por subdivisión, riesgos y decisiones recientes.
- **Ficha del proyecto**: cliente, responsable, objetivo e inicio y fin previstos. Cada subdivisión puede tener **su propia ficha** (responsable, objetivo, fechas y estado verde / ámbar / rojo); lo que deje vacío lo toma del proyecto. Con la subdivisión filtrada, el Resumen y el informe usan su ficha, y en «Avance por subdivisión» sale el estado de cada una.
- **Planificación** (⌘3): roadmap con tabla EDT (1, 1.1, M1…), inicio, fin y duración; barras por estado, barra de resumen por subdivisión, hitos como rombos con su fecha, línea de hoy y leyenda. Arrastrar una barra o un hito lo mueve; los bordes cambian inicio y fin. Escala de días, semanas o meses (año, trimestre y mes).
- **Hitos** (⇧⌘M) con fecha comprometida: si un hito se mueve, se ve cuántos días se ha desviado.
- **Riesgos y decisiones** (⌘6): riesgos con probabilidad × impacto y su matriz, incidencias con responsable y cómo se resuelven, y registro de decisiones (qué, por qué, quién y cuándo).
- **Informe de estado** (⌘P), con aspecto de documento en blanco y negro: tabla de cifras, línea de tiempo de hitos con la fecha de hoy, lo hecho en la semana, lo de las próximas dos, problemas, riesgos y decisiones. Se imprime o se guarda en PDF, o se copia en texto para pegarlo en un correo o en Teams. Con una subdivisión filtrada, el informe es solo de ella.
- **Días no laborables**: festivos, cierres y días en que el equipo no puede ir, de un día o de un tramo, para todo el proyecto o para una subdivisión. Se ven tramados en el calendario (con su motivo) y en la planificación (columna tramada y marca en la escala), se pueden ocultar con la casilla «No laborables» y salen en las próximas dos semanas del informe.
- **Filtrar por una subdivisión enseña solo esa subdivisión**: lo de General ya no aparece ni cuenta (tampoco en el Resumen ni en el informe). Filtrar por General sigue enseñando todo el proyecto.
- El panel lateral agrupa las vistas en **Trabajo** y **Control**. Los atajos cambian: ⌘1 Resumen, ⌘2 Tareas, ⌘3 Planificación, ⌘4 Calendario, ⌘5 Recordatorios, ⌘6 Riesgos y decisiones, ⌘7 Gastos, ⌘8 Documentación, ⌘9 Equipo.

### Excel
- Hojas nuevas **Hitos**, **Riesgos** (con las incidencias), **Decisiones** y **No laborables**, que también se importan.

## 0.4.0 · 2026-11-03

### Novedades
- **Arrastrar personal al calendario**. El panel izquierdo tiene ahora «Personal», con buscador y una división por empresa (el personal propio y cada subcontrata). Si arrastras a alguien al calendario de **Tareas**, se abre una tarea nueva con esa persona y ese día. Si lo arrastras al de **Subcontratas**, se apunta su jornada sin preguntar. Desde la cabecera de una empresa se arrastra a toda su gente a la vez.
- **Jornadas de subcontratas como gasto de un pedido**. Desde un pedido («Jornadas») o desde el resumen de Subcontratas («Cargar a un pedido») eliges la empresa, las fechas, el sitio y el personal, y pones el precio por jornada y persona. El importe se calcula solo (jornadas × precio). Si alguna jornada ya está cargada en otro gasto, se avisa.
- Los pedidos pueden ir asociados a una **subcontrata**.
- **Calendario sin fines de semana**: una tarea que dura varios días no se pinta el sábado ni el domingo (por ejemplo, de martes a martes se ve hasta el viernes y desde el lunes). Si empieza o acaba en fin de semana, ese fin de semana sí se ve.
- Un gasto nuevo sale con **1 €** de base. Al pulsar el importe se vacía para escribir el real; si se deja vacío, se queda en 1 €.
- **Filtros en todas las vistas**. Un botón de filtros en la barra superior permite filtrar por empresa (o personal propio), persona, estado y criticidad, además de la subdivisión. Los filtros puestos se ven como etiquetas, que se quitan con un clic. La empresa filtra también Equipo, Subcontratas y Gastos. En Documentación se puede filtrar por estado.

### Correcciones
- **Subcontratas**: el sitio de cada jornada ahora se guarda y se ve. Cada persona tiene su propio sitio en el diálogo, y con «Poner este sitio a los marcados» se cambia el de todos a la vez. Cada día enseña cada empresa con su color y, dentro, cada sitio con el color de su subdivisión. El resumen del mes desglosa las jornadas por sitio.
- **Equipo**: marcar la casilla de General marca todas las subdivisiones, y quitarla las quita todas. Si se quita un sitio, se quita también General.

### Excel
- Pedidos lleva la columna «Subcontrata». Gastos lleva «Jornadas» y «€ por jornada» (solo informativas).

## 0.3.0 · 2026-11-01

### Novedades
- **Gastos**: pedidos (nº, nombre, descripción, proveedor, importe, fecha y subdivisión) con sus gastos. Cada pedido muestra lo gastado, lo que queda **disponible** (en rojo si se pasa) y cuánto está **facturado** y **sin facturar**; arriba, los totales. Filtro de facturados / sin facturar.
- **Documentación**, en tres pestañas por subdivisión:
  - Planos y docs: versiones A0, A1… («Nueva versión» y filtro «Solo la última versión»), estado Sin iniciar / Realizado (verde) / Firmado (morado) y enlaces para abrir cada formato (Word, Excel, PDF, Visio) desde su carpeta.
  - Facturas y partes: con su PDF y un botón que lleva al gasto relacionado.
  - Certificaciones: con su PDF.
- **Equipo** sustituye a Accesos: una sola lista de personal propio y de subcontratas, con sus datos, los sitios a los que puede entrar y un **nombre corto** (primer nombre y primer apellido, editable) con el que se asignan las tareas. Las empresas subcontratadas se crean desde aquí.
- **Calendario › Subcontratas**: qué días ha ido cada persona de cada empresa (clic en un día para marcarlo) y el resumen del mes por empresa.
- **Varias personas por tarea**.
- El Excel incluye todo lo nuevo (Empresas, Pedidos, Gastos, Planos y docs, Facturas y partes, Certificaciones y Asistencia).

### Cambios
- Se quita la vista Anotaciones (los datos se quedan en el fichero).
- Al abrir un proyecto de la 0.2, la tabla de accesos y las personas pasan al nuevo Equipo.
- Atajos de vistas: ⌘1 Tareas, ⌘2 Calendario, ⌘3 Recordatorios, ⌘4 Gastos, ⌘5 Documentación, ⌘6 Equipo.

## 0.2.0 · 2026-11-01

### Novedades
- Excel: exportar el proyecto a un libro con una hoja por tipo (Proyecto, Subdivisiones, Equipo, Tareas, Anotaciones, Recordatorios y Accesos) e importarlo de vuelta. Al importar se actualiza lo que ya existe (por ID), se añade lo nuevo y no se borra nada. También se puede crear un proyecto nuevo desde un Excel (pantalla de inicio, «Desde Excel…»). Archivo › Exportar a Excel (⌘E) e Importar desde Excel, o el botón de Excel de la barra superior.
- Temas claro, híbrido y oscuro (Opciones, ⌘,).
- Tareas e incidencias se pueden editar, mover de subdivisión, cambiar de estado, duplicar y borrar desde cualquier vista: clic derecho en la tarea (lista o calendario), arrastrar una fila a otra subdivisión o la papelera de cada fila.
- Color de fondo según el estado: gris sin iniciar, azul en curso, rojo bloqueada y verde completada.
- La subdivisión «General» abarca todas las demás: al filtrarla se ve todo el proyecto, y lo que está en General aparece en cualquier subdivisión.
- Los recordatorios que no van con una tarea aparecen como elementos propios en la lista y en el calendario, con la etiqueta «Recordatorio»; se editan, mueven y borran igual que las tareas.

### Cambios
- Se quita la casilla de la izquierda de las tareas: el estado se elige a la derecha.
- Al cambiar la fecha de inicio, la fecha límite se mueve con ella (la tarea conserva su duración) y ya no puede quedar antes del inicio.
- Las tareas de la subdivisión General no cuentan para el aviso de persona en dos subdivisiones a la vez.

## 0.1.0 · 2026-11-01

### Novedades
- Primera versión: proyectos `.manage` guardados en la carpeta de Teams/SharePoint (sincronizada con OneDrive), con copia de trabajo local y sincronización automática.
- Pantalla de inicio con proyectos recientes, con la disposición de RackMap.
- Tareas agrupadas por subdivisión: nombre, descripción, criticidad, asignado, inicio, fecha límite y estado.
- Calendario mensual: arrastrar para mover, tirar de los bordes para alargar o acortar, doble clic en un día para crear una tarea.
- Búsqueda global, filtros por persona y subdivisión, y aviso cuando una persona está en dos subdivisiones en las mismas fechas.
- Anotaciones por subdivisión con su origen (cliente, Project Manager o interna), autor y fecha; se pueden convertir en tarea.
- Recordatorios de pruebas con cliente e hitos, con notificación nativa de Windows y macOS a su hora (y al abrir el proyecto, los que vencieron con la app cerrada).
- Accesos a sitios: tabla de personal con columnas propias (nombre, apellidos, DNI, matrícula y las que se añadan), una casilla por sitio y filtro por sitio.
