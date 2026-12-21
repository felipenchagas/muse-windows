const test=require('node:test');
const assert=require('node:assert/strict');
const {MuseChat}=require('../app/muse-chat.cjs');
const {ShareController}=require('../app/share-controller.cjs');
const {officialAppDownload}=require('../app/muse-auth.cjs');
test('opt-in for auto-sharing',()=>{
  const controller=new ShareController({},()=>{},()=>{});
  assert.ok(!controller.enabled);
  controller.set(true);
  assert.equal(controller.enabled,true);
  controller.set(false);
  assert.equal(controller.enabled,false);
});
test('MCP preserves a draft and refuses the login page',async()=>{
  const wc={getURL:()=> 'https://muse.ai/', executeJavaScript:async()=>({ok:false,error:'rascunho'})};
  await assert.rejects(new MuseChat(wc).send('test'),/rascunho/);
  await assert.rejects(new MuseChat({...wc,getURL:()=> 'https://auth.muse.ai/'}).send('test'),/Entre/);
});
test('Restringe o bloqueio aos caminhos do instalador oficial',()=>{
  assert.equal(officialAppDownload('https://muse.ai/api/hatch/app-download/mac'),true);
  assert.equal(officialAppDownload('https://muse.ai/app-download/windows'),true);
  assert.equal(officialAppDownload('https://muse.ai/api/hatch/attachments/42'),false);
  assert.equal(officialAppDownload('https://muse.ai/conversation'),false);
  assert.equal(officialAppDownload('https://github.com/felipenchagas/muse-windows/releases/latest/download/MuseLauncher.exe'),false);
});

test('provider login is allowed only in isolated service popups including initial about:blank',()=>{
  const {MuseAuth}=require('../app/muse-auth.cjs');
  const {EventEmitter}=require('node:events');
  const wc=()=>Object.assign(new EventEmitter(),{setWindowOpenHandler(fn){this.open=fn;}});
  const main=wc(),child=wc(),owner={};
  const auth=Object.assign(Object.create(MuseAuth.prototype),{owner,popups:new Set()});
  auth.attach(main);
  const allow=main.open({url:'about:blank'});
  assert.equal(allow.action,'allow');
  assert.equal(allow.overrideBrowserWindowOptions.webPreferences.sandbox,true);
  assert.equal(allow.overrideBrowserWindowOptions.webPreferences.nodeIntegration,false);
  const popup=Object.assign(new EventEmitter(),{webContents:child,setMenu(){}});
  main.emit('did-create-window',popup);
  const blocked=(target,url)=>{let stop=false;target.emit('will-navigate',{preventDefault(){stop=true}},url);return stop;};
  for(const url of ['https://accounts.google.com/o/oauth2/v2/auth','https://login.microsoftonline.com/common/oauth2','https://www.notion.so/login']){
    assert.equal(blocked(main,url),true);
    assert.equal(blocked(child,url),false);
    assert.equal(main.open({url}).action,'allow');
  }
  assert.equal(blocked(child,'https://muse.ai/callback'),false);
  for(const url of ['javascript:void(0)','file:///C:/test','https://accounts.google.com.invalid','http://accounts.google.com','https://muse.ai/download-app']){
    assert.equal(main.open({url}).action,'deny');
  }
  popup.emit('closed');
  assert.equal(auth.popups.size,0);
});
