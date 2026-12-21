'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sha = data => require('node:crypto').createHash('sha256').update(data).digest('hex');
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8').replaceAll('\r\n','\n');

function transforms() {
  // Preserve the exact line endings used in the original 1.4.316 adapter.
  const adapter = read('adapter.inc').replace(/\n$/, '\r\n');
  const suffix = '\n;const OrcaDshBody=(()=>{\n/*'+read('LICENSE-DSH')+'*/\n'+read('controller.js')+'\n'+adapter+
    '\n})();function R6(props){return OrcaDshBody(props)}R6.dshContext=Z.createContext(false);\n';
  return [
    {name:'NativeChatView-BRan1CJ3.js', hash:'e796432a8b6e963fb6ed114721deae315c8c26af580be59c8a4783a9ad8d50a7',
     from:'function q0(e){', to:'function q0(e){return $.jsx(wa.dshContext.Provider,{value:e.session?.agent==="dsh"&&e.isVisible===true,children:$.jsx(OrcaSessionRows,e)})}function OrcaSessionRows(e){', suffix:''},
    {name:'structured-agent-session-delivery-notices-CtRN_mJz.js',hash:'ee552e66fb1723e26cfa9adb720ea88cca2b13c68f70cacd7d17a665cc8924d4',
     from:'function R6(e){',to:'function OrcaOriginalReasoning(e){',suffix}
  ];
}
module.exports = {transforms};
function once(text,from,to) {
  assert.equal(text.split(from).length,2,'Unexpected renderer structure');
  return text.replace(from,()=>to);
}
function replace(file,data) {
  const tmp=file+'.dsh-'+process.pid;
  fs.writeFileSync(tmp,data,{flag:'wx'});
  try { fs.renameSync(tmp,file); } finally { fs.rmSync(tmp,{force:true}); }
}
function main([mode,dir,consent]) {
  assert(['check','install','restore'].includes(mode) && dir,'Use check|install|restore <Orca directory>');
  if(mode==='install') assert.equal(consent,'--allow-microsoft-translation','Read README.md before enabling external translation');
  const root=path.resolve(dir,'resources'), archive=path.join(root,'app.asar');
  const before=fs.readFileSync(archive), len=before.readUInt32LE(12);
  const header=JSON.parse(before.subarray(16,16+len));
  const pkg=header.files['package.json'], start=8+before.readUInt32LE(4)+Number(pkg.offset);
  assert.equal(JSON.parse(before.subarray(start,start+pkg.size)).version,'1.4.316','Unsupported Orca version');
  const entries=header.files.out.files.renderer.files.assets.files;
  const changes=[];
  for(const {name,hash,from,to,suffix} of transforms()) {
    const file=path.join(root,'app.asar.unpacked/out/renderer/assets',name), meta=entries[name];
    assert(meta?.unpacked,'Unsupported renderer build');
    const old=fs.readFileSync(file), digest=sha(old);
    assert.equal(meta.size,old.length);
    assert.equal(meta.integrity.hash,digest);
    assert.deepEqual(meta.integrity.blocks,[digest]);
    let base=old.toString('utf8');
    if(digest!==hash) {
      assert(base.endsWith(suffix),'Unknown translation adapter');
      base=once(base.slice(0,base.length-suffix.length),to,from);
    }
    assert.equal(sha(base),hash,'Unexpected original renderer');
    const patched=once(base,from,to)+suffix;
    assert(old.equals(Buffer.from(base))||old.equals(Buffer.from(patched)));
    console.log(name,digest===hash?'original':'translated');
    if(mode==='check') continue;
    const data=Buffer.from(mode==='restore'?base:patched);
    if(old.equals(data)) continue;
    changes.push({file,old,data});
    meta.size=data.length;
    meta.integrity.hash=meta.integrity.blocks[0]=sha(data);
  }
  if(!changes.length) return;
  const index=Buffer.from(JSON.stringify(header));
  assert.equal(index.length,len,'ASAR header size would change');
  const data=Buffer.from(before);
  index.copy(data,16);
  changes.push({file:archive,old:before,data});
  const done=[];
  try {
    for(const item of changes) {
      assert(fs.readFileSync(item.file).equals(item.old),'File changed during operation');
      replace(item.file,item.data);
      done.push(item);
      assert(fs.readFileSync(item.file).equals(item.data));
    }
  } catch(error) {
    for(const item of done.reverse()) replace(item.file,item.old);
    throw error;
  }
}
if(require.main===module) main(process.argv.slice(2));
