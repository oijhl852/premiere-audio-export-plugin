# Premiere Pro 神奇妙妙工具

> **版本**: v1.0.0 | **平台**: Adobe Premiere Pro CC 2019+ (Windows)

## 功能说明

Adobe Premiere Pro CEP 插件，用于一键导出当前序列的音频并自动调用音频处理流水线（快速降噪加字幕）。

### 主要功能

1. **快速导出MP3**：将当前序列的入点至出点导出为 MP3 格式
2. **快速降噪提取字幕**：支持三种处理模式：
   - **模式A（离线）**：MSST 人声提取 + 本地 Whisper 字幕生成
   - **模式B（豆包字幕）**：MSST 人声提取 + 豆包音视频字幕生成 API
   - **模式C（ATA对齐）**：MSST 人声提取 + 豆包 ATA 音频文本对齐 API

## 安装步骤

### Windows 系统

#### 方法 1：手动安装（推荐）

1. **找到 CEP 插件目录**：
   ```
   C:\Users\[你的用户名]\AppData\Roaming\Adobe\CEP\extensions\
   ```
   
   如果目录不存在，请手动创建。

2. **复制插件文件夹**：
   将整个 `premiere-audio-export-plugin` 文件夹复制到上述目录中。

3. **启用调试模式**（重要）：
   - 打开注册表编辑器（运行 `regedit`）
   - 导航到：`HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.11`
   - 如果没有 `CSXS.11` 项，右键点击 `Adobe` → 新建 → 项，命名为 `CSXS.11`
   - 右键点击右侧空白处 → 新建 → 字符串值，命名为 `PlayerDebugMode`
   - 双击 `PlayerDebugMode`，设置值为 `1`
   - 对其他版本的 CSXS 重复此操作（CSXS.9, CSXS.10, CSXS.11 等）

4. **重启 Premiere Pro**

#### 方法 2：使用安装脚本

双击运行 `install.bat`

### macOS 系统

1. **找到 CEP 插件目录**：
   ```
   ~/Library/Application Support/Adobe/CEP/extensions/
   ```

2. **复制插件文件夹**并重启 Premiere Pro。

3. **启用调试模式**：
   ```bash
   defaults write com.adobe.CSXS.11 PlayerDebugMode 1
   ```

## 使用方法

### 1. 创建 MP3 导出预设（首次使用必须）

**在 Adobe Media Encoder 中创建预设：**

1. 打开 Adobe Media Encoder
2. 点击 "预设" 按钮 → "创建预设"
3. 设置：
   - 格式：**MP3**
   - 采样率：**44100 Hz**
   - 声道：**立体声**
   - 比特率：**320 kbps**
4. 保存预设名称为：`audio_mp3_320kbps`
5. 右键点击预设 → "导出预设" → 保存为 `.epr` 文件
6. 将 `.epr` 文件复制到以下位置：
   ```
   C:\Users\[你的用户名]\Documents\Adobe\Adobe Media Encoder\[版本]\Presets\
   ```

**注意**：插件会自动查找以下版本的预设目录：
- Adobe Media Encoder 13.0 (CC 2019)
- Adobe Media Encoder 14.0 (CC 2020)
- Adobe Media Encoder 15.0 (CC 2021)
- Adobe Media Encoder 22.0 (CC 2022)
- Adobe Media Encoder 23.0 (CC 2023)
- Adobe Media Encoder 24.0 (CC 2024)

### 2. 配置 MSST 环境

插件会自动查找 MSST_WebUI 安装目录，支持以下方式（按优先级）：

1. **环境变量**（推荐）：设置环境变量 `MSST_ROOT` 指向你的 MSST 安装目录
   ```bash
   # PowerShell
   [Environment]::SetEnvironmentVariable("MSST_ROOT", "D:\MSST_WebUI", "User")
   ```

2. **自动搜索**：插件会自动搜索以下常见路径：
   - `D:\MSST_WebUI`
   - `D:\Tools\MSST_WebUI`
   - `C:\MSST_WebUI`
   - `C:\Tools\MSST_WebUI`
   - `%USERPROFILE%\MSST_WebUI`

3. **手动配置**：在插件设置中指定 Python 路径和脚本路径

**默认配置**：
- **Python 解释器**: `[MSST_ROOT]\workenv\python.exe`
- **音频处理脚本**: `[MSST_ROOT]\audio_pipeline.py`

**配置文件保存位置**：
- `%APPDATA%\com.audio.pipeline.exporter\config.json`

### 3. 使用插件导出

1. 在 Premiere Pro 中打开一个序列
2. 设置入点（快捷键 `I`）和出点（快捷键 `O`）
3. 打开插件：窗口 → 扩展 → **神奇妙妙工具**
4. 点击 **"🔄 刷新"**，确认序列和入出点正确
5. 建议先在设置中**手动指定 `.epr` 预设路径**，减少自动搜索干扰
6. 点击 **"📁 导出音频并处理"**
7. 观察插件日志中的阶段信息，确认流程推进到 Python 调用和完成

### 4. 查看结果

处理完成后，在输出目录（默认位于配置目录下的 `PremiereAudioExport`，可在设置中修改）会生成：

```
PremiereAudioExport/
├── [序列名]_[时间戳].mp3    # 导出的原始音频
└── pipeline_output/
    ├── audio/                # 降噪后的人声音频
    │   └── *.mp3
    └── srt/                  # 中文 SRT 字幕
        └── *.srt
```


## 调试方法

### 启用浏览器调试

1. 确保已启用 `PlayerDebugMode`（见安装步骤）

2. 在插件运行时，打开 Chrome 浏览器

3. 访问：`http://localhost:8088`

4. 你会看到所有正在运行的 CEP 扩展，点击你的插件进行调试

### 查看日志

**ExtendScript 日志**：
- 打开 ExtendScript Toolkit（如果已安装）
- 或在 Premiere Pro 中查看 JavaScript 控制台

**CEP 日志位置**：
- Windows: `%TEMP%\CSXS 11.log`
- macOS: `~/Library/Logs/CSXS 11.log`

## 常见问题

### Q: 插件无法显示？

**A**:
1. 确认插件放置在正确的 CEP extensions 目录
2. 确认已启用 `PlayerDebugMode` 注册表项
3. 检查 `manifest.xml` 文件是否正确
4. 重启 Premiere Pro

### Q: 提示"未找到 MP3 预设文件"？

**A**:
- 按照上方"创建 MP3 导出预设"步骤创建预设
- 确认 `.epr` 文件名完全匹配：`audio_mp3_320kbps.epr`
- 检查预设文件是否放置在正确的版本目录

### Q: 导出失败？

**A**:
- 确保设置了入点和出点
- 确保 Adobe Media Encoder 正在运行
- 查看 Adobe Media Encoder 队列中的错误信息

### Q: Python 脚本调用失败？

**A**:
- 在插件设置面板中检查 Python 路径和脚本路径是否正确
- 在命令行中手动测试 Python 脚本：
  ```
  D:\MSST_WebUI\workenv\python.exe D:\MSST_WebUI\audio_pipeline.py --help
  ```

### Q: 找不到输出文件？

**A**:
- 查看插件界面中的"处理日志"区域
- 输出目录默认为：`%APPDATA%\Adobe\PremiereAudioExport\`（可在设置中修改）
- 检查 Adobe Media Encoder 是否已完成渲染

## 技术架构

### 文件结构

```
premiere-audio-export-plugin/
├── CSXS/
│   └── manifest.xml          # CEP 插件清单
├── css/
│   └── styles.css            # 样式表
├── js/
│   ├── common-utils.js       # 共享工具函数（日志、目录创建、重载）
│   ├── toolbox.js            # 工具箱主页路由（SPA）
│   └── audio-export.js       # 音频导出工具逻辑
├── jsx/
│   └── host.jsx              # ExtendScript（Premiere API）
├── lib/
│   └── CSInterface.js        # CEP 接口库
├── tools/
│   ├── audio_processor.py    # 音频处理主控脚本（调度器）
│   ├── processor_utils.py    # 公共工具函数（MSST查找、FFmpeg、SRT生成）
│   ├── mode_a_legacy.py      # 模式A：MSST + 本地 Whisper
│   ├── mode_b_doubao.py      # 模式B：MSST + 豆包字幕生成 API
│   ├── mode_c_ata.py         # 模式C：MSST + 豆包 ATA 对齐 API
│   └── audio-export.html     # 音频导出工具页面（HTML 片段）
├── audio_pipeline.py         # MSST 音频降噪流水线（独立入口）
├── index.html                # 工具箱主页入口
├── install.bat               # Windows 安装脚本
├── diagnose.bat              # 诊断工具
├── .debug                    # CEP 调试配置
└── .gitignore
```

### 工作流程

1. **HTML 面板**：提供用户界面
2. **CSInterface.js**：JavaScript 与 ExtendScript 的通信桥梁
3. **ExtendScript**：调用 Premiere Pro API 进行音频导出
4. **Python 脚本**：音频处理（MSST + Whisper）

### API 使用

#### CSInterface 关键方法

- `evalScript()` - 执行 ExtendScript 代码
- `getSystemPath()` - 获取系统路径
- `dispatchEvent()` - 分发事件

#### Premiere Pro ExtendScript API

- `app.project.activeSequence` - 获取活动序列
- `sequence.getInPoint()` / `getOutPoint()` - 获取入点/出点
- `sequence.exportAsMediaDirect()` - 导出音频

## 更新日志

### v1.0.0 (2026-03-31)

- CEP 架构 Premiere Pro 扩展插件
- 支持入点至出点音频导出（MP3）
- 三种处理模式：离线 Whisper / 豆包字幕生成 / 豆包 ATA 对齐
- MSST 人声提取集成（自动查找 MSST_WebUI）
- 豆包 API 集成（x-api-key 认证）
- 完善的错误处理和日志输出

## 许可证

MIT License

## 相关资源

- [Adobe CEP Resources](https://github.com/Adobe-CEP/CEP-Resources)
- [Premiere Pro Scripting Guide](https://ppro-scripting.docsforadobe.dev/)
- [CSInterface API 文档](https://github.com/Adobe-CEP/CEP-Resources/blob/master/CEP_11.x/CSInterface.js)
