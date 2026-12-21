'use strict';
const fs = require('node:fs');
const { webmToOgg } = require('./ogg-opus.cjs');

// Runs on demand in the top frame. Only the incoming WebRTC audio track is recorded.
function prepareNote() {
  const Base = window.RTCPeerConnection;
  if (!Base || !MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return false;
  window.__museNote?.dispose();
  let player, track, recorder, timer, expiry;
  const restore = () => {
    if (window.RTCPeerConnection === NotePeer) window.RTCPeerConnection = Base;
  };
  const state = {
    ready: () => track?.readyState === 'live',
    stop() {
      if (recorder?.state === 'recording') recorder.stop();
    },
    dispose() {
      clearTimeout(timer);
      clearTimeout(expiry);
      restore();
      state.stop(); if (player) player.srcObject = null;
      if (window.__museNote === state) delete window.__museNote;
    },
    record() {
      if (!state.ready() || recorder?.state === 'recording') return null;
      clearTimeout(expiry);
      const stream = new MediaStream([track]);
      recorder = new MediaRecorder(stream, {mimeType:'audio/webm;codecs=opus', audioBitsPerSecond:64000});
      return new Promise((resolve,reject) => {
        recorder.ondataavailable = async e => {
          try { resolve(e.data.size && e.data.size <= 4000000 ? await e.data.arrayBuffer() : null); }
          catch (error) { reject(error); }
        };
        recorder.onerror = () => reject(Error('recording'));
        recorder.onstop = () => clearTimeout(timer);
        recorder.start();
        timer = setTimeout(state.stop,60000);
      });
    }
  };
  class NotePeer extends Base {
    constructor(...args) {
      super(...args);
      this.addEventListener('track',event => {
        if (window.__museNote !== state || track || event.track.kind !== 'audio') return;
        track = event.track;
        player = new Audio();
        player.muted = true;
        player.srcObject = new MediaStream([track]);
        player.play().catch(()=>{});
        restore();
        clearTimeout(expiry);
        track.addEventListener('ended',state.dispose,{once:true});
        this.addEventListener('connectionstatechange',()=>{
          if (['failed','closed'].includes(this.connectionState)) state.dispose();
        });
      });
    }
  }
  window.__museNote = state;
  window.RTCPeerConnection = NotePeer;
  expiry = setTimeout(state.dispose,120000);
  return true;
}

function attachNote(win,dialog) {
  const wc=win.webContents;
  const trusted=()=>!wc.isDestroyed() && wc.getURL().startsWith('https://muse.ai/');
  let busy=false, recording=false, generation=0;
  const ask=message=>dialog.showMessageBoxSync(win,{message,buttons:['Cancelar','Continuar'],cancelId:0,defaultId:0})===1;
  const show=message=>dialog.showMessageBoxSync(win,{message,buttons:['OK']});
  wc.on('did-start-navigation',(_,d)=>{if(d.isMainFrame&&!d.isSameDocument){generation++;recording=busy=false;}});
  wc.on('before-input-event',async (event,k)=>{
    if(k.type!=='keyDown'||k.isAutoRepeat||!k.control||!k.shift||k.key!=='F8'||!trusted())return;
    event.preventDefault();
    const current=generation;
    if(recording){wc.executeJavaScript('window.__museNote?.stop()').catch(()=>{});return;}
    if(busy)return;
    try {
      busy=true;
      const status=await wc.executeJavaScript('window.__museNote?.ready() ? 2 : window.__museNote ? 1 : 0');
      if(!trusted()||current!==generation)return;
      if(!status){
        if(!ask('Preparar uma gravação? Clique em Ligar no Muse nos próximos dois minutos. Quando conectar, use Ctrl+Shift+F8 para iniciar e novamente para salvar.'))return;
        if(trusted()&&current===generation&&!await wc.executeJavaScript('('+prepareNote.toString()+')()'))show('Gravação não suportada nesta janela.');
        return;
      }
      if(status===1){show('Aguardando áudio do Muse. Clique em Ligar antes de gravar.');return;}
      if(!ask('Gravar o áudio recebido do Muse por até 60 segundos? Pressione Ctrl+Shift+F8 para parar antes.'))return;
      if(!trusted()||current!==generation)return;
      recording=true;
      const bytes=await wc.executeJavaScript('window.__museNote?.record()');
      recording=false;
      if(!trusted()||current!==generation)return;
      if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>4000000)throw Error('audio');
      const {ogg,seconds}=webmToOgg(Buffer.from(bytes));
      if(!seconds||seconds>62)throw Error('duration');
      const file=dialog.showSaveDialogSync(win,{defaultPath:'Muse.ogg',filters:[{name:'Ogg Opus',extensions:['ogg']}]});
      if(file&&file.toLowerCase().endsWith('.ogg'))fs.writeFileSync(file,ogg);
    }catch{
      if(current===generation&&trusted())show('Não foi possível gravar o áudio do Muse. Confira a chamada e tente novamente.');
    }finally{if(current===generation){busy=false;recording=false;}}
  });
}
module.exports={attachNote,prepareNote};
