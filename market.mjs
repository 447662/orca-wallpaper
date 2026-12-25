import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Select the companion directory before loading the shared settings modules.
// Only import code from the approved plugin bundle.
export default async function activate(orca) {
  const home = path.join(os.homedir(), 'orca-wallpaper');
  const required = ['machine.json','stream-id','theme/light.json','theme/dark.json',
    'live.py','.venv/Scripts/pythonw.exe'];
  if (process.platform !== 'win32' || !required.every(file => fs.existsSync(path.join(home,file)))) {
    orca.panels.handle('read', () => { throw new Error(
      '请先在 Windows 用户主目录的 orca-wallpaper 文件夹完成配套安装。请让 Agent 按 https://github.com/447662/orca-wallpaper/blob/v1.0.10/INSTALL.md 的市场版步骤操作，完成后重新加载插件。'
    ); });
    orca.panels.handle('library', () => ({ entries: [], total: 0 }));
    return;
  }
  const { selectMarketHome } = await import('./runtime.mjs');
  selectMarketHome(home);
  const { default: start } = await import('./settings-panel/worker.mjs');
  return start(orca);
}