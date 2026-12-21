# DSH 可见推理翻译（可选）

仅支持 Windows Orca 1.4.316 中与补丁哈希一致的构建。此功能独立于壁纸面板，无需同时安装。它只处理 Orca 已显示的 DSH 推理文本，不读取隐藏内容。可切换原文、译文，失败后可重试。

## 数据和授权

安装后，打开可见的 DSH 推理内容会自动将符合条件的段落发送到 Microsoft Edge 翻译服务（Bing），目标为简体中文。历史消息也可能触发请求。简单的敏感词过滤无法可靠识别所有私人信息、路径、标识符或密钥。请勿在涉及敏感内容的环境中安装。第三方服务可能变化或不可用。

## 安装与回退

使用 Node.js 22 或更高版本，在仓库根目录打开 PowerShell。将 $app 设为包含 Orca.exe 的目录。先完全退出 Orca 并备份 resources 下的 app.asar 及相关渲染文件。保留此版本的补丁以便回退。

~~~powershell
$app = Read-Host 'Orca 安装目录'
node dsh-translation/patch.cjs check "$app"
~~~

两项均为 original 时，只有在同意上述数据传输后才执行以下安装命令。

~~~powershell
node dsh-translation/patch.cjs install "$app" --allow-microsoft-translation
node dsh-translation/patch.cjs check "$app"
~~~

两项均为 translated 后启动 Orca。要停用并恢复原始文件，完全退出 Orca 后执行以下命令。

~~~powershell
node dsh-translation/patch.cjs restore "$app"
node dsh-translation/patch.cjs check "$app"
~~~

脚本会修改两个本地渲染模块及其 ASAR 索引中的长度和校验值。应用更新可能覆盖补丁。版本或哈希不符时请停止，不要将旧资源复制到新版本。

## 开发验证

在独立的测试目录中复制本目录，安装 React 18.3.1、React DOM 18.3.1 和 Playwright，并安装其 Chromium 浏览器。运行 node test.cjs。测试仅使用模拟翻译结果。

推理分段与调度代码来自 DeepSeek DSH，保留 [MIT 许可](LICENSE-DSH)。仓库不含 Orca 应用包或原始渲染模块。
