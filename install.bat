@echo off
chcp 65001 >nul
echo ========================================
echo Premiere Pro CEP 插件 - 安装脚本
echo ========================================
echo.

:: 设置颜色
color 0A

:: 检查管理员权限
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [警告] 未以管理员身份运行，某些功能可能受限
    echo.
)

:: 设置变量
set "PLUGIN_NAME=premiere-audio-export-plugin"
set "CURRENT_DIR=%~dp0"
set "PLUGIN_SOURCE=%CURRENT_DIR%"
set "CEP_DIR=%APPDATA%\Adobe\CEP\extensions"
set "PLUGIN_DEST=%CEP_DIR%\%PLUGIN_NAME%"

echo [步骤 1] 检查 CEP 插件目录...
echo.

:: 创建 CEP 扩展目录
if not exist "%CEP_DIR%" (
    echo 创建 CEP 扩展目录...
    mkdir "%CEP_DIR%"
)

echo CEP 目录: %CEP_DIR%
echo.

echo [步骤 2] 复制插件文件...
echo.

:: 删除旧版本
if exist "%PLUGIN_DEST%" (
    echo 删除旧版本...
    rmdir /s /q "%PLUGIN_DEST%"
)

:: 复制新版本
echo 复制插件文件...
xcopy "%PLUGIN_SOURCE%*" "%PLUGIN_DEST%\" /E /I /Y /Q

if %errorlevel% equ 0 (
    echo.
    echo [✓] 插件文件复制成功
    echo.
) else (
    echo.
    echo [✗] 插件文件复制失败
    echo.
    pause
    exit /b 1
)

echo [步骤 3] 启用调试模式...
echo.

:: 启用 PlayerDebugMode（需要管理员权限）
echo 正在设置注册表...
reg add "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.9" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.10" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.11" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add "HKEY_CURRENT_USER\SOFTWARE\Adobe\CSXS.12" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1

echo [✓] 调试模式已启用
echo.

echo [步骤 4] 检查 Python 环境...
echo.

set "PYTHON_PATH=D:\MSST_WebUI\workenv\python.exe"
set "SCRIPT_PATH=D:\MSST_WebUI\audio_pipeline.py"

if exist "%PYTHON_PATH%" (
    echo [✓] Python 解释器: %PYTHON_PATH%
) else (
    echo [✗] Python 解释器未找到: %PYTHON_PATH%
    echo     请在插件设置面板中修改 Python 路径
)

if exist "%SCRIPT_PATH%" (
    echo [✓] 音频处理脚本: %SCRIPT_PATH%
) else (
    echo [✗] 音频处理脚本未找到: %SCRIPT_PATH%
    echo     请在插件设置面板中修改脚本路径
)

echo.
echo ========================================
echo 安装完成！
echo ========================================
echo.
echo 插件位置: %PLUGIN_DEST%
echo.
echo 后续步骤：
echo 1. 重启 Adobe Premiere Pro
echo 2. 在 Adobe Media Encoder 中创建 MP3 预设（详见 README.md）
echo 3. 打开菜单：窗口 → 扩展 → 神奇妙妙工具
echo 4. 点击设置图标 ⚙️ 配置 Python 路径和输出目录
echo.
echo 调试方法：
echo - 访问 http://localhost:8088 查看 CEP 扩展
echo - 查看 ExtendScript 日志排查问题
echo.

pause
