import { marketHome } from './runtime.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const root = marketHome ?? path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(root, 'settings.json');
export const defaults = Object.freeze({
  wallpaper: 65, surface: 0, card: 0, fit: 'cover', position: 'center', follow: true, motion: true,
  thumbnailFallback: false, libraryId: '', customPath: '', rotation: false, rotationIds: [], interval: 5, shuffle: false, advance: 0,
  rotationGroups: [], activeGroupId: '',
  fps: 0, videoHeight: 1080, clipSeconds: 12, brightness: 100, contrast: 100, saturation: 100, blur: 0,
  glassTint: '#67DCE7', glassBlur: 16, scrim: 0, playbackRate: 1, flip: false, pauseOnBlur: false, pauseOnHidden: true, startPaused: false,
  accent: '#4F8CFF', glassBorder: 0.35, sidebarAlpha: 0, sidebarPanelAlpha: 0, sidebarBlur: 0,
  textColor: '#FFFFFF', followTextTheme: false, leftFollowSurface: false,
  browserTextColor: '', emulatorTextColor: '', terminalTextColor: '',
  secondaryTextColor: '#E0E0E0', leftTextFollowPrimary: true, leftTextColor: '#FFFFFF',
  rightTextFollowPrimary: true, rightTextColor: '#FFFFFF', inputTextFollowPrimary: true, inputTextColor: '#FFFFFF',
  iconFollowPrimary: true, iconColor: '#FFFFFF', textShadow: true, shadowColor: '#000000',
  shadowStrength: 60, shadowBlur: 3, autoTextContrast: false,
  rightSidebarAlpha: 0, rightSidebarBlur: 0, settingsAlpha: 0, settingsBlur: 0,
  landingAlpha: 0, landingBlur: 0, bubbleAlpha: 18, bubbleBlur: 3,
  projectAlpha: 0, projectBlur: 0, paneAlpha: 0, paneBlur: 0, terminalAlpha: 0, terminalBlur: 0,
  browserAlpha: 0, browserBlur: 0, emulatorAlpha: 0, emulatorBlur: 0,
  automationPageAlpha: 0, automationPageBlur: 0, taskPageAlpha: 0, taskPageBlur: 0,
  artifactPageAlpha: 0, artifactPageBlur: 0, pluginPageAlpha: 0, pluginPageBlur: 0,
  skillPageAlpha: 0, skillPageBlur: 0,
  catalogBarAlpha: 0, catalogBarBlur: 0, catalogCardAlpha: 0, catalogCardBlur: 0,
  titlebarAlpha: 0, titlebarBlur: 0, filePreviewAlpha: 0, filePreviewBlur: 0, hoverCardAlpha: 61, hoverCardBlur: 16,
  glassSettingsCardsClear: false, glassSettingsWindowClear: false,
  transition: 'cut', transitionSpeed: 'normal', videoVolume: 0, videoAudio: false,
  typeFilter: ['video', 'web', 'image', 'scene'], ratingFilter: ['everyone', 'pg13', 'mature', 'unrated'], orientation: 'all', hiddenIds: [],
});

// Short, bounded theme image markers for live per-surface controls.
export const surfaces = { settings:'sw', landing:'ld', bubble:'bu', project:'pj', pane:'pn', terminal:'tm', browser:'br', emulator:'em', catalogBar:'mb', catalogCard:'mc',
  automationPage:'u', taskPage:'v', artifactPage:'w', pluginPage:'x', skillPage:'y' };
function surfaceMarkers(settings) {
  const parts = [];
  for (const [name, code] of Object.entries(surfaces)) {
    for (const suffix of ['Alpha','Blur']) {
      const key = name + suffix;
      const value = name === 'settings' && settings.glassSettingsWindowClear ? 0 : settings[key];
      if (Number.isInteger(value) && value !== defaults[key])
        parts.push(code + (suffix === 'Alpha' ? 'a' : 'b') + value + '-');
    }
  }
  // Position letters G through X cannot collide with hex digits.
  if (!settings.followTextTheme) ['browser','emulator','terminal'].forEach((name,i) => {
    const color = settings[name+'TextColor'];
    if (/^#[0-9A-F]{6}$/i.test(color))
      parts.push([...color.slice(1).toUpperCase()].map((v,j)=>String.fromCharCode(71+i*6+j)+v).join('')+'-');
  });
  if (settings.glassSettingsCardsClear) parts.push('cc1-');
  return parts.join('');
}

export function normalizeSettings(value = {}) {
  const percentage = (key) => Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 100 ? value[key] : defaults[key];
  const choice = (key, choices) => choices.includes(value[key]) ? value[key] : defaults[key];
  const toggle = (key) => typeof value[key] === 'boolean' ? value[key] : defaults[key];
  const integer = (key, min, max) => Number.isInteger(value[key]) && value[key] >= min && value[key] <= max ? value[key] : defaults[key];
  const workshopId = (entry) => typeof entry === 'string' && /^\d{1,20}$/.test(entry);
  const stringArray = (entry, allowed) => Array.isArray(entry) ? [...new Set(entry.filter((item) => allowed.includes(item)))] : defaults[entry];
  const color = typeof value.glassTint === 'string' && /^#[0-9a-f]{6}$/i.test(value.glassTint) ? value.glassTint.toUpperCase() : defaults.glassTint;
  const accent = typeof value.accent === 'string' && /^#[0-9a-f]{6}$/i.test(value.accent) ? value.accent.toUpperCase() : defaults.accent;
  const textColor = typeof value.textColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.textColor) ? value.textColor.toUpperCase() : defaults.textColor;
  const validColor = (key) => typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key]) ? value[key].toUpperCase() : defaults[key];
  const groupList = Array.isArray(value.rotationGroups) ? value.rotationGroups.flatMap((group) => {
    if (!group || typeof group !== 'object' || typeof group.id !== 'string' || !group.id || typeof group.name !== 'string') return [];
    return [{ id: group.id.slice(0, 80), name: group.name.slice(0, 80),
      interval: Number.isInteger(group.interval) && group.interval >= 1 && group.interval <= 1440 ? group.interval : 5,
      order: group.order === 'random' ? 'random' : 'sequential',
      rotationIds: Array.isArray(group.rotationIds) ? [...new Set(group.rotationIds.filter(workshopId))] : [] }];
  }) : [];
  const selectedGroup = groupList.find((group) => group.id === value.activeGroupId);
  const legacyIds = Array.isArray(value.rotationIds) ? [...new Set(value.rotationIds.filter(workshopId))] : [];
  return {
    wallpaper: percentage('wallpaper'), surface: percentage('surface'), card: percentage('card'), fit: choice('fit', ['cover', 'contain', 'tile']),
    position: choice('position', ['center', 'top', 'bottom', 'left', 'right']),
    follow: toggle('follow'), motion: toggle('motion'), thumbnailFallback: toggle('thumbnailFallback'),
    libraryId: workshopId(value.libraryId) ? value.libraryId : '',
    customPath: typeof value.customPath === 'string' && /^[A-Za-z]:[\\/]/.test(value.customPath) &&
      /\.(jpg|jpeg|png|webp|gif|bmp|mp4|webm|mkv|mov|avi|m4v)$/i.test(value.customPath) ? value.customPath : '',
    rotation: toggle('rotation'), rotationIds: selectedGroup ? selectedGroup.rotationIds : legacyIds,
    interval: selectedGroup ? selectedGroup.interval : integer('interval', 1, 1440),
    shuffle: selectedGroup ? selectedGroup.order === 'random' : toggle('shuffle'), advance: integer('advance', 0, Number.MAX_SAFE_INTEGER),
    rotationGroups: groupList, activeGroupId: selectedGroup?.id || '',
    fps: integer('fps', 0, 60), videoHeight: 1080, clipSeconds: integer('clipSeconds', 4, 60),
    brightness: integer('brightness', 40, 160), contrast: integer('contrast', 40, 200),
    saturation: integer('saturation', 0, 200), blur: integer('blur', 0, 60),
    glassTint: color, accent, textColor, followTextTheme: toggle('followTextTheme'),
    leftFollowSurface: toggle('leftFollowSurface'),
    browserTextColor: validColor('browserTextColor'), emulatorTextColor: validColor('emulatorTextColor'),
    terminalTextColor: validColor('terminalTextColor'),
    secondaryTextColor: validColor('secondaryTextColor'), leftTextFollowPrimary: toggle('leftTextFollowPrimary'),
    leftTextColor: validColor('leftTextColor'), rightTextFollowPrimary: toggle('rightTextFollowPrimary'),
    rightTextColor: validColor('rightTextColor'), inputTextFollowPrimary: toggle('inputTextFollowPrimary'),
    inputTextColor: validColor('inputTextColor'), iconFollowPrimary: toggle('iconFollowPrimary'),
    iconColor: validColor('iconColor'), textShadow: toggle('textShadow'), shadowColor: validColor('shadowColor'),
    shadowStrength: integer('shadowStrength', 0, 100), shadowBlur: integer('shadowBlur', 0, 20),
    autoTextContrast: toggle('autoTextContrast'), glassBlur: integer('glassBlur', 0, 60),
    scrim: typeof value.scrim === 'number' && value.scrim >= 0 && value.scrim <= 1 ? value.scrim : defaults.scrim,
    glassBorder: typeof value.glassBorder === 'number' && value.glassBorder >= 0 && value.glassBorder <= 1 ? value.glassBorder : defaults.glassBorder,
    sidebarAlpha: integer('sidebarAlpha', 0, 100), sidebarPanelAlpha: integer('sidebarPanelAlpha', 0, 100), sidebarBlur: integer('sidebarBlur', 0, 60),
    rightSidebarAlpha: integer('rightSidebarAlpha', 0, 100), rightSidebarBlur: integer('rightSidebarBlur', 0, 60),
    ...Object.fromEntries(Object.keys(surfaces).flatMap(name => [
      [name+'Alpha', percentage(name+'Alpha')], [name+'Blur', integer(name+'Blur', 0, 60)]
    ])),
    titlebarAlpha: integer('titlebarAlpha', 0, 100), titlebarBlur: integer('titlebarBlur', 0, 60),
    filePreviewAlpha: integer('filePreviewAlpha', 0, 100), filePreviewBlur: integer('filePreviewBlur', 0, 60),
    hoverCardAlpha: integer('hoverCardAlpha', 0, 100), hoverCardBlur: integer('hoverCardBlur', 0, 60),
    glassSettingsCardsClear: toggle('glassSettingsCardsClear'), glassSettingsWindowClear: toggle('glassSettingsWindowClear'),
    playbackRate: typeof value.playbackRate === 'number' && value.playbackRate >= 0.5 && value.playbackRate <= 2 ? value.playbackRate : defaults.playbackRate,
    flip: toggle('flip'), pauseOnBlur: toggle('pauseOnBlur'), pauseOnHidden: toggle('pauseOnHidden'), startPaused: toggle('startPaused'),
    transition: choice('transition', ['cut', 'fade', 'push', 'wipe', 'iris', 'zoom', 'bars', 'random']),
    transitionSpeed: choice('transitionSpeed', ['fast', 'normal', 'slow']),
    videoVolume: typeof value.videoVolume === 'number' && value.videoVolume >= 0 && value.videoVolume <= 1 ? value.videoVolume : defaults.videoVolume,
    videoAudio: toggle('videoAudio'),
    typeFilter: stringArray('typeFilter', ['video', 'web', 'image', 'scene']),
    ratingFilter: stringArray('ratingFilter', ['everyone', 'pg13', 'mature', 'unrated']),
    orientation: choice('orientation', ['all', 'landscape', 'portrait']),
    hiddenIds: Array.isArray(value.hiddenIds) ? [...new Set(value.hiddenIds.filter(workshopId))] : [],
  };
}

export function readSettings() {
  try { return normalizeSettings(JSON.parse(fs.readFileSync(configPath, 'utf8'))); }
  catch (error) { if (error.code === 'ENOENT') return { ...defaults }; throw error; }
}

export function writeJson(file, data) {
  const temp = path.join(root, `.wallpaper-${randomUUID()}.tmp`);
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  try { fs.renameSync(temp, file); } finally { fs.rmSync(temp, { force: true }); }
}

export function saveSettings(settings) {
  const normalized = normalizeSettings(settings);
  // Leave old settings files unchanged when the optional link is off.
  const stored = {...normalized};
  if (!stored.leftFollowSurface) delete stored.leftFollowSurface;
  writeJson(configPath, stored);
  return normalized;
}

export function readState() {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export function palette(settings,bright) {
  if(settings.followTextTheme) return {};
  const primary=settings.autoTextContrast ? (bright?'#16171A':'#FFFFFF') : settings.textColor;
  const secondary=settings.autoTextContrast ? (bright?'#373941':'#E0E0E0') : settings.secondaryTextColor;
  return {'--chart-1':primary,'--chart-2':secondary,'--chart-3':settings.leftTextFollowPrimary?primary:settings.leftTextColor,
    '--chart-4':settings.rightTextFollowPrimary?primary:settings.rightTextColor,
    '--chart-5':settings.inputTextFollowPrimary?primary:settings.inputTextColor};
}
function isBright(image) {
  const result=spawnSync(process.env.ORCA_WALLPAPER_FFMPEG||'ffmpeg.exe',
    ['-v','error','-nostdin','-i',path.join(root,'theme',image),'-frames:v','1','-vf','scale=1:1:flags=area','-pix_fmt','gray','-f','rawvideo','-'],
    {windowsHide:true,timeout:3000});
  return result.status===0 && result.stdout[0]>139;
}

export function updateTheme(state, settings = readSettings()) {
  if (!state) return;
  let image = `wallpaper-${state.slot}.jpg`;
  // Use the existing theme image URL to carry bounded values without
  // unsupported theme tokens or extra precision in the packed opacity.
  const folder = path.join(root,'theme');
  const source = path.join(folder,image);
  const marker = path.join(root,'preview-cache.json');
  let previous;
  if (fs.existsSync(marker)) previous = JSON.parse(fs.readFileSync(marker,'utf8')).image;
  let streamMarker = '';
  if (state.live) {
    try {
      const {port} = JSON.parse(fs.readFileSync(path.join(root,'live-status.json'),'utf8'));
      if ([38281,37281,36281].includes(port)) streamMarker = `port${port}-`;
    } catch { /* first launch uses the primary port */ }
  }
  const markers = streamMarker + surfaceMarkers(settings);
  if (fs.existsSync(source) && (markers || settings.filePreviewAlpha || settings.filePreviewBlur)) {
    image = `preview-${state.slot}-${markers}pa${settings.filePreviewAlpha}-pb${settings.filePreviewBlur}.jpg`;
    const dest = path.join(folder,image);
    const before = fs.statSync(source);
    if (!fs.existsSync(dest) || fs.statSync(dest).ino !== before.ino) {
      const tmp = path.join(root,'.wallpaper-'+randomUUID()+'.tmp');
      try {
        try { fs.linkSync(source,tmp); }
        catch (err) {
          if (!['EPERM','ENOTSUP','EINVAL','EXDEV'].includes(err.code)) throw err;
          fs.copyFileSync(source,tmp);
        }
        fs.renameSync(tmp,dest);
      } finally { fs.rmSync(tmp,{force:true}); }
    }
  }
  const video = `wallpaper-${state.slot}.mp4`;
  const colors = palette(settings, settings.autoTextContrast && isBright(image));
  const modes = { light: ['#fbfbfc', '#16171a'], dark: ['#191b21', '#f1f2f5'] };
  for (const [base, [background, foreground]] of Object.entries(modes)) {
    const file = path.join(root, 'theme', `${base}.json`);
    const backgroundStyle = {
      path: image, ...(!state.live && state.motion && settings.motion && settings.fit !== 'tile' ? { videoPath: video } : {}),
      // The stylesheet shipped on this Orca build decodes the glass values from opacity.
      // Pack compatible settings in Orca's accepted background opacity number.
      opacity: [settings.wallpaper, settings.surface, settings.card, settings.sidebarAlpha,
        settings.sidebarPanelAlpha, settings.rightSidebarAlpha, settings.sidebarBlur, settings.rightSidebarBlur]
        .reduce((acc, value, index) => acc * (index < 6 ? 101 : 61) + value, 0) / (101 ** 6 * 61 ** 2),
      size: settings.fit, position: settings.position,
    };
    const definition = { schemaVersion: 1, base, tokens: {
      // Orca 1.4.308 rejects the entire theme for unknown CSS token names.
      '--background': background, '--foreground': foreground, ...colors,
      // A supported sidebar token survives even when Orca replaces the image URL with a theme slot.
      ...(settings.leftFollowSurface ? {'--worktree-sidebar': background} : {}),
    }, background: backgroundStyle };
    if (!fs.existsSync(file) || JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) !== JSON.stringify(definition)) {
      writeJson(file, definition);
    }
  }
  if (previous !== image) {
    writeJson(marker,{image});
    if (/^preview-[01]-(?:port(?:38|37|36)281-)?(?:(?:sw|ld|bu|pj|pn|tm|br|em|mb|mc|[u-y])[ab][0-9]{1,3}-){0,30}(?:(?:[G-X][0-9A-F]){6}-){0,3}(?:cc1-)?pa[0-9]{1,3}-pb[0-9]{1,2}\.jpg$/.test(previous))
      fs.rmSync(path.join(folder,previous),{force:true});
  }
}
