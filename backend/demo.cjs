const demo = [
  ['game','Jardín de ceniza',2025,'finished','Steam',0,true],
  ['game','Estación Boreal',2024,'watching','GOG',1,false],
  ['game','El último arrecife',2025,'pending','Epic Games',2,false],
  ['game','Circuito Solar',2023,'pending','Xbox',3,true],
  ['game','Fábula de vidrio',2025,'watching','itch.io',4,false],
  ['game','Rutas invisibles',2024,'pending','Steam',5,false],
  ['game','Tras el horizonte',2026,'pending','GOG',6,false],
  ['game','Museo nocturno',2024,'finished','Epic Games',7,false],
  ['anime','Cartas del viento',2024,'finished','',2,true],
  ['anime','Orilla de los sueños',2025,'watching','',4,false],
  ['anime','Noche de luciérnagas',2026,'pending','',1,false],
  ['anime','La brigada celeste',2025,'watching','',6,false],
  ['anime','Fragmentos de abril',2024,'finished','',3,false],
  ['movie','Norte de papel',2024,'finished','',7,true],
  ['movie','El eco azul',2022,'pending','',0,false],
  ['movie','Junio en el mar',2025,'pending','',3,false],
  ['series','La casa de la niebla',2025,'watching','',0,true],
  ['series','Islas de medianoche',2024,'finished','',1,false],
  ['series','Relojes de arena',2023,'pending','',5,false],
  ['manga','El taller de las mareas',2025,'watching','',5,false],
  ['manga','Mapa de las estrellas',2023,'finished','',1,false],
  ['manga','Otoño en la azotea',2026,'pending','',6,false],
  ['book','Una luz en el archivo',2024,'watching','',4,false],
  ['book','El atlas de las islas',2022,'finished','',1,false],
  ['book','La tinta del bosque',2025,'pending','',2,false],
];
function seed(store) {
  const records = demo.map(([type,title,year,status,source,index,favorite], k) => ({
    id:'demo-' + k, type, title, year, status, favorite, demo:index,
    score: status === 'finished' ? 9 : 0, watched: type === 'anime' ? ({ finished:12,watching:4 }[status] || 0) : 0,
    total: type === 'anime' ? 12 : 0, copies: source ? [{ id:'demo-' + k, source, platforms:['PC'] }] : [],
    ...(type === 'book' ? { authors:['Autoría ficticia'], totalPages:240, pagesRead:status === 'watching' ? 84 : status === 'finished' ? 240 : 0 } : {}),
    ...(type === 'manga' ? { totalChapters:30, totalVolumes:4, chaptersRead:status === 'watching' ? 10 : status === 'finished' ? 30 : 0 } : {}),
    ...(type === 'series' ? { lastWatchedSeason:status === 'pending' ? 0 : 1, episodeCounts:{1:status === 'watching' ? 5 : status === 'finished' ? 8 : 0} } : {}),
    description: 'Ficha de ejemplo para explorar Vitrio.',
  }));
  store.transaction(() => {
    records.forEach(store.saveItem);
    store.saveList({ id:'demo-list',name:'Noche de películas',items:['demo-13','demo-14'] });
  });
}
module.exports = { seed };
