# Wallpaper Engine for Orca

![Wallpaper Engine for Orca 封面插画](cover.jpg)

**Windows · v1.0.3 · [MIT](LICENSE)**

**市场安装只提供设置面板。** 请按[市场版配套说明](INSTALL.md)手动安装主题、本地渲染服务及界面补丁。需要 Steam Wallpaper Engine、Python、Node.js 和 FFmpeg。面板使用当前用户权限访问本地文件和启动程序。界面补丁会修改 Orca 安装资源，请先备份。项目不附带工坊壁纸。


在 Windows 版 Orca 里显示 Wallpaper Engine 壁纸。可以跟随桌面、固定一张，或只在 Orca 内轮换。右侧「壁纸设置」提供本机壁纸库、播放列表、折叠式外观选项和取色器。

**先读 [给 Agent 的安装说明](INSTALL.md)**。非官方集成，包含两个开发插件、一个本地渲染服务和可回退的界面补丁。已用 Orca 1.4.309 原始资源验证补丁与回退。其他版本需要重新检查。

### 可直接交给目标设备 Agent 的提示词

> 请先确认是否已安装市场面板，按对应方式从 https://github.com/447662/orca-wallpaper 获取源码，先阅读 INSTALL.md，识别我实际使用的 Orca 安装位置，备份并按说明安装。保留现有工作区和设置，使用这台机器自己的壁纸库。验证动态播放、窗口缩放、重启和回退路径，不创建计划任务，不自动更新。

### 工作方式

- `theme/` 声明浅色和深色主题。首次同步在本机生成主题定义和静态首帧。
- `settings-panel/` 使用 Orca 组件，运行受信任的本地 worker，按需调用 Python 取色器和 FFmpeg 缩略图工具。
- `live.py` 在本机回环地址提供 MJPEG。视频用 OpenCV 解码，网页和场景用 Wallpaper Engine 独立渲染，只采集渲染窗口的客户区。静态图片直接读取。
- `sidebar-wallpaper.mjs` 备份并更新样式、兼容版本的窗口按钮颜色逻辑和 ASAR 索引。这会改变官方资源校验值，更新或修复安装可能覆盖它。
- `run.pyw` 是手动启动入口，冷启动前检查并重新应用兼容的界面补丁，只在运行期间同步壁纸。渲染窗口的任务栏检查独立运行。没有安装器、开机启动项、计划任务或后台更新器。

### 使用限制

仓库不含壁纸、Orca 程序、用户配置或预编译依赖。默认居中等比铺满，长宽比不同时会裁掉部分边缘。独立渲染会占用 GPU 和 CPU。应用类型壁纸不支持，壁纸流不传音频。部分播放参数和导入的 DSH 特效仅保留配置，并非所有选项都能在渲染端生效。

本地测试用 `node --test tests/portable.test.mjs`，覆盖主题生成、中文和空格路径、重复打补丁、拒绝外部修改及还原。测试不需要运行 Orca。
