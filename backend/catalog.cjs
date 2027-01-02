// A compact index for browsing. Full details and embedded artwork stay in library.
const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function summary(item){
  const {notes,description,history,episodes,episodeCounts,manualSeasons,episodeOmissions,gameInfo,...row}=item;
  row.summaryOnly=true;
  if(gameInfo)row.gameInfo={poster:gameInfo.poster,edition:gameInfo.edition,date:gameInfo.date};
  for(const key of ['creator','due','loan','cycle','duration','targetPrice','wishlist','audioPosition','language','publisher','workId','favoriteOverride']){
    if(!row[key])delete row[key];
  }
  for(const field of ['customPoster','poster']){
    if(row[field]?.startsWith('data:'))row[field]='vitrio://app/art/'+field+'/'+encodeURIComponent(row.id);
  }
  return row;
}
function catalogIndex(db){
  db.function('card',data=>JSON.stringify(summary(JSON.parse(data))));
  db.function('fold',normalize);
  if(db.prepare('PRAGMA user_version').get().user_version<4){
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY, data TEXT NOT NULL,
        type TEXT AS (json_extract(data,'$.type')), archived INTEGER AS (coalesce(json_extract(data,'$.archived'),0)),
        status TEXT AS (json_extract(data,'$.status')), title TEXT AS (json_extract(data,'$.title')));
      INSERT OR REPLACE INTO cards(id,data) SELECT id,card(data) FROM library;
      CREATE INDEX IF NOT EXISTS category_cards ON cards(type,archived,status);
      CREATE INDEX IF NOT EXISTS cache_date ON cache(saved);
      CREATE TABLE IF NOT EXISTS activity(id TEXT, at INTEGER, minutes INTEGER, units INTEGER);
      CREATE INDEX IF NOT EXISTS activity_by_date ON activity(at);
      CREATE INDEX IF NOT EXISTS activity_by_id ON activity(id);
      INSERT INTO activity SELECT l.id,e.value->>'at',e.value->>'minutes',e.value->>'units'
        FROM library l,json_each(l.data,'$.history') e;
      PRAGMA user_version=4;
      COMMIT;`);
  }
  db.exec(`CREATE TEMP TRIGGER card_insert AFTER INSERT ON library BEGIN
      INSERT OR REPLACE INTO cards(id,data) VALUES(new.id,card(new.data));
      INSERT INTO activity SELECT new.id,value->>'at',value->>'minutes',value->>'units' FROM json_each(new.data,'$.history'); END;
    CREATE TEMP TRIGGER history_update AFTER UPDATE ON library WHEN old.data->'history' IS NOT new.data->'history' BEGIN
      DELETE FROM activity WHERE id=old.id;
      INSERT INTO activity SELECT new.id,value->>'at',value->>'minutes',value->>'units' FROM json_each(new.data,'$.history'); END;
    CREATE TEMP TRIGGER card_update AFTER UPDATE ON library BEGIN
      UPDATE cards SET data=card(new.data) WHERE id=new.id; END;
    CREATE TEMP TRIGGER card_delete AFTER DELETE ON library BEGIN
      DELETE FROM cards WHERE id=old.id; DELETE FROM activity WHERE id=old.id; END;`);
  // Cache the Spanish natural order once per category. A write invalidates
  // the cached keys via the same transaction as the projection.
  db.exec(`CREATE TEMP TABLE revisions(type TEXT PRIMARY KEY, revision INTEGER);
    CREATE TEMP TRIGGER revision_insert AFTER INSERT ON cards BEGIN
      INSERT INTO revisions VALUES(new.type,1) ON CONFLICT(type) DO UPDATE SET revision=revision+1; END;
    CREATE TEMP TRIGGER revision_delete AFTER DELETE ON cards BEGIN
      INSERT INTO revisions VALUES(old.type,1) ON CONFLICT(type) DO UPDATE SET revision=revision+1; END;
    CREATE TEMP TRIGGER revision_update AFTER UPDATE ON cards
      WHEN old.title IS NOT new.title OR old.type IS NOT new.type OR old.archived IS NOT new.archived
        OR old.data->'franchise' IS NOT new.data->'franchise' OR old.data->'copies' IS NOT new.data->'copies'
      BEGIN
      INSERT INTO revisions VALUES(old.type,1) ON CONFLICT(type) DO UPDATE SET revision=revision+1;
      INSERT INTO revisions VALUES(new.type,1) ON CONFLICT(type) DO UPDATE SET revision=revision+1; END;`);
  const order=new Map(),collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
  function browse(type,page){
    const revision=db.prepare('SELECT revision FROM revisions WHERE type=?').get(type)?.revision||0;
    let data=order.get(type);
    if(data?.revision!==revision){
      const keys=db.prepare("SELECT id,title,json_extract(data,'$.franchise') AS franchise FROM cards WHERE type=? AND archived=0").all(type);
      keys.sort((a,b)=>collator.compare(a.title,b.title)||a.id.localeCompare(b.id));
      const shops=type==='game'?db.prepare("SELECT DISTINCT c.value->>'source' AS name FROM cards,json_each(cards.data,'$.copies') c WHERE cards.type='game'").all().map(c=>c.name):[];
      data={revision,ids:keys.map(k=>k.id),shops,franchises:[...new Set(keys.map(k=>k.franchise).filter(Boolean))].sort(collator.compare)};
      order.set(type,data);
    }
    const total=data.ids.length;
    const position=Math.min(Math.max(0,page),Math.max(0,Math.ceil(total/60)-1));
    const keys=data.ids.slice(position*60,position*60+60);
    const items=db.prepare('SELECT cards.data FROM json_each(?) AS p JOIN cards ON cards.id=p.value ORDER BY p.key LIMIT 60')
      .all(JSON.stringify(keys)).map(row=>JSON.parse(row.data));
    return {items,total,position,shops:data.shops,franchises:data.franchises};
  }
  return {
    browse,
    cards:type=>(type?db.prepare('SELECT data FROM cards WHERE type=?').all(type):db.prepare('SELECT data FROM cards').all()).map(row=>JSON.parse(row.data)),
    page:(ids,offset=0)=>{
      if(!Array.isArray(ids)||!Number.isSafeInteger(offset)||offset<0)throw Error('Página inválida.');
      return db.prepare(`SELECT library.data FROM (SELECT value FROM json_each(?) LIMIT 60 OFFSET ?) AS page
        JOIN library ON library.id=page.value`).all(JSON.stringify(ids),offset).map(row=>JSON.parse(row.data));
    },
    activity:(from,to)=>db.prepare('SELECT * FROM activity WHERE at>=? AND at<? ORDER BY at DESC').all(from,to)
  };
}
module.exports={catalogIndex,summary};
