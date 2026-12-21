'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {webmToOgg}=require('./ogg-opus.cjs');

// Only armed for a specific, locally approved transfer. No microphone or system sound.
function listen(){
  window.__reviveStop?.();
  const proto=HTMLMediaElement.prototype, original=proto.play;
  let active=true, busy=false, recorder, timer;
  const tip=document.createElement('button');
  tip.textContent='Revive • Toque o áudio desde o início ou use ⋯ → Baixar (.ogg)   |   Cancelar ×';
  tip.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);padding:12px 20px;background:#163337;color:#adffe7;border:1px solid #52eac7;border-radius:16px;z-index:2147483647;cursor:pointer';
  tip.onclick=()=>{window.__reviveResult='cancel';cleanup();};
  document.body.append(tip);
  const cleanup=()=>{
    tip.remove();
    active=false;
    clearTimeout(timer);
    if(proto.play===play)proto.play=original;
    document.removeEventListener('play',onplay,true);
    if(recorder?.state==='recording')recorder.stop();
    delete window.__reviveStop;
  };
  window.__reviveStop=cleanup;
  timer=setTimeout(cleanup,90000);
  async function publish(blob){
    if(!active||!blob.size||blob.size>4000000)return;
    const data=await blob.arrayBuffer();
    if(!active)return;
    let raw='';
    for(let i=0;i<data.byteLength;i+=16384)raw+=String.fromCharCode(...new Uint8Array(data.slice(i,i+16384)));
    window.__reviveResult=btoa(raw);
    cleanup();
  }
  async function take(el){
    if(!active||busy||!(el instanceof HTMLAudioElement)||el.srcObject||el.currentTime>0.6)return;
    busy=true;
    try{
      const url=el.currentSrc||el.src;
      if(/^(blob:|data:audio\/)/.test(url)){
        const blob=await (await fetch(url)).blob();
        if(await blob.slice(0,4).text()==='OggS'&&blob.size<=4000000)return await publish(blob);
      }
    }catch{}
    if(!active)return;
    try{
      if(el.currentTime>0.65||el.ended||el.duration>120)throw Error();
      const stream=el.captureStream();
      if(!stream.getAudioTracks().length)throw Error();
      const parts=[];
      recorder=new MediaRecorder(stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:64000});
      recorder.ondataavailable=e=>parts.push(e.data);
      recorder.onstop=()=>{if(active&&el.ended)publish(new Blob(parts));else busy=false;};
      const stop=()=>{if(recorder?.state==='recording')recorder.stop();};
      el.addEventListener('ended',stop,{once:true});
      el.addEventListener('pause',stop,{once:true});
      recorder.start();
    }catch{busy=false;}
  }
  function play(...args){
    const result=original.apply(this,args);
    result.then(()=>take(this),()=>{});
    return result;
  }
  function onplay(e){if(!e.target.paused)take(e.target);}
  delete window.__reviveResult;
  proto.play=play;
  document.addEventListener('play',onplay,true);
}
function normalize(buf){
  if(!buf.length||buf.length>4000000)throw Error();
  if(buf.toString('latin1',0,4)!=='OggS')buf=webmToOgg(buf).ogg;
  if(buf.length>4000000||buf.toString('latin1',28,36)!=='OpusHead'||!buf.includes(Buffer.from('OpusTags')))throw Error();
  return buf;
}
function attach(server,wc,port,activate){
  const key=crypto.randomBytes(32).toString('hex');
  const dir=path.join(process.env.LOCALAPPDATA,'MuseWindows');
  const file=path.join(dir,'revive-'+port+'.key');
  server.once('listening',()=>{
    try{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,key,{mode:0o600});}catch{}
  });
  let busy=false;
  return async(req,res)=>{
    if(req.method!=='POST'||req.headers.origin||req.headers.host!=='127.0.0.1:'+port||req.headers.authorization!=='Bearer '+key){
      res.writeHead(403);res.end();return;
    }
    const trusted=()=>!wc.isDestroyed()&&wc.getURL().startsWith('https://muse.ai/');
    if(busy||!trusted()){res.writeHead(409);res.end();return;}
    busy=true;
    const page=wc.getURL();
    let done=false;
    const close=()=>{
      if(done)return;
      done=true;
      clearInterval(timer);
      if(!wc.isDestroyed())wc.session.removeListener('will-download',download);
      if(trusted())wc.executeJavaScript('window.__reviveStop?.(); delete window.__reviveResult').catch(()=>{});
      busy=false;
      res.end();
    };
    function finish(data){
      if(done||!trusted()||wc.getURL()!==page)return close();
      try{
        const bytes=normalize(data);
        res.writeHead(200,{'Content-Type':'audio/ogg','Cache-Control':'no-store'});
        res.write(bytes);
      }catch{res.statusCode=422;}
      close();
    }
    function download(event,item,source){
      if(source!==wc||!trusted()||wc.getURL()!==page||!/[.]ogg$/i.test(item.getFilename())||item.getTotalBytes()>4000000)return;
      const target=path.join(dir,crypto.randomUUID()+'.ogg');
      item.setSavePath(target);
      item.on('updated',()=>{if(done||item.getReceivedBytes()>4000000)item.cancel();});
      item.once('done',(_,state)=>{
        try{if(!done&&state==='completed'&&fs.statSync(target).size<=4000000)finish(fs.readFileSync(target));}
        catch{}finally{fs.unlink(target,()=>{});}
      });
    }
    const until=Date.now()+90000;
    let reading=false;
    const timer=setInterval(async()=>{
      if(!trusted()||wc.getURL()!==page||Date.now()>until){res.statusCode=408;return close();}
      if(reading)return;
      reading=true;
      try{
        const data=await wc.executeJavaScript('typeof window.__reviveResult==="string" && window.__reviveResult.length<5400000 && window.__reviveResult');
        if(data==='cancel'){res.statusCode=409;close();}else if(data)finish(Buffer.from(data,'base64'));
      }catch{close();}finally{reading=false;}
    },350);
    res.once('close',close);
    wc.session.on('will-download',download);
    try{activate();await wc.executeJavaScript('('+listen.toString()+')()');}catch{close();}
  };
}
module.exports={attach,normalize,listen};
