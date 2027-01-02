# Vitrio

Vitrio es una biblioteca personal gratuita de escritorio para Windows y Linux. Reúne Videojuegos, Anime, Manga, Cine, Series y Libros en una base SQLite local. Puedes organizar listas, marcar progreso, comparar precios y llevar tu colección a otra computadora.

Las capturas de Vitrio 3.0.0 usan una biblioteca ficticia.

![Biblioteca de videojuegos de Vitrio](docs/imagenes/videojuegos.png)
![Catálogo HTML de ejemplo con portadas](docs/imagenes/catalogo.png)

<details>
<summary>Ver Anime, Manga, Cine, Series, Libros y Configuración</summary>

![Anime](docs/imagenes/anime.png)
![Manga](docs/imagenes/manga.png)
![Cine](docs/imagenes/cine.png)
![Series](docs/imagenes/series.png)
![Libros](docs/imagenes/libros.png)
![Configuración](docs/imagenes/configuracion.png)
![Exportación y respaldo por categoría](docs/imagenes/exportacion.png)

</details>

## Instalación

Descarga el archivo para tu equipo en [GitHub Releases](https://github.com/SebastianDeJesusHdz2/Vitrio/releases).

| Sistema | Archivo | Pasos |
| --- | --- | --- |
| Windows x64 | `Vitrio-4.1.0-win-x64.exe` | Ejecuta el instalador para tu usuario para abrir Vitrio desde Inicio. El instalador de esta versión viene sin firma comercial. En equipos con políticas que bloquean aplicaciones sin firma, se requieren los permisos del administrador. |
| Debian o Ubuntu x64 | `Vitrio-4.1.0-linux-amd64.deb` | Abre el archivo con el gestor de paquetes o usa `sudo apt install ./Vitrio-4.1.0-linux-amd64.deb`. |
| Otras distribuciones compatibles x64 | `Vitrio-4.1.0-linux-x86_64.AppImage` | Permite que se ejecute, con las propiedades del archivo o `chmod +x Vitrio-4.1.0-linux-x86_64.AppImage`, y ábrelo. Algunas distribuciones requieren FUSE. |

Los instaladores incluyen el entorno de ejecución. Empieza desde una biblioteca vacía. Puedes crear fichas y listas y usar las exportaciones sin registrar ninguna cuenta.

## Novedades de la versión 4.1.0

**Modo consola** y **Resumen anual** están en la barra lateral y en **Inicio**. Inicio también ofrece acceso directo a mantenimiento, importación de bibliotecas y exportación.

### Fichas y notas

- La columna izquierda reúne portada, título, estado, año, calificación y favoritos. A la derecha verás sesiones y lanzadores de juegos, temporadas de series, episodios de anime, dirección y duración de películas, capítulos y volúmenes de manga o edición, lectura y préstamos de libros.
- Guarda con **Ctrl + S**. Un clic en el fondo o **Esc** cierra la ficha y descarta cambios sin guardar. Las acciones inmediatas, como vincular un archivo, se conservan.
- Pulsa **★ Calificar** en la tarjeta para guardar una nota directamente. En la ficha puedes pulsar un número, usar las flechas o mover la rueda. Bajar desde 0 da 10 y subir desde 10 da 0. El 0 quita la nota. Sobre los demás campos numéricos y selectores la rueda respeta los límites del control.
- **Cine** propone **Vista** al agregar. Puedes cambiar a **Por ver** o **Viendo**. Se respetan los estados de las películas que ya tenías.

### Estrenos y progreso

- Al elegir **Terminada** en Series o Anime se marcan los episodios estrenados. Revisa la cifra y pulsa **Guardar ficha**. En las series manuales configura primero las temporadas con los episodios ya publicados. En anime puedes introducir una cantidad en **Estrenados** si falta el calendario.
- **Buscar episodios nuevos** revisa fichas terminadas sin archivar. Si se detectan episodios pendientes, vuelve a **En curso** y conserva los vistos. Las series manuales se revisan al ampliar los conteos. Las temporadas de anime que el proveedor publica con otro identificador se agregan por separado.
- Con Vitrio abierto, la revisión automática usa los identificadores de TVmaze o TMDB para series y consulta AniList para anime, incluido el de MyAnimeList. Reutiliza resultados durante seis horas y respeta el modo local y los límites de cada servicio. Puedes desactivarla en **Configuración → APIs → Detectar episodios nuevos**.
- La biblioteca reutiliza el orden alfabético cuando solo cambias notas o progreso. El historial de actividad evita volver a sumar los capítulos anteriores al editar una ficha antigua.

## Novedades de la versión 4.0.0

La primera apertura de una biblioteca existente guarda una copia local de SQLite junto a la base, con el sufijo `.pre-4-<fecha en milisegundos>`. Vitrio crea índices de fichas y actividad y conserva los registros que aún estaban guardados. Los eventos que ya se descartaron en versiones anteriores no se pueden recuperar con esta migración.

### Colecciones inteligentes y búsqueda

Abre **Colecciones** para elegir una plantilla, combinar reglas, guardar un orden y fijar el resultado en Inicio. Las listas manuales conservan sus miembros. Las colecciones inteligentes se calculan con los datos actuales de las categorías visibles. También puedes usar reglas en el buscador local o con **Ctrl + K**.

| Consulta | Qué encuentra |
|---|---|
| `tipo:juego instalado:si estado:pendiente` | Juegos instalados pendientes |
| `tipo:libro restan:<50 -estado:terminado` | Libros con menos de 50 páginas por leer y total conocido |
| `tipo:cine duracion:<120` | Películas con duración registrada de menos de dos horas |
| `estado:curso actividad:>=30dias` | Obras en curso sin cambios desde hace al menos 30 días |
| `calificacion:>=9` | Obras con nueve o diez puntos |
| `etiqueta:rpg tienda:steam` | Juegos de Steam etiquetados como RPG |
| `deseo:si` | Lista de deseos |
| `prestado:si` | Libros con un préstamo registrado |

Separa condiciones con espacios. Usa el signo `|` entre alternativas y el guion `-` para excluir una condición. Las reglas se aplican en la biblioteca local. El botón de consulta externa busca en el proveedor correspondiente.

### Bibliotecas y actividad

- En categorías de más de 300 obras, la vista inicial por título carga páginas de 60 fichas desde SQLite. Al filtrar se consultan resúmenes de la categoría. El editor carga los detalles al abrir cada ficha. Las portadas incrustadas se sirven mediante el protocolo local.
- **Configuración → Apariencia** permite elegir la pantalla inicial, bloques de Inicio, escala, tamaño de portadas, descargas simultáneas, alto contraste, movimiento reducido y tema AMOLED. Las preferencias de filtros, orden y página se conservan por sección durante la sesión.
- **Estadísticas** incorpora un resumen anual, una gráfica mensual, una meta de obras con actividad, compras de videojuegos por moneda e historial mensual ampliable. Las sesiones y los avances de libros, cine, series, anime y manga alimentan el historial.
- **Videojuegos** permite elegir el lanzador preferido, editar minutos de sesiones recientes y revisar partidas interrumpidas en Inicio. En pantalla completa puedes usar X para iniciar desde la tarjeta, Y para favoritos y el botón de menú para salir. La comparación registra mínimos diarios locales por edición y moneda al consultar precios. Si el juego tiene un identificador de Steam coincidente, puedes ver el aviso de precio objetivo en la moneda configurada.
- **Anime y Manga** agrupan avances y reintentan los envíos pendientes al recuperar la conexión. Puedes resolver los conflictos de MyAnimeList por campo. Las fichas permiten asociar un archivo local por episodio de anime o volumen de manga.
- **Series** añade archivos por episodio y permite marcar el siguiente capítulo pendiente de la temporada. Las fichas de cine y lectura también permiten iniciar nuevos ciclos de consumo conservando el historial.
- **Libros** añade minuto de audiolibro, préstamo y fecha de devolución. En las fichas encontrarás estos campos en **Seguimiento y datos adicionales**.

### Modo consola y resumen anual

En **Modo consola**, usa la cruceta o el stick izquierdo para elegir un juego. Pulsa A para jugar o terminar la sesión, Y para marcar un favorito y X para abrir el teclado virtual. Cambia de filtro con LB y RB, y de página con los gatillos. B vuelve atrás. Con teclado puedes usar las flechas, Intro, F, X, Q, E, Re Pág, Av Pág y Esc. Configura primero el lanzador en la ficha si el juego lo requiere. El modo consola usa la biblioteca local y funciona sin conexión.

En **Estadísticas → Tu año en Vitrio**, selecciona el año y pulsa **Exportar resumen PNG**. La imagen de 1200 × 1440 incluye días activos, obras, horas de juego, gráfica mensual y los tres títulos con más registros. Se guarda en el destino que elijas y puedes revisarla antes de compartirla.

### Otras fuentes de datos

En **Configuración → Bibliotecas → Importar desde otro servicio**, elige una fuente, revisa los títulos detectados y confirma la importación. Vitrio crea una copia previa y añade las fichas nuevas en una transacción. Se omiten coincidencias por identificador del proveedor y, cuando están presentes, Steam ID, ID de MyAnimeList o TMDB de fichas ya vinculadas. Las importaciones son puntuales y de lectura. Las credenciales de esta pantalla se usan solo para la consulta.

| Fuente | Entrada | Contenido |
|---|---|---|
| AniList | Usuario público | Anime, manga, puntuaciones y progreso |
| [Steam Web API](https://partner.steamgames.com/doc/webapi/IPlayerService?l=latam) | SteamID64 y clave | Juegos accesibles y minutos acumulados |
| Trakt | Usuario público y Client ID | Películas vistas y episodios de series |
| Jellyfin | URL base HTTPS o localhost, clave e ID de usuario opcional | Cine y series con estado disponible |
| Heroic | JSON de juegos instalados con título e identificador | Juegos y vínculos opcionales en Linux para entradas con runner compatible |
| Lutris | Archivo local `pga.db` | Juegos instalados y vínculos opcionales en Linux |
| Hardcover | CSV con columna `title` y opcionales `author`, `isbn`, `pages`, `status`, `rating` | Libros y puntuaciones sobre cinco |
| HowLongToBeat | CSV con `title` y `main_story` en horas o `minutes` | Fichas de juegos con duración estimada |

En **Libros** escribe un título y elige **Buscar en Google Books**. Puedes configurar una clave de [Google Books](https://developers.google.com/books/docs/v1/using) en **Configuración → APIs**. Open Library sigue disponible.

**Discord Rich Presence** se activa por separado en **Configuración → Bibliotecas**. Introduce el ID de tu propia [aplicación de Discord](https://discord.com/developers/applications) y activa **Compartir sesiones de juego**. Usa la [conexión RPC local](https://docs.discord.com/developers/topics/rpc) con Discord de escritorio para mostrar el título y el inicio de la sesión. El modo local suspende esta función. La autorización queda fuera de los respaldos.

### Mantenimiento y recuperación

**Configuración → Mantenimiento** comprueba SQLite, muestra el tamaño de las portadas, detecta vínculos principales rotos y ofrece limpiar la caché de consultas e imágenes huérfanas. Para combinar duplicados, revisa primero ambas fichas. Se conserva el progreso de la principal y se incorporan notas, etiquetas, listas y actividad de la secundaria. Solo se puede absorber una ficha manual sin vínculos ni copias externas. La secundaria queda en la papelera.

El nuevo formato `.vitrio` comprime el JSON de la colección con gzip. La compresión no cifra el archivo. Se siguen admitiendo los respaldos JSON completos y por categoría. La vista previa indica cuántas fichas son nuevas y cuántas existen. Puedes combinar, añadir las que faltan o reemplazar una categoría. Se crea una copia antes de restaurar o vaciar una categoría. El máximo de una exportación restaurable es de 100 000 fichas, 5 000 listas y 512 MiB sin comprimir.

Las rutas, los lanzadores, la papelera y las credenciales quedan fuera del respaldo portátil. Al recuperar un juego de la papelera local, Vitrio pide confirmación para volver a activar su lanzador. El respaldo de la colección incluye las decisiones pendientes y los datos de conflictos de MyAnimeList.

## Guía de uso

Puedes crear una colección con **Nueva ficha**, guardar tus propias portadas, llevar el progreso, crear listas y abrir juegos locales sin instalar Heronite o Playnite. La aplicación incluye Electron y SQLite.

### Navegación y organización

- **Inicio** muestra las categorías, obras en curso, actividad reciente, favoritos y juegos instalados. Contrae la barra lateral para ver más fichas. **Ctrl + K** busca en todas las secciones visibles por título, nombre alternativo, autor, ISBN, identificador, etiqueta o franquicia.
- Elige entre **Portadas**, **Compacta**, **Lista**, **Estantería**, **Minimalista**, **Tabla**, **Carrusel** y **Detallada**. Vitrio recuerda la vista y muestra hasta 60 fichas por página. Las portadas se solicitan al acercarse a la zona visible.
- Ordena por actividad, año, calificación, título, tiempo de juego o franquicia. Los filtros inteligentes identifican favoritos, puntuaciones de 8 o más, posibles duplicados por título, fichas sin actividad y elementos archivados.
- **Seleccionar** permite elegir varias fichas o todos los resultados para cambiar estado, añadir etiquetas, agrupar por franquicia, marcar favoritos o archivar. El orden por franquicia muestra los grupos, sus avances y un filtro por nombre. Puedes mezclar categorías en tus listas.
- En la ficha puedes guardar alias, notas, una fecha de estreno y un archivo local. El calendario mensual usa las fechas de las fichas. En Estadísticas puedes consultar minutos y sesiones de juego, episodios, capítulos, páginas, juegos por tienda e historial mensual de avances locales. El historial ya no se recorta a 365 registros por obra.
- **F11** activa la pantalla completa. En Videojuegos, un mando estándar permite mover el foco con la cruceta o el stick izquierdo, abrir una ficha con A y cambiar de página con los botones superiores.

### Videojuegos y portadas

1. Guarda una ficha y pulsa **Vincular juego** para elegir el ejecutable. En Linux el archivo debe tener permiso de ejecución. Para Steam introduce su ID numérico en la ficha si Vitrio no lo detectó.
2. Usa **Jugar**. Al abrir un ejecutable directo, Vitrio mide la duración del proceso mientras permanece abierto. Para enlaces de Steam o Playnite, pulsa **Finalizar sesión** al terminar. Puedes corregir los minutos en la ficha. Al salir de Vitrio se cierran los contadores activos.
3. En Linux puedes elegir un ID de Flatpak, un número de juego de Lutris o un identificador de Heroic. En Windows las copias compatibles de Playnite admiten su enlace de inicio. Cada protocolo utiliza el cliente que le corresponde. Las rutas y los vínculos de lanzamiento se guardan solo en el equipo donde se configuraron.
4. **Videojuegos → Bibliotecas** ofrece un asistente con importación puntual y vínculo de un JSON local. Puedes mantener un vínculo activo a la vez y conservar fichas de ambos gestores. El asistente incluye un acceso a la descarga del puente para Playnite.
5. **Videojuegos → Portadas** muestra el tamaño de la caché, las imágenes que faltan y los reintentos. La búsqueda por lotes se puede detener. Primero se aprovechan las imágenes locales de Steam y Heronite. Si las consultas externas están habilitadas, se prueban los enlaces de Epic, GOG y Amazon disponibles en los datos de Heronite y la búsqueda de Steam. La disponibilidad depende del proveedor. Una portada manual tiene prioridad.
6. La importación reconoce las claves de Steam con prefijo sideload_steam_. Para colecciones anteriores intenta recuperar los identificadores usando los datos locales. Si faltan coincidencias, vuelve a importar el JSON de Heronite. Las miniaturas obtenidas se conservan en Vitrio.

### Anime y manga

- **Revisar biblioteca** compara los identificadores de todas las páginas de la cuenta conectada. Muestra las obras ausentes y las exclusivas de Vitrio. **Sincronizar y recuperar** trae las fichas faltantes y envía el progreso pendiente. Los conflictos se resuelven por ficha.
- La búsqueda de catálogo solicita hasta 100 resultados. Las fichas sincronizadas incorporan títulos alternativos y fechas completas disponibles. El buscador local admite palabras en distinto orden, acentos y puntuación.
- En **Configuración → Bibliotecas** puedes activar la inclusión de títulos con clasificación adulta y cambiar la sincronización automática al entrar en Anime o Manga. Tras cambiar el filtro, utiliza la revisión y recuperación.
- Los botones **+1** permiten avanzar un episodio, capítulo o página. En Cine puedes marcar una película como vista desde la tarjeta.

### Recuperación

Al iniciar con una colección existente se guarda una copia JSON al día, con una retención predeterminada de siete copias diarias y configurable de una a treinta. En **Configuración → Apariencia** puedes cambiar esta opción y abrir la carpeta de respaldos. Para recuperar un archivo utiliza **Exportación y respaldo → Restaurar JSON**. La papelera permite recuperar fichas quitadas individualmente y su pertenencia a listas existentes. El borrado completo de una categoría es definitivo.

Al exportar manualmente en JSON puedes incluir miniaturas locales con un presupuesto de 32 MB para imágenes adicionales. Los respaldos automáticos contienen los datos de la colección y las imágenes integradas en las fichas. Las credenciales se transfieren por separado.

## Integraciones

- **Heronite, Linux y Windows.** Instala **Library Exporter** desde **Add-ons → Extensions**, abre **Export library**, selecciona **JSON** y deja desmarcado **Only installed games**. En **Vitrio → Configuración → Bibliotecas → Heronite**, usa **Importar JSON** para una copia de tu colección o **Vincular JSON local** para vigilar el archivo que genera Heronite en este equipo. Vuelve a exportar en la misma ruta al cambiar la colección o las instalaciones en Heronite.
- **Playnite 10, Windows.** Sigue disponible con `VitrioBridge.pext`. En Playnite, usa **Extensiones → Vitrio → Exportar biblioteca**. En **Vitrio → Configuración → Bibliotecas → Playnite**, vincula `%LOCALAPPDATA%\VitrioBridge\playnite-export.json` para sincronizar automáticamente. También puedes importar un JSON anterior, junto con su carpeta `covers` si incluye portadas. Desvincular el archivo conserva los juegos ya importados.
- **MyAnimeList.** Registra un cliente **Web** y guarda `http://127.0.0.1:34191/callback` exactamente así en **App Redirect URL**. En **Configuración → APIs**, guarda el **Client ID** y el **Client Secret**. En **Configuración → Bibliotecas**, pulsa **Conectar**, aprueba en el navegador y luego pulsa **Sincronizar**. En **Anime → Buscar en MyAnimeList**, agrega títulos del catálogo y guarda los episodios vistos, el estado y la calificación. La búsqueda funciona con el ID de cliente y la sincronización requiere conectar la cuenta. Si la autorización no está disponible, usa **Importar XML** con el archivo descargado desde [MyAnimeList](https://myanimelist.net/panel.php?go=export).
- **TMDB.** Obtén tu [token de acceso de lectura](https://www.themoviedb.org/settings/api) y guárdalo en Configuración para buscar cine y series. **OMDb** admite una [clave gratuita](https://www.omdbapi.com/apikey.aspx) para ampliar la búsqueda de cine.
- **TVmaze** funciona sin clave como segunda fuente de series. **SuperDuperBundle** funciona sin clave para precios de PC. Escribe el nombre y pulsa **Comparar precios**. El listado puede incluir Steam, GOG, Eneba, Kinguin y otras tiendas según cobertura. Elige MXN, USD o EUR en Configuración → Precios o en la comparativa. Las conversiones de Frankfurter son aproximadas, se guardan durante un día y preservan la oferta original. Vitrio reúne las ofertas de SuperDuperBundle y CheapShark al coincidir el identificador de Steam de la edición. Cada oferta indica su fuente y conserva el enlace del proveedor. Sus precios son referencias de EE. UU. También puedes comparar desde la ficha de un juego que ya tienes. Confirma la región de activación y el total en la tienda.

- **Manga.** Usa el mismo cliente de MyAnimeList que Anime. Permite buscar, registrar capítulos y volúmenes, importar XML y sincronizar tu lista de Manga por separado.
- **Libros.** Busca por título, autor o ISBN en [Open Library](https://openlibrary.org/developers/api) sin clave o crea una ficha manual. Puedes elegir la edición y guardar páginas leídas y listas.
- **IGDB opcional.** Para completar fichas de juegos, registra una aplicación Confidential en [Twitch](https://dev.twitch.tv/console/apps), guarda tus dos credenciales en Configuración → APIs y elige la edición desde la ficha. Las comparaciones de precios siguen funcionando sin IGDB.

En **Configuración → Apariencia → Pestañas visibles** puedes ocultar secciones sin borrar sus fichas ni excluirlas de los respaldos.

Las búsquedas externas se activan bajo demanda y reutilizan datos recientes. Vitrio aplica ritmos de consulta locales y pausas cuando un proveedor limita solicitudes. La colección, credenciales y exportaciones de cada persona quedan en su equipo. Si el sistema ofrece un almacén de credenciales, las claves y tokens se cifran. En otros casos duran la sesión actual.

En **Series**, elige una temporada y episodio disponibles. **Marcar hasta aquí** completa las temporadas anteriores y marca hasta el episodio elegido, mientras que **Marcar solo este episodio** cambia únicamente ese episodio. Las fichas manuales permiten configurar cuántas temporadas y episodios tienen.

En **Videojuegos → Instalados**, Vitrio consulta las bibliotecas locales de Steam al abrir la pestaña y al volver a la ventana. Para otras tiendas, muestra las instalaciones de la última exportación local vinculada. El botón **Actualizar instalaciones** vuelve a leer ambas fuentes. Puedes iniciar un juego desde la ficha o su tarjeta.

En **Configuración → Exportación y respaldo → Eliminar datos de una sección**, elige una categoría y confirma. Se borran sus fichas y referencias en las listas de Vitrio. Si eliges Videojuegos, se desvincula también el archivo de la biblioteca. Tus otras categorías y los datos en servicios externos se conservan.

Para migrar tus claves de API, entra en **Configuración → APIs → Exportar claves** y guarda el archivo cifrado con una contraseña. En el otro equipo, usa **Importar claves** con el mismo archivo y contraseña. Las claves correspondientes al archivo se actualizan y las demás se conservan. La colección se migra aparte y la cuenta de MyAnimeList se vuelve a autorizar.

## Respaldo

**Exportar colección** genera un JSON, una copia comprimida .vitrio o un catálogo HTML que puedes abrir sin conexión. Los tres formatos permiten exportar toda la biblioteca o una categoría. Al restaurar puedes aplicar solo una categoría de un respaldo completo o abrir un respaldo parcial. El HTML incluye fichas con información de la colección, buscador, filtros y portadas locales incrustadas si están disponibles. También puedes habilitar portadas en línea, que necesitan internet al abrirlo. La exportación excluye las credenciales y el estado de instalación local de los videojuegos. Al restaurar un JSON anterior, Vitrio vuelve a calcular ese estado en este equipo.

## Desarrollo

```text
npm ci
npm test
npm run build
npm start
```

Vitrio usa Svelte en `frontend/`, Electron y SQLite en `backend/` y el puente de Playnite en `integrations/playnite/`. El empaquetado se ejecuta en cada sistema con `npm run pack:win` o `npm run pack:linux`. Las capturas muestran datos ficticios.

## Historial de versiones

- **[4.1.0](https://github.com/SebastianDeJesusHdz2/Vitrio/releases/tag/v4.1.0)** · Fichas por categoría, calificación rápida y circular, controles con rueda, Cine en Vista, seguimiento de estrenos y accesos directos al modo consola y al resumen anual.
- **4.0.0** · Modo consola, resumen anual exportable en PNG, importaciones externas, Google Books, Discord opcional, colecciones inteligentes y consultas avanzadas, vistas adicionales, inicio configurable, paginación de bibliotecas grandes, historial mensual y anual, recuperación de sesiones, seguimiento de precios y compras, archivos por episodio y volumen, préstamos, conflictos por campo, mantenimiento y respaldos comprimidos.
- **3.0.0** · Inicio, navegación lateral, calendario, estadísticas, edición múltiple, progreso rápido, búsqueda global, revisión de MyAnimeList, reparación de portadas, lanzamiento y registro de sesiones, asistente de conexión, papelera y respaldos automáticos.

- **0.2.7** · Importación y vínculo de bibliotecas de Heronite, detección local de instalaciones de Steam y respaldo de videojuegos sin estado de instalación. Se retira el inicio de juegos desde Vitrio y se añade la eliminación por categoría con confirmación.
- **0.2.6** · Exportación e importación de claves de API con un archivo cifrado para migrar entre equipos.
- **0.2.5** · Corrige la exportación de Playnite y actualiza el estado de instalación al instalar o desinstalar juegos.
- **0.2.4** · Inicio de juegos instalados mediante Steam o un ejecutable local, desde la ficha de Vitrio.
- **0.2.3** · Botón para limpiar búsquedas, respaldo y restauración por categoría, catálogo HTML con portadas opcionales y capturas actualizadas.
- **0.2.1** · Usa la búsqueda de ediciones de Open Library para resolver ISBN.
- **0.2.0** · Manga y Libros, pestañas configurables, nuevos colores, resultados con miniaturas, fichas de juegos con IGDB opcional y progreso de series entre temporadas.
- **0.1.7** · Seguimiento de episodios por temporada y por serie, actualización inmediata de Cine y altas desde el catálogo de MyAnimeList.
- **0.1.6** · Admite clientes Web de MyAnimeList y guarda el secreto localmente.
- **0.1.5** · Reúne las ofertas de SuperDuperBundle y CheapShark por edición y conserva los enlaces de cada fuente.
- **0.1.4** · Descarta las imágenes de marcador diminutas de Playnite y Steam y busca una portada alternativa.
- **0.1.3** · Corrige el guardado de favoritos. Añade portadas automáticas con caché, CheapShark y más colores y marcos. Videojuegos queda primero.
- **0.1.2** · Navegación superior, configuración por secciones, portadas locales de Playnite, favoritos, filtro Instalados y precios en MXN, USD y EUR. Corrige el aviso al abrir una segunda instancia.
- **0.1.1** · Corrige el arranque del instalador de Windows y el menú del puente de Playnite. Agrega desconexión del puente sin borrar la biblioteca.
- **0.1.0** · Primera versión. Biblioteca de cuatro apartados, Playnite y MyAnimeList, comparación de precios, listas y respaldo local. Temas, acentos y marcos de favoritos. Instaladores x64 de Windows y Linux.
