@echo off
chcp 65001 >nul
echo ========================================
echo Premiere Pro CEP 插件 - 诊断工具
echo ========================================
echo.

:: 设置颜色
color 0B

echo [检查 1] 插件文件完整性
echo.

set "PLUGIN_DIR=%~dp0"
:: 去掉末尾的反斜杠
set "PLUGIN_DIR=%PLUGIN_DIR:~0,-1%"

:: 检查关键文件
if exist "%PLUGIN_DIR%\CSXS\manifest.xml" (
    echo [✓] manifest.xml 存在
) else (
    echo [✗] manifest.xml 缺失！
)

if exist "%PLUGIN_DIR%\index.html" (
    echo [✓] index.html 存在
) else (
    echo [✗] index.html 缺失！
)

if exist "%PLUGIN_DIR%\lib\CSInterface.js" (
    echo [✓] CSInterface.js 存在
) else (
    echo [✗] CSInterface.js 缺失！
)

if exist "%PLUGIN_DIR%\js\toolbox.js" (
    echo [✓] toolbox.js 存在
) else (
    echo [✗] toolbox.js 缺失！
)

if exist "%PLUGIN_DIR%\js\audio-export.js" (
    echo [✓] audio-export.js 存在
) else (
    echo [✗] audio-export.js 缺失！
)

if exist "%PLUGIN_DIR%\jsx\host.jsx" (
    echo [✓] host.jsx 存在
) else (
    echo [✗] host.jsx 缺失！
)

if exist "%PLUGIN_DIR%\.debug" (
    echo [✓] .debug 文件存在
) else (
    echo [✗] .debug 文件缺失！
)

echo.
echo [检查 2] CEP 扩展目录
echo.

set "CEP_DIR=%APPDATA%\Adobe\CEP\extensions"
set "PLUGIN_NAME=premiere-audio-export-plugin"

if exist "%CEP_DIR%" (
    echo [✓] CEP 扩展目录存在: %CEP_DIR%
) else (
    echo [✗] CEP 扩展目录不存在: %CEP_DIR%
    echo     正在创建...
    mkdir "%CEP_DIR%"
)

if exist "%CEP_DIR%\%PLUGIN_NAME%" (
    echo [✓] 插件已安装到 CEP 目录
    echo     位置: %CEP_DIR%\%PLUGIN_NAME%
) else (
    echo [✗] 插件未安装到 CEP 目录
    echo     请运行 install.bat 进行安装
)

echo.
echo [检查 3] PlayerDebugMode 注册表
echo.

reg query "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.11" /v PlayerDebugMode >nul 2>&1
if %errorlevel% equ 0 (
    echo [✓] CSXS.11 PlayerDebugMode 已设置
) else (
    echo [✗] CSXS.11 PlayerDebugMode 未设置
    echo     正在设置...
    reg add "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.11" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
)

reg query "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.10" /v PlayerDebugMode >nul 2>&1
if %errorlevel% equ 0 (
    echo [✓] CSXS.10 PlayerDebugMode 已设置
) else (
    echo [!] CSXS.10 PlayerDebugMode 未设置（可选）
)

echo.
echo [检查 4] Python 环境
echo.

set "PYTHON_PATH=D:\MSST_WebUI\workenv\python.exe"
set "SCRIPT_PATH=D:\MSST_WebUI\audio_pipeline.py"

if exist "%PYTHON_PATH%" (
    echo [✓] Python 解释器存在: %PYTHON_PATH%
) else (
    echo [✗] Python 解释器不存在: %PYTHON_PATH%
    echo     请在插件设置面板中修改 Python 路径
)

if exist "%SCRIPT_PATH%" (
    echo [✓] 音频处理脚本存在: %SCRIPT_PATH%
) else (
    echo [✗] 音频处理脚本不存在: %SCRIPT_PATH%
    echo     请在插件设置面板中修改脚本路径
)

echo.
echo [检查 5] MP3 预设文件
echo.

set "PRESET_FOUND=0"
for %%v in (13.0 14.0 15.0 22.0 23.0 24.0) do (
    if exist "%USERPROFILE%\Documents\Adobe\Adobe Media Encoder\%%v\Presets\audio_mp3_320kbps.epr" (
        echo [✓] 找到预设文件 (AME %%v)
        set "PRESET_FOUND=1"
    )
)

if "%PRESET_FOUND%"=="0" (
    echo [✗] 未找到 MP3 预设文件
    echo     请在 Adobe Media Encoder 中创建 MP3 320kbps 预设
    echo     详见 README.md
)

echo.
echo ========================================
echo 诊断完成
echo ========================================
echo.

echo 下一步操作：
echo 1. 如果插件未安装，运行 install.bat
echo 2. 重启 Adobe Premiere Pro
echo 3. 打开菜单：窗口 → 扩展 → 神奇妙妙工具
echo 4. 如有问题，访问 http://localhost:8088 调试
echo.

pause
