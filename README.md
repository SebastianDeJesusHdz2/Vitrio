# Vitrio

Vitrio es una biblioteca personal gratuita de escritorio para Windows y Linux. Reúne Videojuegos, Anime, Manga, Cine, Series y Libros en una base SQLite local. Puedes organizar listas, marcar progreso, comparar precios y llevar tu colección a otra computadora.

Las capturas de Vitrio 0.2.3 usan una biblioteca ficticia.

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

Descarga el archivo para tu equipo en [GitHub Releases](https://github.com/SebastianDeJesusHdz2/Vitrio/releases/tag/v0.2.7).

| Sistema | Archivo | Pasos |
| --- | --- | --- |
| Windows x64 | `Vitrio-0.2.7-win-x64.exe` | Ejecuta el instalador para tu usuario para abrir Vitrio desde Inicio. El instalador de esta versión viene sin firma comercial. En equipos con políticas que bloquean aplicaciones sin firma, se requieren los permisos del administrador. |
| Debian o Ubuntu x64 | `Vitrio-0.2.7-linux-amd64.deb` | Abre el archivo con el gestor de paquetes o usa `sudo apt install ./Vitrio-0.2.7-linux-amd64.deb`. |
| Otras distribuciones compatibles x64 | `Vitrio-0.2.7-linux-x86_64.AppImage` | Permite que se ejecute, con las propiedades del archivo o `chmod +x Vitrio-0.2.7-linux-x86_64.AppImage`, y ábrelo. Algunas distribuciones requieren FUSE. |

Los instaladores incluyen el entorno de ejecución. Empieza desde una biblioteca vacía. Puedes crear fichas y listas y usar las exportaciones sin registrar ninguna cuenta.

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

En **Videojuegos → Instalados**, Vitrio consulta las bibliotecas locales de Steam al abrir la pestaña y al volver a la ventana. Para otras tiendas, muestra las instalaciones de la última exportación local vinculada. El botón **Actualizar instalaciones** vuelve a leer ambas fuentes. Los juegos se inician desde sus respectivos lanzadores.

En **Configuración → Exportación y respaldo → Eliminar datos de una sección**, elige una categoría y confirma. Se borran sus fichas y referencias en las listas de Vitrio. Si eliges Videojuegos, se desvincula también el archivo de la biblioteca. Tus otras categorías y los datos en servicios externos se conservan.

Para migrar tus claves de API, entra en **Configuración → APIs → Exportar claves** y guarda el archivo cifrado con una contraseña. En el otro equipo, usa **Importar claves** con el mismo archivo y contraseña. Las claves correspondientes al archivo se actualizan y las demás se conservan. La colección se migra aparte y la cuenta de MyAnimeList se vuelve a autorizar.

## Respaldo

**Exportar colección** genera un JSON restaurable desde Configuración o un HTML visual que puedes abrir sin conexión. Ambos formatos permiten exportar toda la biblioteca o una categoría. Al restaurar puedes aplicar solo una categoría de un respaldo completo o abrir un respaldo parcial. El HTML incluye fichas con información de la colección, buscador, filtros y portadas locales incrustadas si están disponibles. También puedes habilitar portadas en línea, que necesitan internet al abrirlo. La exportación excluye las credenciales y el estado de instalación local de los videojuegos. Al restaurar un JSON anterior, Vitrio vuelve a calcular ese estado en este equipo.

## Desarrollo

```text
npm ci
npm test
npm run build
npm start
```

Vitrio usa Svelte en `frontend/`, Electron y SQLite en `backend/` y el puente de Playnite en `integrations/playnite/`. El empaquetado se ejecuta en cada sistema con `npm run pack:win` o `npm run pack:linux`. Las capturas muestran datos ficticios.

## Historial de versiones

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
