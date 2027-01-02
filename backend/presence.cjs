const net=require('node:net');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

function frame(op,object){
 const body=Buffer.from(JSON.stringify(object));
 const header=Buffer.alloc(8);
 header.writeUInt32LE(op);header.writeUInt32LE(body.length,4);
 return Buffer.concat([header,body]);
}

// User opt-in is local to this device. Do not copy it into portable settings.
function presence(store,connect=file=>net.createConnection(file)){
 let connection,state='En espera',key='';
 function disconnect(){
   const socket=connection;
   connection=null;key='';
   if(socket&&!socket.destroyed){
    socket.end(frame(1,{cmd:'SET_ACTIVITY',args:{pid:process.pid,activity:null},nonce:randomUUID()}));
    setTimeout(()=>socket.destroy(),500).unref();
   }
   state='En espera';
 }
 function refresh(sessions){
   const client=store.get('config','discord');
   const current=[...sessions].at(-1);
   if(!client||!current||store.settings().offline)return disconnect();
   const [id,start]=current;
   const title=store.get('library',id)?.title;
   if(!title)return disconnect();
   if(key===client+':'+id&&connection)return;
   disconnect();
   const endpoint=process.platform==='win32'?'\\\\?\\pipe\\discord-ipc-0':
      process.env.XDG_RUNTIME_DIR&&path.join(process.env.XDG_RUNTIME_DIR,'discord-ipc-0');
   if(!endpoint){state='Discord no disponible';return;}
   state='Conectando';
   let socket;
   try{socket=connect(endpoint);}catch{state='Discord no disponible';return;}
   connection=socket;key=client+':'+id;
   const fail=()=>{
    if(connection===socket){connection=null;key='';state='Discord no disponible. Revisa la aplicación y el ID.';}
    socket.destroy();
   };
   socket.once('error',fail);
   socket.once('close',fail);
   socket.setTimeout(5000,fail);
   socket.once('connect',()=>socket.write(frame(0,{v:1,client_id:client})));
   let buffer=Buffer.alloc(0);
   socket.on('data',chunk=>{
     if(socket!==connection)return;
     buffer=Buffer.concat([buffer,chunk]);
     while(buffer.length>=8){
       const op=buffer.readUInt32LE(),length=buffer.readUInt32LE(4);
       if(length>1024*1024)return fail();
       if(buffer.length<8+length)return;
       let res;
       try{res=JSON.parse(buffer.subarray(8,8+length));}catch{return fail();}
       buffer=buffer.subarray(8+length);
       if(op===2||res?.evt==='ERROR')return fail();
       if(op===3){socket.write(frame(4,res));continue;}
       if(res?.evt==='READY'){
         socket.write(frame(1,{cmd:'SET_ACTIVITY',nonce:randomUUID(),args:{pid:process.pid,
          activity:{details:('Jugando a '+title).slice(0,120),timestamps:{start:Math.floor(start/1000)}}}}));
       }else if(res?.cmd==='SET_ACTIVITY'){state='Actividad compartida';socket.setTimeout(0);}
     }
   });
 }
 return {refresh,disconnect,status:()=>({enabled:!!store.get('config','discord'),state})};
}
module.exports={presence,frame};
