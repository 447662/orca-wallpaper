# Windows 安装与回退指南

供目标电脑上的 Agent 逐步执行。使用普通用户 PowerShell。仓库放在独立、可写且长期保留的位置，避开 Orca 安装目录。不要复制其他电脑的数据库、授权、壁纸流地址、快捷方式或构建备份。

**从旧版升级到 v1.0.10 时**，请先备份本机设置和已有修改，同步更新面板及本地配套文件。仅更新市场面板不会更新本地服务和界面补丁。保留原有 `stream-id`，按下文验证并加载插件后完全退出 Orca，再检查并应用补丁，保留本机壁纸库与配置。

## 市场版与源码版二选一

**已从市场安装 Wallpaper Engine for Orca 的用户**只需用市场版面板。它会访问当前 Windows 账户下固定的配套目录，读取设置并启动本地程序。请只使用自己控制的目录，审查源码后再授权。面板不会自动下载依赖或修改 Orca。按下列步骤完成配套安装。

1. 先检查第 1 步的环境。在 PowerShell 里用以下命令替代第 1 步的克隆和切换目录命令。若目标已存在，先核实来源和本地修改，不覆盖已有文件。

~~~powershell
Set-Location $HOME
git clone --branch v1.0.10 https://github.com/447662/orca-wallpaper.git orca-wallpaper
Set-Location orca-wallpaper
~~~

2. 继续第 1 步的环境检查及第 2 至 5 步。第 3 步只加载 theme，跳过所有针对 settings-panel 的开发插件命令，避免重复面板。首次启动完成后检查市场面板能否读取当前壁纸。升级时配套目录与市场版须保持同一版本，使用对应标签，勿直接拉取开发分支。
3. 卸载时从市场移除面板，第 6 步只卸载 theme 并回退资源。只移除市场面板不会恢复程序资源。

**源码版或已使用开发插件的设备**继续使用原目录和两个开发插件，直接从第 1 步开始，无需重复安装市场版。

## 1. 环境与路径

使用 Windows 10/11 x64、Steam Wallpaper Engine、Node.js 22 或 24、Python 3.11 或 3.12 x64、FFmpeg 和 FFprobe。确保 Orca 和终端能从 PATH 找到相关工具。先在主屏应用一张本地视频或场景壁纸，并启动平时使用的 Orca。

```powershell
git clone https://github.com/447662/orca-wallpaper.git
Set-Location orca-wallpaper
Get-Command node,py,ffmpeg,ffprobe,orca
$windows = @(Get-Process Orca | Where-Object MainWindowTitle)
if ($windows.Count -ne 1) { throw '请确认唯一的 Orca 主窗口' }
$app = Split-Path -Parent $windows[0].Path
$app
Get-Item (Join-Path $app 'resources/app.asar')
Get-NetTCPConnection -LocalPort 39281,38281,37281,36281 -State Listen -ErrorAction SilentlyContinue
```

接下来均在仓库根目录执行。核实实际安装位置和桌面入口。若缺少 CLI，使用该安装目录 resources 下 bin 里的 orca.exe，以下用 orca 表示。先检查 orca --help 是否支持 plugin dev load。

记录旧主题、插件路径和快捷方式。本地服务按顺序尝试以上四个回环端口，实际端口见 live-status.json 的 port。若所有端口不可用，用 `netsh interface ipv4 show excludedportrange protocol=tcp` 检查系统保留范围。若已有同名插件，先核实来源并备份，避免重复安装。不要强制结束其他进程。如果组织策略、签名校验或权限禁止修改资源，停止并说明，不关闭安全检查。

## 2. 创建本机环境

保持同一个 PowerShell 会话。已有 machine.json 时核对 orcaDir，已有 stream-id 时不要覆盖。不要打印或同步本地流地址。

```powershell
if (!(Test-Path machine.json)) {
  @{orcaDir=$app} | ConvertTo-Json | Set-Content machine.json -Encoding utf8
}
if (!(Test-Path stream-id)) {
  node -e "require('fs').writeFileSync('stream-id',require('crypto').randomBytes(24).toString('hex'),{flag:'wx'})"
}
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -c "import cv2,win32gui,psutil,windows_capture,PIL,PySide6"
node --test tests/portable.test.mjs
```

只有 Python 3.11 时改用 py -3.11。Steam 自动定位失败可将 ORCA_WALLPAPER_ENGINE_ROOT 设为含 config.json 和 wallpaper64.exe 的目录。FFmpeg 可用 ORCA_WALLPAPER_FFMPEG 指定完整路径，FFprobe 需在同一目录。启动器和 Orca 也需要继承这些环境变量。

## 3. 首次同步及插件授权

保持 Orca 和 Wallpaper Engine 打开。逐条检查，失败时先处理原因。

```powershell
node sync.mjs --once
Get-Item theme/light.json,theme/dark.json,live-frame.jpg
orca plugin validate "$PWD\theme" --json
orca plugin validate "$PWD\settings-panel" --json
orca plugin dev load "$PWD\theme" --json
orca plugin dev load "$PWD\settings-panel" --json
orca plugin list --json
```

设置页是 trusted-worker，可访问本地文件、启动进程。先审查源码和权限。需要批准时按目标设备用户的授权和本机 CLI 提示操作，检查 orca plugin dev load --help，只用本次返回的指纹，不复制其他设备的授权。

在 Orca 外观里，将浅色和深色应用主题分别选为「Wallpaper Engine 同步（浅色）」和「Wallpaper Engine 同步（深色）」。打开右侧「壁纸设置」。此时可能只有首帧，继续安装界面补丁。不要直接修改配置数据库。

## 4. 安装或刷新界面补丁

先保存工作，通过应用菜单「文件 → 退出」正常退出，确认目标目录下的 Orca.exe 已经退出。不要只关闭到托盘。首次安装或升级时，在仓库外备份该版本的 resources/app.asar 和 resources/app.asar.unpacked/out/renderer/assets，记录版本和原始哈希。脚本还会在 builds 按版本保留基线，不要删除或提交。

```powershell
node sidebar-wallpaper.mjs --check
node sidebar-wallpaper.mjs
node sidebar-wallpaper.mjs --check
```

首次检查会生成本地基线。完成后应显示 captionStatus 为 installed、match 为 true、archiveNeedsWrite 和 captionChange 为 false。若资源结构、哈希或索引大小异常，停止安装，不强制改哈希。

### 已安装设备更新与右上角灰底排查

1. 源码版在现有插件目录检查 git status 和远端。若使用本仓库且工作区干净，执行 git pull --ff-only origin main。若有本地改动，先备份并人工合并。保留本机 machine.json、settings.json、stream-id、builds 和壁纸库。不要从其他设备复制程序资源。
2. 按第 3 步重新验证、加载两个插件。保存工作，退出 Orca，再按第 4 步应用并复查。只拉取代码或重启 run.pyw 不会修改已经安装的按钮模块。
3. 右上角最小化、最大化和关闭按钮由原生窗口绘制。检查输出中的 version 是否对应实际启动的 Orca。captionStatus 为 original 表示原生模块尚未应用透明处理，installed 表示已写入。unsupported 表示无法安全匹配该版本，即使壁纸正常也可能有灰底。此时不要强改资源，只报告版本和检查输出，等待适配。
4. 按第 5 步启动。若 installed 仍有灰底，核对 machine.json 的 orcaDir 与正在运行的程序路径，以及浅色、深色的主题选择。切换最大化和普通窗口进行目视验证。
5. 打开「壁纸设置 → 外观 → 文件与图片预览」，将预览背景透明度调至 100%、模糊设为 0 像素，点击应用设置。旧设置会保留，升级后可手动调整。分别打开文本和图片，确认留白区域透出壁纸，再降低透明度检查底色变化。图片自己的白色像素会保留。

### 更新后预览变白或找不到壁纸设置

- 核对启动入口使用的配套目录。保留本机配置和备份，使用与面板版本匹配的完整源码，避免从旧备份单独覆盖样式文件。遇到 Outdated preview CSS 时先更新配套源码，再执行第 4 步。
- 执行第 4 步后检查 previewRulesInstalled 为 true。previewTransparency 与 previewBlur 是磁盘配置值，实际显示还需打开文件核对。回退原版后 previewRulesInstalled 为 false 属正常现象。
- 齿轮消失时，在本机执行 orca plugin list --json。只检查壁纸插件的 status 和 needsReconsent，不公开完整输出。若需重新授权，先核对来源和权限，由用户确认。市场版在插件管理中重新启用。源码版按第 3 步重新加载设置面板并使用此次提示的授权指纹。不要同时启用两个版本。
- 直接打开面板时，源码版执行 `orca plugin open local.wallpaper-engine-settings --panel settings`，市场版执行 `orca plugin open 447662.wallpaper-engine-settings --panel settings`。在「外观 → 文件与图片预览」选择「恢复透明预览」，再点击「应用设置」。按钮仅重置预览底色和模糊，请一并核对尚未应用的其他修改。

## 5. 启动及验收

```powershell
Start-Process -FilePath "$PWD\.venv\Scripts\pythonw.exe" -ArgumentList ('"' + "$PWD\run.pyw" + '"') -WorkingDirectory "$PWD"
```

以后手动使用这个入口。建议将桌面和开始菜单中的壁纸启动快捷方式都指向它。可另建快捷方式，目标为仓库 .venv 下 Scripts 里的 pythonw.exe，参数是加双引号的 run.pyw 完整路径，起始位置是仓库目录。保留原快捷方式。直接打开 Orca.exe 不会启动轮换循环。

- 检查 live-status.json，时间应更新，clients 至少为 1，动态壁纸的 frames 持续增长。确认画面在动，不能只看插件提示。
- 切换一张视频和一张场景，在窄窗、宽窗、最大化下核对标题栏、右侧灰边、窗口按钮和滚动条。检查任务栏无额外渲染窗口。
- 调整颜色，折叠和展开设置。图标、阴影、原生文字和部分玻璃参数需退出后重做第 4 步。等待旧渲染进程和启动器退出，再从上述入口重开，确认仍能播放。
- 场景和网页的专用窗口由 taskbar_guard.py 在独立线程中检查。只处理名称、窗口类和程序路径都匹配的渲染窗口。若出现额外图标，请核对 taskbar-error.log、渲染进程响应和第三方程序坞。窗口刚创建时图标可能短暂出现。
- 出错先查 startup-errors.log、last-tick.log、live-error.log、capture-size.json 和插件状态。若只有静态首帧，核实端口、主题和补丁版本。不要公开含路径的日志、画面或 stream-id。

### 可选的更新检查（Windows）

默认仅在从 run.pyw 启动时检查。若希望更新器直接重开 Orca 后也能发现样式丢失，先完成一次正常启动。经用户同意后，在任务计划程序中手动创建当前用户的「Orca 壁纸更新检查」任务。仅在登录时运行，使用普通权限，每分钟重复一次、无限期，已有实例运行时不启动新实例。

- 程序选择仓库内 .venv 下 Scripts 里的 pythonw.exe，起始目录为仓库根目录。
- 参数填写用双引号括起的 run.pyw 完整路径，后接空格和 `--guard`。它只执行一次检查，不启动 Orca，不提供轮换。
- 如需自动修复快捷方式，先备份桌面和开始菜单的 Orca.lnk，另行征得用户同意后再追加 `--repair-links`。只重定向这两个位置中指向已配置 Orca.exe 且无参数的同名快捷方式。自定义参数和其他安装位置保持原样。
- 更新后连续两次观察到相同的新资源才进行后台处理。运行中只提示一次，保存工作并从「文件 → 退出」退出后可等待下次检查，或直接从壁纸入口重开。后台不会关闭或重启程序。轮换仍需用 run.pyw 正常启动。
- update-status.json 中 settling 表示等待文件稳定，pending 表示等待退出，verified 表示补丁验证通过，failed 表示失败。失败后检查 startup-patch.log 和任务结果。若程序迁移，请先核对 machine.json。新版本若改变资源结构，可能仍需适配。

## 6. 更新与卸载

手动回退、卸载或计划升级前，先禁用上述可选任务，等待正在执行的检查结束，避免重新打补丁。启用过快捷方式修复时还需恢复备份的快捷方式。完成升级并验证后可重新启用任务。

升级 Orca 前先回退程序资源。升级后核实安装目录和 machine.json，完全退出后通过 run.pyw 启动。它会按当前版本备份、校验并重用兼容补丁。若更新器直接拉起 Orca 或重写快捷方式，请退出后改用上述入口。检查 startup-patch.log 及第 4、5 步的验收项。卸载回退后请使用原生入口，避免再次应用补丁。不要跨版本恢复旧 ASAR。更新插件前保留旧版和本地配置。如果脚本无法识别新版，保留原生界面等待适配。

卸载时先在 Orca 中切回原主题，再按本机 CLI 的帮助卸载两个开发路径。

```powershell
orca plugin dev unload "$PWD\settings-panel" --json
orca plugin dev unload "$PWD\theme" --json
```

正常退出 Orca，再执行以下资源回退命令。

```powershell
node sidebar-wallpaper.mjs --restore
node sidebar-wallpaper.mjs --restore --check
```

确认 match 为 true、archiveNeedsWrite 为 false，核对原始文件哈希，再使用原快捷方式启动。若升级已覆盖文件，先核实版本，必要时用官方同版本安装程序修复。保留用户配置和备份，不自行删除。
