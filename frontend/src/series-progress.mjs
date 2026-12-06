export function seriesProgress(item) {
  const counts = Object.fromEntries(Object.entries(item?.episodeCounts ?? {}).filter(([, count]) => count > 0));
  for (const id of new Set(item?.episodes)) {
    const [season, episode] = id.split('.').map(Number);
    if (!Number.isInteger(season) || season < 1 || season > 150 || !Number.isInteger(episode) || episode < 1) continue;
    if (episode > (item.episodeCounts?.[season] ?? 0)) counts[season] = (counts[season] ?? 0) + 1;
  }
  return {
    counts,
    total: Object.values(counts).reduce((sum, count) => sum + count, 0),
    lastSeason: counts[item?.lastWatchedSeason] ? item.lastWatchedSeason : Math.max(0, ...Object.keys(counts).map(Number)),
  };
}

export function markThrough(item, season, episode) {
  if (!Number.isInteger(season) || season < 1 || season > 150 || !Number.isInteger(episode) || episode < 0 || episode > 50000) return;
  item.episodeCounts = { ...item.episodeCounts, [season]: episode };
  item.episodes = item.episodes.filter((id) => !id.startsWith(`${season}.`));
  if (episode > 0) item.lastWatchedSeason = season;
  else item.lastWatchedSeason = seriesProgress(item).lastSeason;
}
