import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizeSettings, readSettings, readState, root, saveSettings, updateTheme } from '../settings.mjs';

const fields = ['surface', 'textColor', 'secondaryTextColor', 'autoTextContrast', 'followTextTheme', 'leftFollowSurface',
  'leftTextFollowPrimary', 'rightTextFollowPrimary', 'inputTextFollowPrimary',
  'leftTextColor', 'rightTextColor', 'inputTextColor'];
const sampleFields = [...fields, 'position', 'fit', 'scrim', 'glassTint', 'sidebarAlpha', 'sidebarPanelAlpha',
  'rightSidebarAlpha', 'card', 'textShadow', 'shadowColor', 'shadowStrength'];
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const appearance = settings => digest(fields.map(k => settings[k]));
const changed = '壁纸或设置已变化，请重新推荐。';

function snapshot(scheme) {
  if (!['light', 'dark'].includes(scheme)) throw Error('无法识别当前主题。');
  const state = readState();
  if (!state || ![0, 1].includes(state.slot)) throw Error('当前没有可读取的壁纸，请先应用壁纸。');
  const settings = readSettings();
  let status;
  try { status = JSON.parse(fs.readFileSync(path.join(root, 'live-status.json'), 'utf8')); } catch {}
  const active = state.live && status && Math.abs(Date.now() - status.time * 1000) < 3500;
  if (active && status.key && status.key !== state.key) throw Error('正在切换壁纸，稍后请重新推荐。');
  const live = Boolean(active && status.key && state.motion && state.origin !== '原图');
  // Never send the file name in state.key, the local stream route or raw frames to the panel.
  const stamp = digest([scheme, state.key, state.slot, state.title, settings]);
  return {state, settings, stamp, live};
}

function sample({state, settings, live}, scheme, preview) {
  const script = fileURLToPath(new URL('./recommend.py', import.meta.url));
  const python = path.join(root, '.venv', 'Scripts', 'python.exe');
  return new Promise((resolve, reject) => {
    const child = execFile(python, ['-I', '-B', '-X', 'utf8', script],
      {cwd: root, windowsHide: true, encoding: 'utf8', timeout: preview ? 110000 : 8500, maxBuffer: 32768},
      (error, stdout) => {
        if (error && preview) return reject(Error(error.killed ? '对比预览已超时关闭。' : '无法打开对比预览，请检查配套环境中的 PySide6。'));
        if (error) return reject(Error(error.killed ? '取样超时，请稍后重试。' :
          '无法读取当前画面，请检查配套环境和壁纸是否已同步。'));
        try { resolve(JSON.parse(stdout)); } catch { reject(Error('取样结果无效，请重试。')); }
      });
    child.stdin.on('error', () => {}); // execFile reports a missing interpreter above.
    const colors = Object.fromEntries(sampleFields.map(key => [key, settings[key]]));
    child.stdin.end(JSON.stringify({scheme, settings: colors, live, slot: state.slot, preview}));
  });
}

function validate(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length)
    throw Error('没有可应用的配色。');
  const normalized = normalizeSettings(patch);
  if (Object.keys(patch).some(k => !fields.includes(k) || normalized[k] !== patch[k]))
    throw Error('推荐配色参数无效。');
}

// Do not call syncNow here: applying colors must never advance a playlist or launch an engine.
function commit(state, settings, patch) {
  validate(patch);
  const previous = Object.fromEntries(Object.keys(patch).map(k => [k, settings[k]]));
  const next = {...settings, ...patch};
  if (appearance(next) === appearance(settings)) return null;
  const saved = saveSettings(next);
  try {
    updateTheme(state, saved);
  } catch (error) {
    saveSettings(settings);
    updateTheme(state, settings);
    throw error;
  }
  return {patch: previous, stamp: appearance(saved)};
}

export function registerRecommendations(orca, view, analyze = sample) {
  let sampling = false;
  orca.panels.handle('recommend', async input => {
    if (sampling) throw Error('正在取样，请稍候。');
    const scheme = input?.scheme;
    const source = snapshot(scheme);
    sampling = true;
    try {
      const result = await analyze(source, scheme);
      if (snapshot(scheme).stamp !== source.stamp) throw Error(changed);
      validate(result.patch);
      return {...result, scheme, title: source.state.title || '当前壁纸', stamp: source.stamp};
    } finally { sampling = false; }
  });
  let showing = false;
  orca.panels.handle('previewRecommendation', async input => {
    if (showing) throw Error('对比预览已打开。');
    const source = snapshot(input?.scheme);
    if (source.stamp !== input.stamp) throw Error(changed);
    validate(input.patch);
    showing = true;
    try { return await analyze(source, input.scheme, input.patch); }
    finally { showing = false; }
  });
  orca.panels.handle('applyRecommendation', input => {
    const {state, settings, stamp} = snapshot(input?.scheme);
    if (stamp !== input?.stamp) throw Error(changed);
    // Consecutive suggestions share one undo point until the user edits the colors.
    const prior = input.previous?.stamp === appearance(settings) ? input.previous.patch : null;
    if (prior) validate(prior);
    const undo = commit(state, settings, input.patch);
    if (undo && prior) undo.patch = {...undo.patch, ...prior};
    return {...view(), undo};
  });
  orca.panels.handle('undoRecommendation', input => {
    const state = readState(), settings = readSettings();
    if (!state || appearance(settings) !== input?.stamp)
      throw Error('配色已另行修改，未覆盖新设置。');
    commit(state, settings, input.patch);
    return view();
  });
}
