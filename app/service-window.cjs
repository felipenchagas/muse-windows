'use strict';
const providers=[
  'accounts.google.com','accounts.google.co.uk','consent.google.com','login.microsoftonline.com',
  'login.live.com','account.live.com','login.microsoft.com','appleid.apple.com','account.apple.com',
  'github.com','slack.com','notion.so','notion.com','dropbox.com','box.com','atlassian.com',
  'canva.com','zoom.us','spotify.com','shopify.com','hubspot.com','salesforce.com',
  'linkedin.com','pinterest.com','tiktok.com','discord.com','auth.openai.com','x.com','twitter.com'
];
function serviceUrl(value){
  try{
    const u=new URL(value);
    return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
      providers.some(host=>u.hostname===host||u.hostname.endsWith('.'+host));
  }catch{return false;}
}
function watchPopup(popup){
  const wc=popup.webContents;
  let timer,shown=false;
  const fail=()=>{
    if(shown||popup.isDestroyed())return;
    shown=true;clearTimeout(timer);
    const {dialog}=require('electron');
    dialog.showMessageBox(popup,{type:'warning',title:'Muse Windows',message:'A conexão com o serviço não abriu.',
      detail:'Feche esta janela e tente conectar novamente pelo Muse. Se o serviço exigir um navegador externo, use o Muse no navegador.',
      buttons:['Fechar janela','Aguardar'],defaultId:1,cancelId:1}).then(({response})=>{
      if(!response&&!popup.isDestroyed())popup.close();
    }).catch(()=>{});
  };
  function arm(){
    clearTimeout(timer);
    timer=setTimeout(fail,25000);
    timer.unref?.();
  }
  arm();
  wc.on('did-start-loading',arm);
  wc.on('did-finish-load',()=>{
    if(!wc.getURL()||wc.getURL()==='about:blank')return;
    clearTimeout(timer);
    try{popup.setTitle('Muse  ·  '+new URL(wc.getURL()).hostname);}catch{}
  });
  wc.on('did-fail-load',(_,code,_message,_url,main)=>{if(main&&code!==-3)fail();});
  popup.once('closed',()=>clearTimeout(timer));
  return fail;
}
module.exports={serviceUrl,watchPopup};
