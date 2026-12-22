const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createInbox}=require('../app/revive-inbox.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<60;i++){if(fn())return;await wait(50);}assert.fail('Timed out');}
test('Instant replies: batched metadata, draft, navigation, replay, pause, resume and relaunch',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'revive-inbox-'));
 let url='https://muse.ai/',busy=true;const messages=[];
 const options={root,url:()=>url,send:async(text,claim)=>{
   if(busy)return 'busy';
   assert(claim());messages.push(text);return 'sent';
 }};
 let inbox=createInbox(options);inbox.start();
 t.after(()=>{inbox.close();fs.rmSync(root,{recursive:true,force:true});});
 const dir=path.join(root,'MuseWindows','revive-events-v1');
 const signal=(char,age=0)=>{
   const {epoch}=JSON.parse(fs.readFileSync(path.join(dir,'control.json')));
   fs.writeFileSync(path.join(dir,epoch+'.c_0123456789abcdef.'+char.repeat(32)+'.audio.'+(Date.now()-age)+'.evt'),'');
 };
 assert.equal(inbox.state().enabled,false);
 assert(inbox.set(true));
 signal('b',700000);signal('a');signal('a',1);
 fs.writeFileSync(path.join(dir,'conversa-pessoal.evt'),'unsafe');
 await until(()=>inbox.state().hint==='Na fila');
 busy=false;url+='other';inbox.wake();
 await until(()=>inbox.state().hint==='Volte ao chat');
 assert.equal(messages.length,0);
 url='https://muse.ai/';inbox.wake();await until(()=>messages.length===1);
 assert(messages[0].includes('a'.repeat(32)));assert(!messages[0].includes('b'.repeat(32)));
 assert(!messages[0].includes('unsafe'));
 assert.equal(messages[0].split('a'.repeat(32)).length,2);
 signal('d');inbox.set(false);
 await wait(350);assert.equal(messages.length,1);
 inbox.close();inbox=createInbox(options);inbox.start();
 assert(!inbox.state().enabled);inbox.set(true);signal('c');
 await until(()=>messages.length===2);
 assert(!messages[1].includes('d'.repeat(32)));
});
