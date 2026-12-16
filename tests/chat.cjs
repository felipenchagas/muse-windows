const test=require('node:test');
const assert=require('node:assert/strict');
const {MuseChat}=require('../app/muse-chat.cjs');
const {ShareController}=require('../app/share-controller.cjs');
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
