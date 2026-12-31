import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

for(const variant of ['original','renamed','unsupported','small']) test('patch, integrity, restore: '+variant, async t => {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'orca-wallpaper-test-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const app=path.join(temp,'Orca 绋嬪簭'), dir=path.join(temp,'plugin');
  const assets=path.join(app,'resources/app.asar.unpacked/out/renderer/assets');
  fs.mkdirSync(assets,{recursive:true});
  fs.mkdirSync(path.join(dir,'theme'),{recursive:true});
  for(const name of ['runtime.mjs','settings.mjs','sidebar-wallpaper.mjs','sidebar-wallpaper.css'])
    fs.copyFileSync(new URL('../'+name,import.meta.url),path.join(dir,name));
  const settings=await import(pathToFileURL(path.join(dir,'settings.mjs')));
  settings.updateTheme({slot:0,live:true});
  for(const mode of ['light','dark']){
    const theme=JSON.parse(fs.readFileSync(path.join(dir,'theme',mode+'.json')));
    assert.equal(theme.background.size,'cover');
    assert.equal(theme.background.path,'wallpaper-0.jpg');
  }
  const original=path.join(dir,'theme','wallpaper-0.jpg');
  fs.writeFileSync(original,'test image');
  const alias='preview-0-pa37-pb9.jpg';
  settings.updateTheme({slot:0,live:true},{...settings.readSettings(),filePreviewAlpha:37,filePreviewBlur:9});
  for(const mode of ['light','dark'])
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'theme',mode+'.json'))).background.path,alias);
  assert.equal(fs.readFileSync(path.join(dir,'theme',alias),'utf8'),'test image');
  settings.updateTheme({slot:0,live:true});
  assert.ok(!fs.existsSync(path.join(dir,'theme',alias)) && fs.existsSync(original));
  for(const port of [38281,37281,36281,39281,9999]){
    fs.writeFileSync(path.join(dir,'live-status.json'),JSON.stringify({port}));
    settings.updateTheme({slot:0,live:true});
    const expected = port===39281 || port===9999 ? 'wallpaper-0.jpg' : `preview-0-port${port}-pa0-pb0.jpg`;
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'theme','dark.json'))).background.path,expected);
    assert.deepEqual(fs.readdirSync(path.join(dir,'theme')).filter(n=>n.startsWith('preview-')),expected.startsWith('preview-')?[expected]:[]);
  }
  const custom = settings.normalizeSettings({settingsAlpha:20,settingsBlur:4,landingAlpha:45,
    bubbleAlpha:0,bubbleBlur:0,projectBlur:5,paneAlpha:60,terminalAlpha:31,terminalBlur:8,
    browserAlpha:24,browserBlur:7,emulatorAlpha:53,emulatorBlur:15,glassSettingsCardsClear:true});
  const imageName = () => JSON.parse(fs.readFileSync(path.join(dir,'theme','light.json'))).background.path;
  settings.updateTheme({slot:0,live:true},custom);
  assert.equal(imageName(),'preview-0-swa20-swb4-lda45-bua0-bub0-pjb5-pna60-tma31-tmb8-bra24-brb7-ema53-emb15-cc1-pa0-pb0.jpg');
  settings.updateTheme({slot:0,live:true},{...custom,glassSettingsWindowClear:true});
  assert.ok(!imageName().includes('-sw'));
  settings.updateTheme({slot:0,live:true},{...custom,catalogBarAlpha:24,catalogBarBlur:7,catalogCardAlpha:53,catalogCardBlur:15});
  const catalog=imageName();
  assert.ok(catalog.includes('-mba24-mbb7-mca53-mcb15-cc1-'));
  settings.updateTheme({slot:0,live:true},settings.normalizeSettings({automationPageAlpha:11,automationPageBlur:2,taskPageAlpha:22,taskPageBlur:4,artifactPageAlpha:33,artifactPageBlur:6,pluginPageAlpha:44,pluginPageBlur:8,skillPageAlpha:55,skillPageBlur:10}));
  const pages=imageName();
  assert.ok(pages.includes('-ua11-ub2-va22-vb4-wa33-wb6-xa44-xb8-ya55-yb10-'));
  const inks=settings.normalizeSettings({browserTextColor:'#123456', emulatorTextColor:'#789abc', terminalTextColor:'#def001'});
  settings.updateTheme({slot:0,live:true},inks);
  const colored=imageName();
  assert.ok(!fs.existsSync(path.join(dir,'theme',pages)));
  assert.ok(!fs.existsSync(path.join(dir,'theme',catalog)));
  assert.ok(colored.includes('-G1H2I3J4K5L6-M7N8O9PAQBRC-SDTEUFV0W0X1-'));
  assert.equal(settings.normalizeSettings({browserTextColor:'bad'}).browserTextColor,'');
  settings.updateTheme({slot:0,live:true});
  assert.ok(!fs.existsSync(path.join(dir,'theme',colored)));
  assert.equal(imageName(),'wallpaper-0.jpg');
  assert.equal(settings.normalizeSettings({bubbleAlpha:101}).bubbleAlpha,18);

  fs.writeFileSync(path.join(dir,'machine.json'),JSON.stringify({orcaDir:app}));
  fs.writeFileSync(path.join(app,'Orca.exe'),'');
  const route=randomBytes(24).toString('hex');
  fs.writeFileSync(path.join(dir,'stream-id'),route);
  const name=variant==='renamed'?'I18nProvider-fixture.css':'client-fixture.css', js='use-reduce-visual-effects-test.js';
  const chat='structured-agent-session-delivery-notices-test.js';
  const visual='bot-item-status-name-test.js';
  const contents={
    [visual]:' '.repeat(12000)+'function frame(v){return {className:`group/visual bg-chat-canvas`,srcDoc:v.srcDoc,sandbox:`allow-scripts`,referrerPolicy:`no-referrer`}}',
    [chat]:' '.repeat(20000)+'function render(e,N){return [[function(e){return ""}(e.proof)].join(``),{variables:TR(N.current.theme.tokens),displayMode:N.current.displayMode}]}',
    [name]:'[data-theme-background]{--orca-theme-background-opacity:1;}'+ ' '.repeat(variant==='small'?19000:700000),
    [js]:' '.repeat(1000)+'let i={},a=`\${i.color??``}|${i.symbolColor??``}`;a!==ji&&(ji=a,window.api.ui.syncWindowChrome(ri(),i))'
  };
  const terminal='terminal-unicode-provider-test.js';
  contents[terminal]=' '.repeat(20000)+'function apply(t,_){_&&!Ol(t.terminal.options.theme,_)&&(t.terminal.options.theme=_)}';
  if(variant==='renamed') {
    contents[js]=contents[js].replace(',a=', ';let a=').replaceAll(/\bi\b/g,'z').replaceAll(/\ba\b/g,'q').replaceAll('ji','Zx').replace('ri()','Rx()');
    contents[chat]=contents[chat].replaceAll(/\bN\b/g,'M').replace('TR(', 'oz(').replace('{variables:', '{theme:{variables:').replace(',displayMode:', '},displayMode:');
    contents[terminal]=contents[terminal].replaceAll('_','v').replaceAll(/\bt\b/g,'p').replace('Ol','Fx');
    contents['unused.css']=contents[name];
  }
  if(variant==='unsupported') contents[js]=contents[js].replace('syncWindowChrome','differentChrome');
  const files={};
  for(const [file,text] of Object.entries(contents)){
    fs.writeFileSync(path.join(assets,file),text);
    const hash=createHash('sha256').update(text).digest('hex');
    files[file]={size:Buffer.byteLength(text),unpacked:true,integrity:{algorithm:'SHA256',hash,blocks:[hash]}};
  }
  const pkg=Buffer.from(JSON.stringify({name:'orca',version:variant==='renamed'?'1.4.999':'1.4.309'}));
  const rendererFiles={assets:{files}};
  if(variant==='renamed') {
    const html=`<link href="./assets/${name}" rel="stylesheet"><link rel="preload" href="./assets/unused.css">`;
    const hash=createHash('sha256').update(html).digest('hex');
    fs.writeFileSync(path.join(assets,'../index.html'),html);
    rendererFiles['index.html']={unpacked:true,size:Buffer.byteLength(html),integrity:{algorithm:'SHA256',hash,blocks:[hash]}};
  }
  const header=Buffer.from(JSON.stringify({files:{'package.json':{offset:'0',size:pkg.length},out:{files:{renderer:{files:rendererFiles}}}}}));
  const prefix=Buffer.alloc(16);
  prefix.writeUInt32LE(header.length+8,4);
  prefix.writeUInt32LE(header.length,12);
  const archive=path.join(app,'resources/app.asar');
  const raw=Buffer.concat([prefix,header,pkg]);
  fs.writeFileSync(archive,raw);
  const run=(...args)=>execFileSync(process.execPath,['sidebar-wallpaper.mjs',...args],{cwd:dir,encoding:'utf8',stdio:'pipe'});
  if(variant==='small'){
    assert.throws(()=>run('--startup'),/ASAR header size would change/);
    assert.deepEqual(fs.readFileSync(archive),raw);
    assert.equal(fs.readFileSync(path.join(assets,name),'utf8'),contents[name]);
    return;
  }
  if(variant==='unsupported')assert.throws(()=>run('--startup'),e=>e.status===3);
  else assert.match(run('--startup'),/changed: true/);
  const css=fs.readFileSync(path.join(assets,name),'utf8');
  assert.match(css, /\[style\*="--worktree-sidebar:"\]\s+\[data-app-left-column\]\s*\{[^}]*--orca-wallpaper-sidebar-alpha: 0%;[^}]*--orca-wallpaper-sidebar-panel-alpha: 0%;[^}]*var\(--wallpaper-surface\)/);
  assert.match(css, /\[data-thread-list-row\]\.bg-worktree-sidebar,[^{]+\[data-worktree-sticky-header\][^{]+\{\s*background: transparent !important/);
  const renderer=fs.readFileSync(path.join(assets,chat),'utf8');
  const visualJs=fs.readFileSync(path.join(assets,visual),'utf8');
  const frame=active=>new Function('document',visualJs+'\nreturn frame')({documentElement:{matches:()=>active}});
  const input={srcDoc:'<html><head></head><body>diagram</body></html>'};
  assert.equal(frame(false)(input).srcDoc,input.srcDoc);
  assert.equal(frame(true)(input).sandbox,'allow-scripts');
  assert.match(frame(true)(input).srcDoc,/background-color:transparent!important/);
  assert.ok(css.includes('[data-native-chat-code-block]') && css.includes('[class~="group/visual"] .bg-chat-canvas'));
  const terminalJs=fs.readFileSync(path.join(assets,terminal),'utf8');
  assert.match(terminalJs,/const wpInkTheme=__wpTerminalInk/);
  new Function(terminalJs);
  const render=new Function(variant==='renamed'?'oz':'TR',renderer+'\nreturn render')(tokens=>tokens);
  const [doc,ctx]=render({proof:'test'},{current:{theme:{tokens:{}},displayMode:'fullscreen'}});
  assert.match(doc,/data-wp-output-card/);
  assert.match(doc,/ui\/notifications\/host-context-changed/);
  assert.deepEqual((ctx.theme??ctx).variables,{});
  for(const port of [39281,38281,37281,36281])assert.ok(css.includes(`127.0.0.1:${port}/${route}`));
  assert.ok(css.includes(route) && !css.includes('__STREAM_ID__'));
  assert.ok(css.includes('"-pa37-"]{--orca-wallpaper-preview-alpha:37%}'));
  assert.ok(css.includes('"-pb9.jpg"]{--orca-wallpaper-preview-blur:9px}'));
  assert.match(css,/box-shadow: none !important/);
  const result=run('--check');
  assert.match(result,/previewRulesInstalled: true/);
  assert.match(result,/previewTransparency: 100/);
  assert.match(result,/previewBlur: 0/);
  const companion=path.join(dir,'sidebar-wallpaper.css');
  const saved=fs.readFileSync(companion,'utf8');
  for (const type of ['browser', 'simulator'])
    assert.ok(css.includes(`[data-active-content-type="${type}"]`));
  assert.ok(css.includes('[data-tab-group-body-id]:empty'));
  fs.writeFileSync(companion,saved.replace('[data-tab-group-body-id]:has(.bg-editor-surface', '[data-file-preview]:has(.bg-editor-surface'));
  assert.throws(()=>run('--check'),/Outdated preview CSS/);
  assert.equal(fs.readFileSync(path.join(assets,name),'utf8'),css);
  fs.writeFileSync(companion,saved);
  const module=fs.readFileSync(path.join(assets,js),'utf8');
  if(variant==='unsupported'){
    assert.match(result,/captionStatus: 'unsupported'/);
    assert.match(result,/match: false/);
    assert.equal(module,contents[js]);
  }else{
    assert.match(result,/captionStatus: 'installed'/);
    assert.match(result,/match: true/);
    assert.match(module,/--orca-clear-caption/);
    assert.ok(module.includes((variant==='renamed'?'z':'i')+'.color="#00000000"'));
    new Function(module);
  }
  if(variant!=='unsupported')assert.match(run('--startup'),/changed: false/);
  assert.match(run('--check'),/archiveNeedsWrite: false/);
  run('--restore');
  assert.deepEqual(fs.readFileSync(archive),raw);
  for(const [file,text] of Object.entries(contents))assert.equal(fs.readFileSync(path.join(assets,file),'utf8'),text);
  fs.appendFileSync(path.join(assets,name),'external');
  assert.throws(()=>run(),/integrity/);
});

test('market panel explains setup and reads the companion settings', async t => {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'orca-market-test-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const home=path.join(temp,'orca-wallpaper');
  const run=()=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',`
    import activate from './market.mjs';
    const handlers={};
    await activate({panels:{handle:(key,fn)=>handlers[key]=fn}});
    try {console.log(JSON.stringify(handlers.read().settings.wallpaper))}
    catch(err) {console.log(JSON.stringify(err.message))}
  `],{cwd:new URL('../',import.meta.url),env:{...process.env,USERPROFILE:temp,HOME:temp},encoding:'utf8'}));
  assert.match(run(),/INSTALL.md/);
  if(process.platform!=='win32')return;
  for(const file of ['machine.json','stream-id','theme/light.json','theme/dark.json','live.py','.venv/Scripts/pythonw.exe']){
    fs.mkdirSync(path.dirname(path.join(home,file)),{recursive:true});
    fs.writeFileSync(path.join(home,file),'{}');
  }
  fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({wallpaper:47}));
  assert.equal(run(),47);
});
