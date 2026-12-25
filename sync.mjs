import { execFileSync, spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root as directory, readSettings, readState, updateTheme, writeJson } from './settings.mjs';

const theme = path.join(directory, 'theme');
const statePath = path.join(directory, 'state.json');
const ffmpeg = process.env.ORCA_WALLPAPER_FFMPEG || 'ffmpeg.exe';
const ffprobe = path.join(path.dirname(ffmpeg), 'ffprobe.exe');
const videoExtension = /\.(mp4|webm|mkv|mov|avi|m4v)$/i;
const imageExtension = /\.(jpg|jpeg|png|webp|gif|bmp)$/i;
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

function wallpaperEngineRoot() {
  const local = process.env.ORCA_WALLPAPER_ENGINE_ROOT;
  if (local) return local;
  const registry = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
    encoding: 'utf8', windowsHide: true, timeout: 5000,
  });
  const steam = registry.match(/SteamPath\s+REG_SZ\s+([^\r\n]+)/i)?.[1].trim();
  if (!steam) throw new Error('找不到 Steam 安装目录');
  const librariesFile = path.join(steam, 'steamapps', 'libraryfolders.vdf');
  const libraries = fs.existsSync(librariesFile) ? fs.readFileSync(librariesFile, 'utf8') : '';
  const roots = [steam, ...Array.from(libraries.matchAll(/"path"\s*"([^"\r\n]+)"/g),
    ([, value]) => value.replaceAll('\\\\', '\\'))];
  const installations = roots.map((root) => path.join(root, 'steamapps'));
  installations.sort((a, b) => Number(fs.existsSync(path.join(b, 'appmanifest_431960.acf'))) -
    Number(fs.existsSync(path.join(a, 'appmanifest_431960.acf'))));
  const found = installations.map((root) => path.join(root, 'common', 'wallpaper_engine'))
    .find((root) => fs.existsSync(path.join(root, 'config.json')));
  if (!found) throw new Error('Steam 库中找不到 Wallpaper Engine 的 config.json');
  return found;
}

function selectedWallpaper(configPath) {
  const config = readJson(configPath);
  const general = config[os.userInfo().username]?.general;
  const monitors = general?.wallpaperconfig?.selectedwallpapers;
  const selected = monitors?.Monitor0 ?? Object.values(monitors ?? {})[0];
  if (typeof selected?.file !== 'string' || !/^[A-Za-z]:[\\/]/.test(selected.file)) {
    throw new Error('Wallpaper Engine 未为当前 Windows 用户保存本地壁纸');
  }
  const saved = path.normalize(selected.file);
  if (!monitors?.Monitor0 || !selected.playlist?.items?.length) return saved;
  const active = playlistWallpaper(configPath);
  const matchesPlaylist = active && selected.playlist.items.some((item) =>
    typeof item === 'string' && path.normalize(item).toLowerCase() === active.toLowerCase());
  return matchesPlaylist && fs.existsSync(active) ? active : saved;
}

function playlistWallpaper(configPath) {
  const state = path.join(path.dirname(configPath), 'bin', 'playliststate.bin');
  try {
    if (fs.statSync(state).mtimeMs < fs.statSync(configPath).mtimeMs) return undefined;
    const fd = fs.openSync(state, 'r');
    try {
      const bytes = Buffer.alloc(8192);
      const length = fs.readSync(fd, bytes, 0, bytes.length, 0);
      let offset = 0;
      function number() {
        if (offset + 4 > length) throw new Error('Incomplete playlist state');
        const value = bytes.readUInt32LE(offset);
        offset += 4;
        return value;
      }
      function string() {
        const size = number();
        if (offset + size > length) throw new Error('Incomplete playlist state');
        const value = bytes.toString('utf8', offset, offset + size);
        offset += size;
        return value;
      }
      // This known layout starts with the active entry of the first monitor, then the playlist.
      const version = string();
      const schema = number();
      if (string() !== 'wallpaperconfig' || number() < 1 || string() !== 'Monitor0') return undefined;
      if (version === 'PLPV0005' && schema === 4) number(); // Current playlist index.
      else if (version !== 'PLPV0008' || schema !== 1) return undefined;
      const active = string();
      return /^[A-Za-z]:[\\/]/.test(active) ? path.normalize(active) : undefined;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

function projectAsset(project, name) {
  if (typeof name !== 'string') return undefined;
  const candidate = path.resolve(project, name);
  const relative = path.relative(project, candidate);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    return undefined;
  }
  return fs.existsSync(candidate) ? candidate : undefined;
}

function workshopRoot(installation) {
  return path.resolve(installation, '../../workshop/content/431960');
}

export function listWallpapers() {
  const root = workshopRoot(wallpaperEngineRoot());
  const entries = fs.readdirSync(root, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && /^\d{1,20}$/.test(entry.name)).flatMap((entry) => {
    try {
      const project = readJson(path.join(root, entry.name, 'project.json'));
      const type = project.type?.toLowerCase();
      if (type === 'application') return [];
      const preview = projectAsset(path.join(root, entry.name), project.preview);
      return [{ id: entry.name, title: String(project.title || entry.name), type: type || 'unknown',
        rating: String(project.contentrating || 'unrated').toLowerCase(), previewPath: preview || '',
        orientation: project.orientation || 'all' }];
    } catch { return []; }
  });
}

export function resolveWallpaperEngineRoot() {
  installation ??= wallpaperEngineRoot();
  return installation;
}

export function syncNow() {
  tick();
  return { state: readState(), error: previousError || '' };
}

function libraryWallpaper(installation, id) {
  const project = path.join(workshopRoot(installation), id);
  const meta = readJson(path.join(project, 'project.json'));
  const type = meta.type?.toLowerCase();
  if (type === 'application') throw new Error('应用类型壁纸不能导入 Orca');
  return (type === 'scene' && projectAsset(project, 'scene.pkg')) || projectAsset(project, meta.file)
    || path.join(project, 'project.json');
}

function dimensions(file) {
  const result = spawnSync(ffprobe, ['-v', 'error', '-protocol_whitelist', 'file', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { windowsHide: true, timeout: 5000 });
  const size = result.stdout?.toString().trim().match(/^(\d+),(\d+)$/);
  return size && { width: Number(size[1]), height: Number(size[2]) };
}

let previousError;
let installation;
function sync() {
  const settings = readSettings();
  const prior = readState();
  const activeGroup = settings.rotationGroups.find((group) => group.id === settings.activeGroupId);
  const rotationIds = activeGroup?.rotationIds ?? settings.rotationIds;
  const interval = activeGroup?.interval ?? settings.interval;
  const shuffle = activeGroup ? activeGroup.order === 'random' : settings.shuffle;
  const rotates = settings.rotation && rotationIds.length > 0;
  if (!rotates && !settings.follow && !settings.libraryId && !settings.customPath && prior?.sourceSize) {
    updateTheme(prior, settings);
    return;
  }
  installation ??= wallpaperEngineRoot();
  const config = path.join(installation, 'config.json');
  if (!fs.existsSync(config)) installation = undefined;
  let rotationState = null;
  if (rotates) {
    const now = Date.now();
    const oldGroup = prior?.rotationState?.groupId === settings.activeGroupId;
    const index = oldGroup ? rotationIds.indexOf(prior?.rotationState?.id) : -1;
    const old = prior?.rotationState;
    const expired = index < 0 || old.advance !== settings.advance || now - old.since >= interval * 60000;
    const pool = rotationIds.filter((_, itemIndex) => itemIndex !== index);
    const next = shuffle && pool.length ? pool[Math.floor(Math.random() * pool.length)] : rotationIds[(index + 1) % rotationIds.length];
    rotationState = expired ? { id: next, since: now, advance: settings.advance, groupId: settings.activeGroupId } : old;
  }
  const chosen = rotationState?.id || (!settings.follow ? settings.libraryId : '');
  const source = settings.customPath || (chosen ? libraryWallpaper(installation, chosen) : selectedWallpaper(config));

  const meta = fs.statSync(source);
  let project = {};
  try { project = readJson(path.join(path.dirname(source),'project.json')); } catch {}
  if (project.type?.toLowerCase() === 'application') throw Error('不支持应用壁纸');
  const key = JSON.stringify([source, meta.size, meta.mtimeMs, settings.motion]);
  const status = () => {
    try { const x=readJson(path.join(directory,'live-status.json')); if(Date.now()-x.time*1000<3500)return x; } catch {}
  };
  const request = path.join(directory,'live-request.json');
  const last = status();
  if(last?.key===key && prior?.live && prior.key===key && fs.existsSync(path.join(theme,'wallpaper-'+prior.slot+'.jpg'))){
    updateTheme(prior,settings);
    if(JSON.stringify(prior.rotationState)!==JSON.stringify(rotationState))writeJson(statePath,{...prior,rotationState});
    return;
  }
  const size = (videoExtension.test(source)||imageExtension.test(source)) && dimensions(source);
  const width = size?.width || 1920, height = size?.height || 1080;
  writeJson(request,{source,key,engine:path.join(installation,'wallpaper64.exe'),size:[width,height]});
  if(!last){
    const running=spawnSync('tasklist.exe',['/FI','IMAGENAME eq Orca.exe','/NH'],{windowsHide:true,encoding:'utf8'});
    if(!/Orca\.exe/i.test(running.stdout))return;
    const runner=spawn(path.join(directory,'.venv','Scripts','pythonw.exe'),[path.join(directory,'live.py')],{cwd:directory,windowsHide:true,stdio:'ignore',detached:true});
    runner.on('error', error => { previousError=error.message; });
    runner.unref();
  }
  const until=Date.now()+14500;
  const wait=new Int32Array(new SharedArrayBuffer(4));
  while(status()?.key!==key){
    if(status()?.error==='ports-unavailable')throw Error('本地壁纸服务端口均被占用或保留，请检查端口状态');
    if(Date.now()>until)throw Error('原引擎尚未返回画面，保留上次壁纸');
    Atomics.wait(wait,0,0,150);
  }
  const slot=prior?.slot===1?0:1;
  const jpg=fs.readFileSync(path.join(directory,'live-frame.jpg'));
  if(jpg.length>7900000 || jpg[0]!==255 || jpg[1]!==216)throw Error('原引擎画面无效或过大');
  const tmp=path.join(directory,'.frame-'+process.pid+'.tmp');
  fs.writeFileSync(tmp,jpg);
  fs.renameSync(tmp,path.join(theme,'wallpaper-'+slot+'.jpg'));
  const state={key,slot,live:true,title:project.title||path.basename(source),motion:settings.motion,
    origin:videoExtension.test(source)?'原视频全长播放':imageExtension.test(source)?'原图':'Wallpaper Engine 实时渲染',
    sourceSize:{width,height},displaySize:{width,height},fallback:false,rotationState};
  updateTheme(state,settings);
  writeJson(statePath,state);
  console.log(state.title,state.origin,width,height);
}

function tick() {
  try {
    sync();
    previousError = undefined;
  } catch (error) {
    if (previousError !== error.message) console.error(error.message);
    previousError = error.message;
    if (process.argv.includes('--once')) process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncNow();
  if (!process.argv.includes('--once')) setInterval(syncNow, 15_000);
}
