// Daily minima stay in the original currency of the offer.
function prices(store,{id,offers=[]}){
  if(!id||typeof id!=='string'||id.length>500)throw Error('Edición inválida.');
  const key='prices:'+id;
  const today=new Date().toLocaleDateString('sv-SE');
  const history=store.get('config',key)||[];
  for(const {currency,price} of offers){
    if(!/^[A-Z]{3}$/.test(currency)||price==null||price===''||!Number.isFinite(+price)||price<0)continue;
    const row=history.find(x=>x.date===today&&x.currency===currency);
    if(row)row.price=Math.min(row.price,+price);
    else history.push({date:today,currency,price:+price});
  }
  if(offers.length)store.put('config',key,history);
  return history;
}
module.exports={prices};
