const labels=['ENE','FEB','MAR','ABR','MAY','JUN','JUL','AGO','SEP','OCT','NOV','DIC'];
export function annualImage(year,summary,records){
 const canvas=document.createElement('canvas');
 canvas.width=1200;
 canvas.height=1440;
 const ctx=canvas.getContext('2d');
 const mint='#a4ebbc',ink='#101714',muted='#afc0b8',white='#f1f6ef';
 const rect=(x,y,w,h,r,fill)=>{
   ctx.fillStyle=fill;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();
 };
 const text=(value,x,y,size,color=white,weight=600,width=1040)=>{
   ctx.font=weight+' '+size+'px system-ui';ctx.fillStyle=color;
   ctx.fillText(String(value),x,y,width);
 };
 rect(0,0,1200,1440,0,ink);
 [46,32,54].forEach((h,i)=>rect(73+i*18,119-h,12,h,5,mint));
 text('Vitrio',148,116,45);
 text('MI BIBLIOTECA',865,110,26,mint);
 text('Mi año en obras',72,252,80);
 text(year,851,252,92,mint);
 const metrics=[['Días activos',summary.days],['Obras',summary.count],['Horas de juego',(summary.minutes/60).toLocaleString('es-MX',{maximumFractionDigits:1})]];
 metrics.forEach(([title,value],i)=>{
  const x=72+i*356;
  rect(x,328,340,176,24,'#1d2d26');
  text(title,x+28,382,27,muted);
  text(value,x+28,467,64,white,650,275);
 });
 text('Actividad por mes',72,608,40);
 const max=Math.max(1,...summary.months);
 summary.months.forEach((n,i)=>{
   const x=76+i*89,h=Math.max(4,n/max*222);
   rect(x,918-h,66,h,4,n===max?mint:'#43775e');
   text(n,x,899-h,23,white,600,70);
   text(labels[i],x,956,21,muted);
 });
 text('Mis obras con más actividad',72,1065,40);
 summary.top.forEach(([id,n],i)=>{
    const y=1140+i*70;
    text('0'+(i+1),73,y,27,mint);
    text(records.get(id)?.title||'',144,y,34,white,600,790);
    text(n+' reg.',975,y,25,muted,500,150);
 });
 if(!summary.top.length)text('Sin registros para este año',72,1150,32,muted);
 text('Actividad local   /   '+year,72,1377,23,muted,500);
 return canvas.toDataURL('image/png');
}
