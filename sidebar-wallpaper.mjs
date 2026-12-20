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
const candidates=Object.keys(files.out.files.renderer.files.assets.files).filter(k=>/^client-[\w-]+\.css$/.test(k));
if(candidates.length!==1) throw Error('Expected one Orca client stylesheet');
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
overlayText=overlayText.replace('__STREAM_ID__',route);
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
// Match only the generated local image aliases. A normal URL resets both values.
for (const [key,prop,max,unit,end] of [['pa','alpha',100,'%','-'],['pb','blur',60,'px','.jpg']]) {
  for(let n=0;n<=max;n++) overlayText+=`\n:root[data-theme-background][style*="local.wallpaper-engine-sync/preview-"][style*="-${key}${n}${end}"]{--orca-wallpaper-preview-${prop}:${n}${unit}}`;
}
overlayText+='\n:root[data-theme-background][style*="local.wallpaper-engine-sync/preview-"]{';
for (const [name, code] of Object.entries(surfaces)) {
  for (const [suffix, prop, max, unit] of [['a','alpha',100,'%'],['b','blur',60,'px']]) {
    for (let n=0; n<=max; n++)
      overlayText+=`&[style*="-${code}${suffix}${n}-"]{--wp-${name}-${prop}:${n}${unit}}`;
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
const overlay = Buffer.from(overlayText);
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
  const pattern=/,([$\w]+)=`\$\{([$\w]+)\.color\?\?``\}\|\$\{\2\.symbolColor\?\?``\}`;\1!==([$\w]+)&&\(\3=\1,window\.api\.ui\.syncWindowChrome\([$\w]+\(\),\2\)\)/g;
  const hits=[...text.matchAll(pattern)];
  if(hits.length!==1 || text.includes('_clearCaption='))return null;
  const [needle,,color]=hits[0];
  const prefix=text.slice(0,hits[0].index);
  const root=prefix.slice(-600).match(/(?:let |var |const )([$\w]+)=document\.documentElement,/);
  const target=root?.[1]==='t'?'t':'document.documentElement';
  const patched=Buffer.from(text.replace(needle,()=>',_clearCaption=getComputedStyle('+target+').getPropertyValue("--orca-clear-caption").trim()==="1"&&('+color+'.color="#00000000")'+needle));
  if(!before.equals(source)&&!before.equals(patched))throw Error('Caption module changed outside this integration');
  if(!fs.existsSync(originalPath))fs.copyFileSync(file,originalPath,fs.constants.COPYFILE_EXCL);
  const after=process.argv.includes('--restore')?source:patched;
  captionStatus=before.equals(patched)?'installed':'original';
  if(after.equals(before))return null;
  meta.size=after.length;
  meta.integrity.hash=meta.integrity.blocks[0]=sha(after);
  return {file,before,after};
}
const caption=captionPatch();
if(captionStatus==='unsupported') console.warn('Native caption unsupported: window buttons may retain a gray background.');
const archiveNeedsWrite = !!caption || entry.size !== desired.length || entry.integrity.hash !== sha(desired);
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
  captionStatus,captionChange:!!caption,match:current.equals(desired) && !caption && captionStatus!=='unsupported'});process.exit(0); }
let archiveWritten=false;
if (!current.equals(desired)) replace(css, desired);
try {
  if(caption)replace(caption.file,caption.after);
  if (archiveNeedsWrite) { replace(archive, packageBytes); archiveWritten=true; }
  if (process.argv.includes('--startup')) {
    const disk=fs.readFileSync(archive);
    const entries=JSON.parse(disk.subarray(16,16+disk.readUInt32LE(12))).files.out.files.renderer.files.assets.files;
    for(const [file,expected] of [[css,desired],...(caption?[[caption.file,caption.after]]:[])]) {
      const bytes=fs.readFileSync(file), meta=entries[path.basename(file)];
      if(!bytes.equals(expected)||meta.size!==bytes.length||meta.integrity.hash!==sha(bytes))
        throw Error('Startup asset verification failed');
    }
    console.log({version,cssName,changed:archiveNeedsWrite,preview:hasPreviewRules(desired)});
    if(captionStatus==='unsupported')process.exitCode=3;
  }
} catch (error) {
  if(archiveWritten)replace(archive,originalArchive);
  if(caption)replace(caption.file,caption.before);
  if (!current.equals(desired)) replace(css, current);
  throw error;
}
if (!fs.existsSync(history)||JSON.parse(fs.readFileSync(history)).hash!==sha(desired)) replace(history,JSON.stringify({hash:sha(desired)}));
if(caption) captionStatus=process.argv.includes('--restore')?'original':'installed';
console.log(`captionStatus: ${captionStatus}`);
console.log(`${cssName}: ${desired.equals(original) ? 'restored' : 'patched'}`);
