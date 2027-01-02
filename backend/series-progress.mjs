export function released(ep,now=Date.now()){
  if(ep.airstamp)return Date.parse(ep.airstamp)<=now;
  if(ep.airDate===undefined)return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(ep.airDate)&&ep.airDate<=new Date(now).toLocaleDateString('sv-SE');
}

export function seriesProgress(item) {
  const counts = Object.fromEntries(Object.entries(item?.episodeCounts ?? {}).filter(([, count]) => count > 0));
  const omissions = new Set(item?.episodeOmissions);
  for (const id of omissions) {
    const [season, episode] = id.split('.').map(Number);
    if (episode > 0 && episode <= (item.episodeCounts?.[season] ?? 0) && counts[season]) {
      if (--counts[season] === 0) delete counts[season];
    }
  }
  for (const id of new Set(item?.episodes)) {
    const [season, episode] = id.split('.').map(Number);
    if (!Number.isInteger(season) || season < 1 || season > 150 || !Number.isInteger(episode) || episode < 1) continue;
    if (!omissions.has(id) && episode > (item.episodeCounts?.[season] ?? 0)) counts[season] = (counts[season] ?? 0) + 1;
  }
  return {
    counts,
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    lastSeason: counts[item?.lastWatchedSeason] ? item.lastWatchedSeason : Math.max(0, ...Object.keys(counts).map(Number)),
  };
}

export function isWatched(item, season, episode) {
  const id = season + '.' + episode;
  return !item.episodeOmissions?.includes(id) &&
    (episode <= (item.episodeCounts?.[season] ?? 0) || item.episodes?.includes(id));
}

function updateWatched(item, targets, watched, season) {
  const marked = new Set(item.episodes);
  const omitted = new Set(item.episodeOmissions);
  for (const [season, episode] of targets) {
    const id = season + '.' + episode;
    const inPrefix = episode <= (item.episodeCounts?.[season] ?? 0);
    if (watched) {
      omitted.delete(id);
      if (!inPrefix) marked.add(id);
    } else {
      marked.delete(id);
      if (inPrefix) omitted.add(id);
    }
  }
  if (marked.size > 100000 || omitted.size > 100000) throw Error('La selección supera el límite de episodios guardados.');
  item.episodes = [...marked];
  item.episodeOmissions = [...omitted];
  item.lastWatchedSeason = watched ? season : seriesProgress(item).lastSeason;
}

export function markThrough(item, seasons, selectedSeason, selectedEpisode) {
  if (!seasons.some(({ number, episodes }) => number === selectedSeason && episodes.some((ep) => ep.number === selectedEpisode))) return;
  const targets = seasons.filter(({ number }) => number <= selectedSeason).flatMap(({ number, episodes }) =>
    episodes.filter((ep) => number < selectedSeason || ep.number <= selectedEpisode).map((ep) => [number,ep.number]));
  updateWatched(item,targets,true,selectedSeason);
}

export function toggleEpisode(item, season, episode) {
  updateWatched(item,[[season,episode]],!isWatched(item,season,episode),season);
}
