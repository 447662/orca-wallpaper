import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const machine = JSON.parse(fs.readFileSync(path.join(directory,'machine.json'),'utf8').replace(/^\uFEFF/, ''));
if(!path.isAbsolute(machine.orcaDir) || !fs.existsSync(path.join(machine.orcaDir,'Orca.exe')))throw Error('Check machine.json orcaDir');
const app=fs.realpathSync(machine.orcaDir);
const assets = path.join(app,'resources/app.asar.unpacked/out/renderer/assets');
const archive = path.join(app,'resources/app.asar');
const packageBytes = fs.readFileSync(archive);
const originalArchive = Buffer.from(packageBytes);
const headerLength = packageBytes.readUInt32LE(12);
const header = JSON.parse(packageBytes.subarray(16, 16 + headerLength));

const files=header.files, pkg=files['package.json'], start=8+packageBytes.readUInt32LE(4)+Number(pkg.offset);
const {version,name}=JSON.parse(packageBytes.subarray(start,start+pkg.size));
if(!/^\d+\.\d+\.\d+$/.test(version)||!name.toLowerCase().includes('orca')) throw Error('Unexpected Orca package');
// Bundlers can rename the entry chunk. Require a unique theme stylesheet loaded by the renderer.
const renderer=files.out.files.renderer.files;
const indexMeta=renderer['index.html'];
let linked;
if(indexMeta){
  const html=indexMeta.unpacked ? fs.readFileSync(path.join(assets,'../index.html')) :
    packageBytes.subarray(8+packageBytes.readUInt32LE(4)+Number(indexMeta.offset),8+packageBytes.readUInt32LE(4)+Number(indexMeta.offset)+indexMeta.size);
  if(html.length!==indexMeta.size || indexMeta.integrity?.algorithm!=='SHA256' || createHash('sha256').update(html).digest('hex')!==indexMeta.integrity.hash) throw Error('Renderer index integrity mismatch');
  linked=new Set([...html.toString().matchAll(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*\bhref=["'](?:\.?\/)?assets\/([\w.-]+\.css)(?:[?#][^"']*)?["']/gi)].map(m=>m[1]));
}
const candidates=Object.entries(renderer.assets.files).filter(([key,meta])=>{
  if(!meta.unpacked || !/^[\w.-]+\.css$/.test(key) || (linked && !linked.has(key))) return false;
  const bytes=fs.readFileSync(path.join(assets,key));
  return bytes.includes('data-theme-background') && bytes.includes('--orca-theme-background-opacity');
}).map(([key])=>key);
if(candidates.length!==1) throw Error(`Expected one Orca theme stylesheet, found ${candidates.length}`);
const cssName=candidates[0],css=path.join(assets,cssName);
const entry = files.out.files.renderer.files.assets.files[cssName];
const store=path.join(directory,'builds',version,cssName);
fs.mkdirSync(store,{recursive:true});
const backup=path.join(store,'original.css');

const { readSettings, surfaces } = await import('./settings.mjs');
const settings = readSettings();
let overlayText = fs.readFileSync(path.join(directory, 'sidebar-wallpaper.css'), 'utf8');
overlayText=overlayText.replace(/--orca-wallpaper-titlebar-blur: [\d.]+px;/, '--orca-wallpaper-titlebar-blur: '+settings.titlebarBlur+'px;')
  .replace(/--orca-wallpaper-titlebar-alpha: [\d.]+%;/, '--orca-wallpaper-titlebar-alpha: '+settings.titlebarAlpha+'%;');
const route=fs.readFileSync(path.join(directory,'stream-id'),'utf8').trim();
if(!/^[a-f0-9]{48}$/.test(route))throw Error('Invalid local stream-id');
overlayText=overlayText.replaceAll('__STREAM_ID__',route);
const glass={
  'glass-tint':settings.glassTint,'glass-border':settings.glassBorder*100+'%',
  'glass-blur':settings.glassBlur+'px',scrim:settings.scrim,
  'hover-alpha':settings.hoverCardAlpha+'%','hover-blur':settings.hoverCardBlur+'px',
};
for(const [key,value] of Object.entries(glass)){
  const prop='--orca-wallpaper-'+key;
  overlayText=overlayText.replace(new RegExp(prop+': [^;]+;'),prop+': '+value+';');
}
if(settings.followTextTheme) overlayText=overlayText.replace(/\/\* Wallpaper text controls \*\/[\s\S]*?\/\* End wallpaper text controls \*\//,'');
const shadow=settings.textShadow ? `0 1px ${settings.shadowBlur}px color-mix(in srgb, ${settings.shadowColor} ${settings.shadowStrength}%, transparent)` : 'none';
overlayText=overlayText.replaceAll('__SHADOW_RULE__',shadow).replaceAll('__ICON__',settings.iconFollowPrimary?'var(--wp-main)':settings.iconColor);
if (/__[A-Z0-9_]+__/.test(overlayText)) throw new Error('Unresolved wallpaper text style setting');
// A normal wallpaper URL resets every surface to its CSS defaults.
overlayText+='\n:root[data-theme-background][style*="local.wallpaper-engine-sync/preview-"]{';
// Decode independent colors without adding unsupported Orca theme tokens.
for (const [index, name] of ['browser','emulator','terminal'].entries()) {
  const digits = Array.from({length:6}, (_,j)=>String.fromCharCode(71+index*6+j));
  for (const key of digits) for(let v=0;v<16;v++)
    overlayText+='&[style*="'+key+v.toString(16).toUpperCase()+'"]{--w'+key+':'+v+'}';
  const rgb=[0,2,4].map(i=>'calc(var(--w'+digits[i]+') * 16 + var(--w'+digits[i+1]+'))');
  overlayText+='&[style*="-'+digits[0]+'"]{--wp-'+name+'-ink:rgb('+rgb.join(' ')+')}';
}
for (const [key,prop,max,unit,end] of [['pa','alpha',100,'%','-'],['pb','blur',60,'px','.jpg']]) {
  for(let n=0;n<=max;n++) overlayText+=`&[style*="-${key}${n}${end}"]{--orca-wallpaper-preview-${prop}:${n}${unit}}`;
}
for (const [name, code] of Object.entries(surfaces)) {
  for (const [suffix, prop, max, unit] of [['a','alpha',100,'%'],['b','blur',60,'px']]) {
    // Compact generated rules without changing the readable template.
    const variable = '--' + String.fromCharCode(65 + Object.keys(surfaces).indexOf(name)) + suffix;
    overlayText = overlayText.replaceAll(`--wp-${name}-${prop}`, variable);
    for (let n=0; n<=max; n++)
      overlayText+=`&[style*=-${code}${suffix}${n}-]{${variable}:${n}${unit}}`;
  }
}
overlayText+='}';
// A stale companion stylesheet can otherwise match its own outdated patch.
const previewRules = [
  '[data-tab-group-body-id]:has(.bg-editor-surface, [data-editor-actions-trigger])',
  'var(--orca-wallpaper-preview-alpha)', 'blur(var(--orca-wallpaper-preview-blur))',
  '.cm-editor', '.monaco-editor', '.bg-editor-surface [class~="bg-muted/20"]'
];
function hasPreviewRules(css) {
  return previewRules.every(rule => css.includes(rule));
}
if (!process.argv.includes('--restore') && !hasPreviewRules(overlayText)) {
  throw Error('Outdated preview CSS. Update the complete companion directory from the same release.');
}
const overlay = Buffer.from(overlayText.replace(/^[ \t]+/gm, ''));
const current = fs.readFileSync(css);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

if(!entry.unpacked || entry.integrity?.algorithm!=='SHA256' || entry.size!==current.length || entry.integrity.hash!==sha(current) || entry.integrity.blocks?.length!==1 || entry.integrity.blocks[0]!==sha(current)) throw Error('Invalid stylesheet integrity');
if(!fs.existsSync(backup) && (current.includes('Orca Wallpaper Engine sidebar integration') || !current.includes('data-theme-background') || !current.includes('--orca-theme-background-opacity'))) throw Error('Incompatible original CSS');
const originalHash=fs.existsSync(backup)?JSON.parse(fs.readFileSync(path.join(store,'baseline.json'))).hash:sha(current);
if(!fs.existsSync(backup)) fs.writeFileSync(path.join(store,'baseline.json'),JSON.stringify({hash:originalHash}));
if (sha(current) === originalHash && !fs.existsSync(backup)) {
  fs.copyFileSync(css, backup, fs.constants.COPYFILE_EXCL);
}
const original = fs.readFileSync(backup);
if (sha(original) !== originalHash) throw new Error('Orca CSS backup does not match build');
const modified = Buffer.concat([original, Buffer.from('\n'), overlay]);
const history=path.join(store,'managed.json');
const managedCurrent=fs.existsSync(history) && current.subarray(0,original.length).equals(original) && JSON.parse(fs.readFileSync(history)).hash===sha(current);
if (!current.equals(original) && !current.equals(modified) && !managedCurrent) {
  throw new Error('Orca CSS changed outside this integration');
}
const desired = process.argv.includes('--restore') ? original : modified;

// Chromium serves even unpacked assets using the length stored in the ASAR index.
// Updating this one entry keeps offsets of packed files and the archive layout intact.

// Orca composites caption colors to opaque RGB before notifying Electron.
// Keep native controls and change only the fill for this wallpaper theme.
let captionStatus='unsupported';
function captionPatch() {
  const files=header.files.out.files.renderer.files.assets.files;
  const names=Object.keys(files).filter(k=>/^use-reduce-visual-effects-[\w-]+\.js$/.test(k));
  if(names.length!==1)return null;
  const name=names[0],meta=files[name],file=path.join(assets,name);
  if(!meta.unpacked)return null;
  const before=fs.readFileSync(file);
  if(before.length!==meta.size || meta.integrity?.hash!==sha(before) || meta.integrity.blocks.length!==1 || meta.integrity.blocks[0]!==sha(before))throw Error('Unexpected caption module integrity');
  const originalPath=path.join(store,name+'.original');
  const source=fs.existsSync(originalPath)?fs.readFileSync(originalPath):before;
  const text=source.toString('utf8');
  // Accept renamed minifier locals but only a unique color cache immediately
  // guarding a native sync with that same object. Leave other builds alone.
  const pattern=/(?:,|\blet )([$\w]+)=`\$\{([$\w]+)\.color\?\?``\}\|\$\{\2\.symbolColor\?\?``\}`;\1!==([$\w]+)&&\(\3=\1,window\.api\.ui\.syncWindowChrome\([$\w]+\(\),\2\)\)/g;
  const hits=[...text.matchAll(pattern)];
  if(hits.length!==1 || text.includes('_clearCaption='))return null;
  const [needle,,color]=hits[0];
  const prefix=text.slice(0,hits[0].index);
  const root=prefix.slice(-600).match(/(?:let |var |const )([$\w]+)=document\.documentElement,/);
  const target=root?.[1]==='t'?'t':'document.documentElement';
  const declaration=needle.startsWith('let ')?'let ':',';
  const patched=Buffer.from(text.replace(needle,()=>declaration+'_clearCaption=getComputedStyle('+target+').getPropertyValue("--orca-clear-caption").trim()==="1"&&('+color+'.color="#00000000")'+','+needle.slice(declaration.length)));
  if(!before.equals(source)&&!before.equals(patched))throw Error('Caption module changed outside this integration');
  if(!fs.existsSync(originalPath))fs.copyFileSync(file,originalPath,fs.constants.COPYFILE_EXCL);
  const after=process.argv.includes('--restore')?source:patched;
  captionStatus=before.equals(patched)?'installed':'original';
  if(after.equals(before))return null;
  meta.size=after.length;
  meta.integrity.hash=meta.integrity.blocks[0]=sha(after);
  return {file,before,after};
}
// This function runs in the renderer. Keep native ANSI, selection and cursor colors.
function wallpaperTerminalThemes() {
  const root=document.documentElement, panes=new Set(), known=new WeakMap();
  function color() {
    if(matchMedia('(forced-colors: active)').matches) return;
    const css=getComputedStyle(root);
    if(!css.getPropertyValue('--wp-main').trim()) return;
    const marker=root.style.cssText.match(/-S([A-F0-9])T([A-F0-9])U([A-F0-9])V([A-F0-9])W([A-F0-9])X([A-F0-9])-/);
    if(marker) return '#'+marker.slice(1).join('');
    const main=css.getPropertyValue('--chart-1').trim();
    return /^#[a-f0-9]{6}$/i.test(main)?main:undefined;
  }
  function refresh() {
    const ink=color();
    for(const ref of panes) {
      const term=ref.deref();
      if(!term){panes.delete(ref);continue;}
      const original=known.get(term);
      const foreground=ink||original.foreground;
      if(term.options.theme?.foreground!==foreground)
        term.options.theme={...term.options.theme,foreground};
    }
  }
  new MutationObserver(refresh).observe(root,{attributes:true,attributeFilter:['style','class','data-theme-background']});
  matchMedia('(forced-colors: active)').addEventListener('change',refresh);
  return (term,theme)=>{
    if(!theme)return theme;
    if(!known.has(term))panes.add(new WeakRef(term));
    known.set(term,theme);
    const foreground=color();
    return foreground?{...theme,foreground}:theme;
  };
}
function terminalPatch() {
  const files=header.files.out.files.renderer.files.assets.files;
  const names=Object.keys(files).filter(n=>/^terminal-unicode-provider-[\w-]+\.js$/.test(n));
  if(names.length!==1)return null;
  const name=names[0],meta=files[name],file=path.join(assets,name);
  if(!meta.unpacked)return null;
  const before=fs.readFileSync(file), originalPath=path.join(store,name+'.original');
  if(meta.size!==before.length||meta.integrity?.hash!==sha(before)||meta.integrity.blocks.length!==1||meta.integrity.blocks[0]!==sha(before))throw Error('Invalid terminal integrity');
  const source=fs.existsSync(originalPath)?fs.readFileSync(originalPath):before;
  const text=source.toString('utf8');
  const matches=[...text.matchAll(/(?<=\{)([$\w]+)&&!([$\w]+)\(([$\w]+)\.terminal\.options\.theme,\1\)&&\(\3\.terminal\.options\.theme=\1\)/g)];
  if(matches.length!==1||text.includes('__wpTerminalInk')||text.includes('wpInkTheme'))return null;
  const [needle,theme,compare,pane]=matches[0];
  const patched=Buffer.from('const __wpTerminalInk=('+wallpaperTerminalThemes.toString()+')();\n'+text.replace(needle,()=>
    `const wpInkTheme=__wpTerminalInk(${pane}.terminal,${theme});wpInkTheme&&!${compare}(${pane}.terminal.options.theme,wpInkTheme)&&(${pane}.terminal.options.theme=wpInkTheme)`));
  if(!before.equals(source)&&!before.equals(patched))throw Error('Terminal module changed outside this integration');
  if(!fs.existsSync(originalPath))fs.copyFileSync(file,originalPath,fs.constants.COPYFILE_EXCL);
  const after=process.argv.includes('--restore')?source:patched;
  if(after.equals(before))return null;
  meta.size=after.length;
  meta.integrity.hash=meta.integrity.blocks[0]=sha(after);
  return {file,before,after};
}
// Runs inside the MCP app iframe, after Orca's sandbox bootstrap.
function outputCardTheme() {
  const root = document.documentElement;
  const style = document.createElement('style');
  style.textContent = `
    @media (forced-colors: none) {
      html[data-wp-output-card] {
        --bg: transparent; --surface: transparent; --sunk: transparent;
        --color-background-primary: transparent;
        --color-background-secondary: transparent;
        --color-background-tertiary: transparent;
        --color-text-primary: var(--wp-output); --color-text-secondary: var(--wp-secondary);
        --ink: var(--wp-output); --body: var(--ink); --accent: var(--ink);
        --muted: var(--wp-secondary); --orange: var(--muted);
        --wash: color-mix(in srgb,var(--ink) 9%,transparent);
        --rule: color-mix(in srgb,var(--ink) 32%,transparent);
        --line: color-mix(in srgb,var(--ink) 18%,transparent);
        color-scheme: normal !important;
      }
      html[data-wp-output-card], html[data-wp-output-card] :where(body,main,header,footer,section,article,#root,#app,[role=main],.card,.panel,.container,.wrapper,body > div,button) {
        background-color: transparent !important;
        color: var(--wp-output) !important;
      }
      html[data-wp-output-card] :is(h1,h2,h3,h4,p,label,summary,.title) { color:var(--wp-output) !important }
      html[data-wp-output-card] :is(small,time,.meta,.muted,.subtitle) { color:var(--wp-secondary) !important }
      html[data-wp-memory] .horizon { display:none }
      html[data-wp-memory] header { padding:10px 56px 10px var(--pad) }
      html[data-wp-memory] .letter { background:var(--wash); color:var(--ink) }
    }`;
  document.head.append(style);
  let mode='inline', colors;
  window.addEventListener('message',event=>{
    if(event.source!==window.parent)return;
    const msg=event.data;
    const ctx=msg?.method==='ui/notifications/host-context-changed'?msg.params:msg?.result?.hostContext;
    if(!ctx)return;
    mode=ctx.displayMode??mode;
    colors=ctx.styles?.variables??colors;
    const active=mode==='inline' && colors?.['--color-background-primary']==='transparent' &&
      colors['--color-background-ghost']==='transparent';
    root.toggleAttribute('data-wp-output-card',active);
    root.toggleAttribute('data-wp-memory',active && document.title==='agentmemory \u00b7 Memory explorer');
    if(active){
      root.style.setProperty('--wp-output',colors['--color-text-primary']||'CanvasText');
      root.style.setProperty('--wp-secondary',colors['--color-text-secondary']||'CanvasText');
    }
  });
}
function outputCardColors(colors,mode) {
  if(mode!=='inline')return colors;
  const root=document.documentElement;
  if(!root.matches('[data-theme-background][style*="local.wallpaper-engine-sync/"]')||
     matchMedia('(forced-colors: active)').matches)return colors;
  const css=getComputedStyle(root);
  return {...colors,'--color-background-primary':'transparent','--color-background-ghost':'transparent',
    '--color-background-secondary':'transparent','--color-background-tertiary':'transparent',
    '--color-text-primary':css.getPropertyValue('--wp-main').trim()||colors['--color-text-primary'],
    '--color-text-secondary':css.getPropertyValue('--wp-muted').trim()||colors['--color-text-secondary']};
}
function outputCardPatch() {
  const files=header.files.out.files.renderer.files.assets.files;
  const names=Object.keys(files).filter(n=>/^structured-agent-session-delivery-notices-[\w-]+\.js$/.test(n));
  if(names.length!==1)return null;
  const name=names[0], meta=files[name],file=path.join(assets,name);
  if(!meta.unpacked)return null;
  const before=fs.readFileSync(file),originalPath=path.join(store,name+'.memory-original');
  if(meta.size!==before.length||meta.integrity?.hash!==sha(before)||meta.integrity.blocks.length!==1||meta.integrity.blocks[0]!==sha(before))throw Error('Invalid chat module integrity');
  const source=fs.existsSync(originalPath)?fs.readFileSync(originalPath):before;
  const text=source.toString(),doc='}(e.proof)].join(``)';
  const contexts=[...text.matchAll(/variables:([$\w]+)\(([$\w]+)\.current\.theme\.tokens\)(?=\},displayMode:\2\.current\.displayMode|,displayMode:\2\.current\.displayMode)/g)];
  if(text.split(doc).length!==2||contexts.length!==1)return null;
  const [vars,convert,ref]=contexts[0];
  const script='<script>('+outputCardTheme.toString().replaceAll('\r\n','\n')+')()</script>';
  const patched=Buffer.from(text.replace(doc,()=>'}(e.proof),'+JSON.stringify(script)+'].join(``)')
    .replace(vars,()=>`variables:outputCardColors(${convert}(${ref}.current.theme.tokens),${ref}.current.displayMode)`)
    +'\n'+outputCardColors.toString().replaceAll('\r\n','\n')+'\n');
  // Recognize only the exact earlier AgentMemory-only build during upgrade.
  const legacy=fs.existsSync(originalPath)&&sha(before)==='88fd42f5e5858e3f917767c88fb1671df3ee1b42c29b732aecdaf417bb36fdd4';
  if(!legacy&&!before.equals(source)&&!before.equals(patched))throw Error('Chat renderer changed outside this integration');
  const after=process.argv.includes('--restore')?source:patched;
  if(after.equals(before))return null;
  if(!fs.existsSync(originalPath)&&!process.argv.includes('--check'))fs.copyFileSync(file,originalPath,fs.constants.COPYFILE_EXCL);
  meta.size=after.length;
  meta.integrity.hash=meta.integrity.blocks[0]=sha(after);
  return {file,before,after};
}
// Native diagrams are separate sandboxed documents. Only change the inline view.
function wallpaperVisualDocument(doc) {
  if (!document.documentElement.matches('[data-theme-background][style*="orca-plugin-image://installed/local.wallpaper-engine-sync/"]')) return doc;
  const glass = '<style>@media (forced-colors: none){html:root,html:root body{background-color:transparent!important}}</style>';
  return doc.replace('</head>', glass + '</head>');
}
function visualPatch() {
  const files=header.files.out.files.renderer.files.assets.files;
  const names=Object.keys(files).filter(n=>/^bot-item-status-name-[\w-]+\.js$/.test(n));
  if(names.length!==1 || !files[names[0]].unpacked) return null;
  const name=names[0], meta=files[name], file=path.join(assets,name);
  const before=fs.readFileSync(file), saved=path.join(store,name+'.visual-original');
  if(meta.size!==before.length || meta.integrity?.hash!==sha(before) || meta.integrity.blocks.length!==1 || meta.integrity.blocks[0]!==sha(before))
    throw Error('Invalid visual module integrity');
  const source=fs.existsSync(saved)?fs.readFileSync(saved):before;
  const text=source.toString();
  const hits=[...text.matchAll(/srcDoc:([\w$]+\.srcDoc),sandbox:(?=.allow-scripts.,referrerPolicy:.no-referrer.)/g)];
  if(hits.length!==1 || !text.includes('group/visual') || !text.includes('bg-chat-canvas')) {
    console.warn('Inline visual renderer unsupported');
    return null;
  }
  const [needle,doc]=hits[0];
  const patched=Buffer.from(text.replace(needle,()=>'srcDoc:wallpaperVisualDocument('+doc+'),sandbox:')+
    '\n'+wallpaperVisualDocument.toString().replaceAll('\r\n','\n')+'\n');
  if(!before.equals(source)&&!before.equals(patched))throw Error('Visual module changed outside this integration');
  const after=process.argv.includes('--restore')?source:patched;
  if(before.equals(after))return null;
  if(!fs.existsSync(saved)&&!process.argv.includes('--check'))fs.writeFileSync(saved,source,{flag:'wx'});
  meta.size=after.length;
  meta.integrity.hash=meta.integrity.blocks[0]=sha(after);
  return {file,before,after};
}
const visual=visualPatch();
const cards=outputCardPatch();
const terminal=terminalPatch();
const caption=captionPatch();
if(captionStatus==='unsupported') console.warn('Native caption unsupported: window buttons may retain a gray background.');
const archiveNeedsWrite = !!visual || !!cards || !!terminal || !!caption || entry.size !== desired.length || entry.integrity.hash !== sha(desired);
if (archiveNeedsWrite) {
  const archiveBackup = path.join(store,'original.asar');
  if (!fs.existsSync(archiveBackup)) {
    if (entry.integrity.hash !== originalHash) throw new Error('Original ASAR backup missing');
    fs.copyFileSync(archive, archiveBackup, fs.constants.COPYFILE_EXCL);
  }
  entry.size = desired.length;
  entry.integrity.hash = sha(desired);
  entry.integrity.blocks[0] = entry.integrity.hash;
  const index = Buffer.from(JSON.stringify(header));
  if (index.length !== headerLength) throw new Error('Orca ASAR header size would change');
  index.copy(packageBytes, 16);
}

function replace(target, contents) {
  const staging = path.join(path.dirname(target), `sidebar-wallpaper-${process.pid}.tmp`);
  fs.writeFileSync(staging, contents, { flag: 'wx' });
  try {
    fs.renameSync(staging, target);
  } finally {
    fs.rmSync(staging, { force: true });
  }
}
if (process.argv.includes('--check')) { console.log({version,cssName,archiveNeedsWrite,
  previewRulesInstalled:hasPreviewRules(current),
  previewTransparency:100-settings.filePreviewAlpha,previewBlur:settings.filePreviewBlur,
  captionStatus,captionChange:!!caption,terminalChange:!!terminal,visualChange:!!visual,cardChange:!!cards,match:!visual && !cards && !terminal && current.equals(desired) && !caption && captionStatus!=='unsupported'});process.exit(0); }
let archiveWritten=false;
if (!current.equals(desired)) replace(css, desired);
try {
  if(visual)replace(visual.file,visual.after);
  if(cards)replace(cards.file,cards.after);
  if(terminal)replace(terminal.file,terminal.after);
  if(caption)replace(caption.file,caption.after);
  if (archiveNeedsWrite) { replace(archive, packageBytes); archiveWritten=true; }
  if (process.argv.includes('--startup')) {
    const disk=fs.readFileSync(archive);
    const entries=JSON.parse(disk.subarray(16,16+disk.readUInt32LE(12))).files.out.files.renderer.files.assets.files;
    for(const [file,expected] of [[css,desired],...(visual?[[visual.file,visual.after]]:[]),...(cards?[[cards.file,cards.after]]:[]),...(terminal?[[terminal.file,terminal.after]]:[]),...(caption?[[caption.file,caption.after]]:[])]) {
      const bytes=fs.readFileSync(file), meta=entries[path.basename(file)];
      if(!bytes.equals(expected)||meta.size!==bytes.length||meta.integrity.hash!==sha(bytes))
        throw Error('Startup asset verification failed');
    }
    console.log({version,cssName,changed:archiveNeedsWrite,preview:hasPreviewRules(desired)});
    if(captionStatus==='unsupported')process.exitCode=3;
  }
} catch (error) {
  if(archiveWritten)replace(archive,originalArchive);
  if(visual)replace(visual.file,visual.before);
  if(cards)replace(cards.file,cards.before);
  if(terminal)replace(terminal.file,terminal.before);
  if(caption)replace(caption.file,caption.before);
  if (!current.equals(desired)) replace(css, current);
  throw error;
}
if (!fs.existsSync(history)||JSON.parse(fs.readFileSync(history)).hash!==sha(desired)) replace(history,JSON.stringify({hash:sha(desired)}));
if(caption) captionStatus=process.argv.includes('--restore')?'original':'installed';
console.log(`captionStatus: ${captionStatus}`);
console.log(`${cssName}: ${desired.equals(original) ? 'restored' : 'patched'}`);
