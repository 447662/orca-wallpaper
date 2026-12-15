import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

test('first run, portable paths, patch, integrity, restore', async t => {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'orca-wallpaper-test-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const app=path.join(temp,'Orca 程序'), dir=path.join(temp,'plugin');
  const assets=path.join(app,'resources/app.asar.unpacked/out/renderer/assets');
  fs.mkdirSync(assets,{recursive:true});
  fs.mkdirSync(path.join(dir,'theme'),{recursive:true});
  for(const name of ['settings.mjs','sidebar-wallpaper.mjs','sidebar-wallpaper.css'])
    fs.copyFileSync(new URL('../'+name,import.meta.url),path.join(dir,name));
  const settings=await import(pathToFileURL(path.join(dir,'settings.mjs')));
  settings.updateTheme({slot:0,live:true});
  for(const mode of ['light','dark']){
    const theme=JSON.parse(fs.readFileSync(path.join(dir,'theme',mode+'.json')));
    assert.equal(theme.background.size,'cover');
    assert.equal(theme.background.path,'wallpaper-0.jpg');
  }
  fs.writeFileSync(path.join(dir,'machine.json'),JSON.stringify({orcaDir:app}));
  fs.writeFileSync(path.join(app,'Orca.exe'),'');
  const route=randomBytes(24).toString('hex');
  fs.writeFileSync(path.join(dir,'stream-id'),route);
  const name='client-fixture.css', js='use-reduce-visual-effects-test.js';
  const contents={
    [name]:'[data-theme-background]{--orca-theme-background-opacity:1;}'+ ' '.repeat(19000),
    [js]:' '.repeat(1000)+'let i={},a=`\${i.color??``}|${i.symbolColor??``}`;a!==ji&&(window.api.ui.syncWindowChrome(ri(),i))'
  };
  const files={};
  for(const [file,text] of Object.entries(contents)){
    fs.writeFileSync(path.join(assets,file),text);
    const hash=createHash('sha256').update(text).digest('hex');
    files[file]={size:Buffer.byteLength(text),unpacked:true,integrity:{algorithm:'SHA256',hash,blocks:[hash]}};
  }
  const pkg=Buffer.from(JSON.stringify({name:'orca',version:'1.4.309'}));
  const header=Buffer.from(JSON.stringify({files:{'package.json':{offset:'0',size:pkg.length},out:{files:{renderer:{files:{assets:{files}}}}}}}));
  const prefix=Buffer.alloc(16);
  prefix.writeUInt32LE(header.length+8,4);
  prefix.writeUInt32LE(header.length,12);
  const archive=path.join(app,'resources/app.asar');
  const raw=Buffer.concat([prefix,header,pkg]);
  fs.writeFileSync(archive,raw);
  const run=(...args)=>execFileSync(process.execPath,['sidebar-wallpaper.mjs',...args],{cwd:dir,encoding:'utf8',stdio:'pipe'});
  run();
  const css=fs.readFileSync(path.join(assets,name),'utf8');
  assert.ok(css.includes(route) && !css.includes('__STREAM_ID__'));
  assert.match(css,/box-shadow: none !important/);
  assert.match(fs.readFileSync(path.join(assets,js),'utf8'),/--orca-clear-caption/);
  run();
  assert.match(run('--check'),/archiveNeedsWrite: false/);
  run('--restore');
  assert.deepEqual(fs.readFileSync(archive),raw);
  for(const [file,text] of Object.entries(contents))assert.equal(fs.readFileSync(path.join(assets,file),'utf8'),text);
  fs.appendFileSync(path.join(assets,name),'external');
  assert.throws(()=>run(),/integrity/);
});
