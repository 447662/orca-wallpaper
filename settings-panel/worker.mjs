import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defaults, normalizeSettings, readSettings, readState, root, saveSettings, updateTheme, writeJson } from '../settings.mjs';
import { listWallpapers, syncNow } from '../sync.mjs';
import { registerRecommendations } from './recommend.mjs';

const dshConfigPath = path.join(os.homedir(), '.dsh-wallpaper-engine', 'config.json');
const previewDirectory = path.join(root, 'settings-panel', 'previews');
const ffmpeg = process.env.ORCA_WALLPAPER_FFMPEG || 'ffmpeg.exe';

function view() {
  const state = readState();
  return {
    settings: readSettings(), defaults,
    current: state && { title: state.title, origin: state.origin, sourceSize: state.sourceSize,
      displaySize: state.displaySize, motion: state.motion, fallback: state.fallback },
  };
}

export default function activate(orca) {
  registerRecommendations(orca, view);
  let picking=false;
  orca.panels.handle('pickColor', async (input) => {
    if(picking) throw Error('已有取色窗口打开');
    const initial=/^#[a-f0-9]{6}$/i.test(input?.color) ? input.color : '#FFFFFF';
    picking=true;
    try {
      return await new Promise((resolve,reject)=>{
        execFile(path.join(root,'.venv','Scripts','python.exe'),['-B',path.join(path.dirname(fileURLToPath(import.meta.url)),'color_picker.py'),initial],
          {windowsHide:true,timeout:110000,encoding:'utf8'},(error,out)=>{
            if(error) return reject(Error(error.killed?'选色超时，请重新打开':'无法打开取色窗，请检查本机 虚拟环境中的 PySide6 和 Pillow'));
            resolve(/^#[a-f0-9]{6}$/i.test(out.trim())?out.trim().toUpperCase():null);
          });
      });
    } finally { picking=false; }
  });
  orca.panels.handle('read', view);
  let library;
  orca.panels.handle('library', (input) => {
    library ??= listWallpapers();
    const query = typeof input?.query === 'string' ? input.query.trim().toLowerCase() : '';
    const settings = readSettings();
    const hidden = input?.hidden === true;
    const filters = input?.filters && typeof input.filters === 'object' ? input.filters : settings;
    const entries = library.filter((entry) => {
      const isHidden = settings.hiddenIds.includes(entry.id);
      const type = entry.type === 'picture' ? 'image' : entry.type;
      const rating = ['everyone', 'pg13', 'mature'].includes(entry.rating) ? entry.rating : 'unrated';
      return isHidden === hidden && (hidden || filters.typeFilter.includes(type) && filters.ratingFilter.includes(rating) &&
        (filters.orientation === 'all' || entry.orientation === filters.orientation) &&
        `${entry.id} ${entry.title}`.toLowerCase().includes(query));
    });
    const page = Number.isInteger(input?.page) ? Math.max(0, input.page) : 0;
    const pageEntries = entries.slice(page * 20, page * 20 + 20).map((entry) => {
      if (!entry.previewPath) return { ...entry, preview: '' };
      const preview = path.join(previewDirectory, `${entry.id}.jpg`);
      if (!fs.existsSync(preview)) {
        fs.mkdirSync(previewDirectory, { recursive: true });
        const result = spawnSync(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
          '-protocol_whitelist', 'file', '-i', entry.previewPath, '-vf', 'scale=w=240:h=135:force_original_aspect_ratio=decrease,pad=240:135:(ow-iw)/2:(oh-ih)/2',
          '-frames:v', '1', '-q:v', '8', preview], { windowsHide: true, timeout: 10000 });
        if (result.status !== 0 || !fs.existsSync(preview)) return { ...entry, preview: '' };
      }
      return { ...entry, preview: `previews/${entry.id}.jpg` };
    });
    return { entries: pageEntries.map(({ previewPath, ...entry }) => entry), total: entries.length,
      titles: Object.fromEntries(library.map((entry) => [entry.id, entry.title])) };
  });
  orca.panels.handle('save', (value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('设置格式无效');
    const saved = saveSettings(value);
    const result = syncNow();
    if (result.error) throw new Error(result.error);
    updateTheme(result.state || readState(), saved);
    return view();
  });
  orca.panels.handle('importDsh', async () => {
    if (!fs.existsSync(dshConfigPath)) throw new Error('本机没有找到 DSH 壁纸引擎配置文件');
    const source = JSON.parse(fs.readFileSync(dshConfigPath, 'utf8').replace(/^\uFEFF/, '')).settings;
    if (!source || typeof source !== 'object') throw new Error('DSH 配置格式无效');
    library ??= listWallpapers();
    const localIds = new Set(library.map((wallpaper) => wallpaper.id));
    const groups = (Array.isArray(source.rotationGroups) ? source.rotationGroups : []).map((group) => ({
      id: String(group.id), name: String(group.name || '播放列表'), interval: Number(group.interval) || 5,
      order: group.order === 'random' ? 'random' : 'sequential',
      rotationIds: (group.wallpaperIds || []).filter((id) => localIds.has(String(id))).map(String),
    }));
    const activeGroup = groups.find((group) => group.id === source.rotationGroupId);
    const settings = normalizeSettings({
      ...readSettings(), wallpaper: 100 - Math.round(source.wallpaperOpacity || 0),
      surface: Math.round((source.chatVeil || 0) * 100), card: Math.round(Math.max(0.10, 0.25 - source.glassAlpha / 100 * 0.15) * 100),
      glassBlur: Math.round(source.blur || 0), glassTint: source.glassColor?.light || '#67DCE7',
      accent: source.accent || '#4F8CFF', glassBorder: source.border ?? 0.35, scrim: source.scrim || 0,
      sidebarAlpha: Math.round(Math.max(20, 100 - (source.sidebarContentAlpha ?? 38) * 0.8)),
      sidebarPanelAlpha: 100 - (source.leftSidebarTransparency ?? 100), sidebarBlur: source.sidebarBlur ?? 16,
      settingsAlpha: 100 - (source.settingsWindowTransparency ?? 100), settingsBlur: source.settingsWindowBlur ?? 60,
      titlebarAlpha: 100 - (source.titlebarTransparency ?? 100), titlebarBlur: source.titlebarBlur ?? 60,
      filePreviewAlpha: 100 - (source.filePreviewTransparency ?? 100), filePreviewBlur: source.filePreviewBlur ?? defaults.filePreviewBlur,
      hoverCardAlpha: 100 - (source.hoverCardTransparency ?? 39), hoverCardBlur: source.hoverCardBlur ?? 16,
      glassSettingsCardsClear: Boolean(source.glassSettingsCardsClear), glassSettingsWindowClear: Boolean(source.glassSettingsWindowClear),
      fit: source.objectFit === 'contain' ? 'contain' : 'cover', follow: false, motion: !source.startPaused,
      libraryId: String(source.id || ''), rotation: Boolean(source.rotationEnabled && activeGroup),
      rotationGroups: groups, activeGroupId: activeGroup?.id || '', rotationIds: activeGroup?.wallpaperIds || [],
      interval: source.rotationLiveInterval || activeGroup?.interval || 5, shuffle: activeGroup?.order === 'random',
      brightness: Math.round(source.backgroundBrightness || 100), contrast: Math.round(source.backgroundContrast || 100),
      saturation: Math.round(source.backgroundSaturate || 100),
      blur: Math.round(source.wallpaperBlur || 0), playbackRate: source.playbackRate || 1, fps: source.fpsCap || 0,
      clipSeconds: 3600,
      flip: Boolean(source.flip), pauseOnHidden: Boolean(source.pauseOnHidden), pauseOnBlur: Boolean(source.pauseOnBlur),
      startPaused: Boolean(source.startPaused), transition: source.switchTransition || 'cut',
      transitionSpeed: source.switchTransitionSpeed || 'normal', hiddenIds: source.hiddenIds || [],
      orientation: source.orientationFilter || 'all',
      typeFilter: source.typeFilter?.map((item) => item === 'picture' ? 'image' : item) || defaults.typeFilter,
    });
    const now = Date.now();
    const state = readState();
    const backupPath = path.join(root, `dsh-import-backup-${new Date(now).toISOString().replace(/[:.]/g, '-')}`);
    fs.mkdirSync(backupPath);
    for (const name of ['settings.json', 'state.json']) {
      const file = path.join(root, name);
      if (fs.existsSync(file)) fs.copyFileSync(file, path.join(backupPath, name), fs.constants.COPYFILE_EXCL);
    }
    const saved = saveSettings({ ...settings, advance: now });
    if (state && saved.rotation && saved.rotationIds.includes(String(source.id))) {
      writeJson(path.join(root, 'state.json'), { ...state,
        rotationState: { id: String(source.id), since: now, advance: saved.advance, groupId: saved.activeGroupId } });
    }
    const result = syncNow();
    if (result.error) throw new Error(result.error);
    updateTheme(result.state || state, saved);
    return view();
  });
  orca.panels.handle('libraryAction', async (input) => {
    if (!input || !/^\d{1,20}$/.test(input.id)) throw new Error('壁纸编号无效');
    const settings = readSettings();
    const wallpaper = library?.find((entry) => entry.id === input.id);
    if (!wallpaper) throw new Error('请先从本机壁纸库选择一项');
    if (input.action === 'hide') {
      settings.hiddenIds = [...new Set([...settings.hiddenIds, input.id])];
      return saveSettings(settings);
    }
    if (input.action === 'restore') {
      settings.hiddenIds = settings.hiddenIds.filter((id) => id !== input.id);
      return saveSettings(settings);
    }
    if (input.action === 'select') {
      settings.libraryId = input.id;
      settings.customPath = '';
      settings.follow = false;
      settings.rotation = false;
      settings.advance = Date.now();
      saveSettings(settings);
      const result = syncNow();
      if (result.error) throw new Error(result.error);
      return view();
    }
    if (input.action === 'remove') throw new Error('移除工坊文件需要单独确认');
    throw new Error('不支持的壁纸操作');
  });
}
