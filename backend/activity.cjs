const {seriesProgress}=require('./series-progress.mjs');
const progressFields={anime:'watched',manga:'chaptersRead',book:'pagesRead'};
function amount(item){
  if(!item)return 0;
  if(item.type==='movie')return Number(item.status==='finished');
  if(item.type==='series')return seriesProgress(item).total;
  return item[progressFields[item.type]]||0;
}
function record(item,previous){
  const at=Date.now();
  const history=previous?.history||[];
  const units=amount(item)-((previous?.cycle||0)===(item.cycle||0)?amount(previous):0);
  return {...item,touched:at,history:units>0?[...history,{at,units}]:history};
}
function advance(store,api,id){
  const item=store.get('library',id);
  const field=progressFields[item?.type];
  if(!field)throw Error('No hay avance disponible.');
  const total=item[{book:'totalPages',anime:'total',manga:'totalChapters'}[item.type]];
  const value=item[field]+1;
  if(total&&value>total)return item;
  const saved=store.saveItem(record({...item,[field]:value,newEpisodes:false,status:value===total?'finished':'watching'},item));
  api.saveProgress(saved,item);
  return saved;
}
module.exports={record,advance};
