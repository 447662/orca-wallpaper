import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const patch = {textColor:'#F8F6FF', secondaryTextColor:'#E3DDF0', autoTextContrast:false,
  followTextTheme:false, surface:62, leftTextFollowPrimary:true, rightTextFollowPrimary:false,
  rightTextColor:'#161322', inputTextFollowPrimary:true};
const req = {scheme:'dark'};

async function fixture(t, sample = async () => ({patch, live:false, samples:1, before:60, after:99})) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-recommend-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  fs.mkdirSync(path.join(dir,'theme'));
  fs.mkdirSync(path.join(dir,'settings-panel'));
  for (const name of ['runtime.mjs','settings.mjs','settings-panel/recommend.mjs']) {
    fs.copyFileSync(new URL('../' + name, import.meta.url), path.join(dir,name));
  }
  const load = name => import(pathToFileURL(path.join(dir,name)));
  const api = await load('settings.mjs');
  const {registerRecommendations} = await load('settings-panel/recommend.mjs');
  assert.equal(api.root, dir);
  const state = {key:'private path', title:'scene', slot:0, motion:true, live:true};
  const setState = s => api.writeJson(path.join(dir,'state.json'),s);
  const original = api.saveSettings({...api.defaults, customPath:path.join(dir,'example.mp4'), playbackRate:1.5,
    follow:false, brightness:113, leftTextFollowPrimary:false, leftTextColor:'#A1A2A3', inputTextFollowPrimary:false});
  setState(state);
  api.updateTheme(state, original);
  const read = name => fs.readFileSync(path.join(dir,name),'utf8');
  const files = () => ['settings.json','theme/dark.json','theme/light.json','state.json'].map(read);
  const handlers = {};
  registerRecommendations({panels:{handle:(k,fn)=>handlers[k]=fn}}, () => ({settings:api.readSettings()}), sample);
  return {api, handlers, files, read, original, setState, state, dir};
}

test('analysis is read-only; both theme files follow apply; undo restores exact bytes', async t => {
  const {handlers, files, read, original} = await fixture(t);
  const previous = files();
  const rec = await handlers.recommend(req);
  assert.deepEqual(files(), previous);
  assert.ok(!JSON.stringify(rec).includes('private path'));
  const result = handlers.applyRecommendation(rec);
  assert.deepEqual(result.settings, {...original,...patch});
  for (const scheme of ['dark','light']) {
    const theme = JSON.parse(read('theme/'+scheme+'.json'));
    assert.equal(theme.tokens['--chart-1'], patch.textColor);
    assert.equal(theme.tokens['--chart-4'], patch.rightTextColor);
    assert.equal(theme.tokens['--chart-5'], patch.textColor);
    assert.equal(Math.floor(theme.background.opacity * 101**2) % 101, 62);
  }
  assert.throws(() => handlers.applyRecommendation(rec), /重新推荐/);
  handlers.undoRecommendation(result.undo);
  assert.deepEqual(files(), previous);
});

test('refuse wrong theme, new wallpaper, changed settings, stale undo and non-color writes', async t => {
  const {handlers, api, original, files, state, setState} = await fixture(t);
  const before = files();
  const rec = await handlers.recommend(req);
  assert.throws(() => handlers.applyRecommendation({...rec,scheme:'light'}), /重新推荐/);
  for (const invalid of [{surface:101}, {brightness:150}, {textColor:'invalid'}, {customPath:'bad.jpg'}])
    assert.throws(() => handlers.applyRecommendation({...rec,patch:invalid}), /无效/);
  assert.deepEqual(files(),before);
  setState({...state, key:'another'});
  assert.throws(() => handlers.applyRecommendation(rec), /重新推荐/);
  setState(state);
  api.saveSettings({...original, brightness:140});
  assert.throws(() => handlers.applyRecommendation(rec), /重新推荐/);
  const saved = handlers.applyRecommendation(await handlers.recommend(req));
  api.saveSettings({...saved.settings, textColor:'#EEEEEE'});
  assert.throws(() => handlers.undoRecommendation(saved.undo), /另行修改/);
  assert.equal(api.readSettings().textColor, '#EEEEEE');
});

test('revising just the right sidebar keeps the pre-recommendation undo point', async t => {
  const {handlers, files} = await fixture(t);
  const original = files();
  const first = handlers.applyRecommendation(await handlers.recommend(req));
  const revised = await handlers.recommend(req);
  const second = handlers.applyRecommendation({...revised, previous:first.undo, patch:{rightTextFollowPrimary:true}});
  assert.deepEqual(second.settings, {...first.settings, rightTextFollowPrimary:true});
  assert.deepEqual(second.undo.patch, first.undo.patch);
  handlers.undoRecommendation(second.undo);
  assert.deepEqual(files(), original);
});

test('link left background over an existing recommendation, preserve glass values and undo both', async t => {
  const {api, handlers, files, original, state, dir, read} = await fixture(t);
  const still = path.join(dir, 'theme', 'wallpaper-0.jpg');
  fs.writeFileSync(still, 'fixture');
  const custom = api.saveSettings({...original, sidebarAlpha:17, sidebarPanelAlpha:29, sidebarBlur:7,
    glassSettingsCardsClear:true, bubbleAlpha:35, filePreviewAlpha:12});
  api.updateTheme(state, custom);
  const previous = files();
  const first = handlers.applyRecommendation(await handlers.recommend(req));
  const revised = await handlers.recommend(req);
  const second = handlers.applyRecommendation({...revised, previous:first.undo,
    patch:{...patch,leftFollowSurface:true}});
  assert.deepEqual(second.settings, {...first.settings, leftFollowSurface:true});
  assert.equal(second.undo.patch.leftFollowSurface, false);
  assert.equal(second.undo.patch.textColor, original.textColor);
  const alias = 'preview-0-bua35-cc1-pa12-pb0.jpg';
  for (const scheme of ['dark','light']) {
    const theme = JSON.parse(read('theme/'+scheme+'.json'));
    assert.equal(theme.background.path, alias);
    assert.equal(theme.tokens['--worktree-sidebar'], theme.tokens['--background']);
    assert.equal(Math.floor(theme.background.opacity * 101**2) % 101, 62);
  }
  assert.equal(read('theme/'+alias), 'fixture');
  handlers.undoRecommendation(second.undo);
  assert.deepEqual(files(), previous);
  assert.ok(!('--worktree-sidebar' in JSON.parse(read('theme/dark.json')).tokens));
  assert.ok(fs.existsSync(path.join(dir,'theme',alias)));
  assert.equal(fs.readFileSync(still,'utf8'), 'fixture');
});

test('the renderer must match the selected wallpaper before sampling', async t => {
  const {api, handlers, dir, state, files} = await fixture(t);
  const original = files();
  const status = key => api.writeJson(path.join(dir,'live-status.json'), {key, time:Date.now()/1000});
  status('other');
  await assert.rejects(handlers.recommend(req), /切换壁纸/);
  status(state.key);
  const proposal = await handlers.recommend(req);
  assert.ok(!JSON.stringify(proposal).includes(dir));
  assert.deepEqual(files(), original);
});

test('interrupted analysis never results in an applicable proposal', async t => {
  let release;
  const {handlers, setState, state} = await fixture(t, () => new Promise(resolve => { release = resolve; }));
  const pending = handlers.recommend(req);
  await assert.rejects(handlers.recommend(req), /正在取样/);
  setState({...state,slot:1});
  release({patch});
  await assert.rejects(pending, /重新推荐/);
  setState(null);
  await assert.rejects(handlers.recommend(req), /没有可读取/);
});

test('a theme failure restores settings, and an unrelated playback change survives undo', async t => {
  const {handlers, api, original, dir} = await fixture(t);
  const rec = await handlers.recommend(req);
  const broken = path.join(dir,'theme','dark.json');
  const saved = fs.readFileSync(broken);
  fs.writeFileSync(broken,'{');
  assert.throws(() => handlers.applyRecommendation(rec));
  assert.deepEqual(api.readSettings(), original);
  fs.writeFileSync(broken,saved);
  const result = handlers.applyRecommendation(rec);
  api.saveSettings({...result.settings, fps:27});
  handlers.undoRecommendation(result.undo);
  assert.deepEqual(api.readSettings(), {...original, fps:27});
});
