/**
 * host.jsx - Premiere Pro ExtendScript 主机脚本
 * 负责与 Premiere Pro API 交互
 */

// JSON.stringify polyfill for ExtendScript (ES3)
// ⚠️ 原生 JSON.stringify 不转义反斜杠，会导致 Windows 路径破坏 JSON 结构
// 使用本 polyfill 替代：它会正确转义反斜杠（\ → \\）
if (typeof JSON === 'undefined') {
    JSON = {
        stringify: function(obj) {
            if (obj === null) return 'null';
            if (obj === undefined) return 'undefined';
            if (typeof obj === 'string') {
                // 先转义反斜杠（关键！），再转义引号
                var escaped = obj.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
                return '"' + escaped + '"';
            }
            if (typeof obj === 'number' || typeof obj === 'boolean') return String(obj);

            if (obj instanceof Array) {
                var arr = [];
                for (var i = 0; i < obj.length; i++) {
                    arr.push(JSON.stringify(obj[i]));
                }
                return '[' + arr.join(',') + ']';
            }

            if (typeof obj === 'object') {
                var pairs = [];
                for (var key in obj) {
                    if (obj.hasOwnProperty(key)) {
                        pairs.push('"' + key + '":' + JSON.stringify(obj[key]));
                    }
                }
                return '{' + pairs.join(',') + '}';
            }

            return String(obj);
        }
    };
}

// 获取当前活动序列
function getActiveSequence() {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到活动项目" });
        }
        
        var sequence = project.activeSequence;
        if (!sequence) {
            return JSON.stringify({ success: false, error: "未找到活动序列" });
        }
        
        return JSON.stringify({
            success: true,
            data: {
                name: sequence.name,
                inPoint: sequence.getInPoint(),
                outPoint: sequence.getOutPoint()
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 导出序列音频为 MP3
function exportAudioToMP3(outputPath, presetPath) {
    try {
        var sequence = app.project.activeSequence;
        if (!sequence) {
            return JSON.stringify({ success: false, error: "未找到活动序列" });
        }

        var presetFile = new File(presetPath);
        if (!presetFile.exists) {
            return JSON.stringify({ success: false, error: "预设文件不存在: " + presetPath });
        }

        // 检查入点和出点
        var inPoint = parseFloat(sequence.getInPoint());
        var outPoint = parseFloat(sequence.getOutPoint());

        if (isNaN(inPoint) || isNaN(outPoint)) {
            return JSON.stringify({ success: false, error: "无法读取序列入点/出点，请确认当前激活的是可导出的序列" });
        }

        if (inPoint >= outPoint) {
            return JSON.stringify({ success: false, error: "入点必须小于出点，请设置正确的入点和出点" });
        }

        // 使用 exportAsMediaDirect 导出音频
        // workAreaType: 1 = 导出入点到出点之间的内容
        var result = sequence.exportAsMediaDirect(
            outputPath,      // 输出文件路径
            presetPath,      // .epr 预设文件路径
            1                // workAreaType
        );

        if (result) {
            return JSON.stringify({
                success: true,
                data: {
                    outputPath: outputPath,
                    presetPath: presetPath,
                    inPoint: inPoint,
                    outPoint: outPoint,
                    duration: outPoint - inPoint
                }
            });
        } else {
            return JSON.stringify({ success: false, error: "Premiere 已拒绝导出请求，请确认 AME 已安装、预设可用且当前序列可导出" });
        }
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}


// Quick Export：使用 Premiere Pro 内置快速导出（需 AME，支持任意格式）
// exportToCup() 会调用 AME 执行导出，不需要预设文件
function quickExportAudio(outputPath) {
    try {
        var sequence = app.project.activeSequence;
        if (!sequence) {
            return JSON.stringify({ success: false, error: "未找到活动序列" });
        }

        // 检查入点和出点
        var inPoint = parseFloat(sequence.getInPoint());
        var outPoint = parseFloat(sequence.getOutPoint());

        if (inPoint >= outPoint) {
            return JSON.stringify({ success: false, error: "入点必须小于出点，请设置正确的入点和出点" });
        }

        // exportToCup：直接调用 AME Quick Export，无需预设文件
        // 但需要 AME 安装，且输出格式由 AME 的 Quick Export 设置决定
        var result = sequence.exportToCup(
            "Custom\\Audio Export",  // AME 导出格式名称（需在 AME 中配置，或用 "Source"）
            outputPath,
            1  // useMediaEncoder = 1（通过 AME 渲染）
        );

        return JSON.stringify({ success: true, data: { outputPath: outputPath } });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 获取预设文件路径
// 搜索策略：优先音频预设，找任意 .epr 文件
function getPresetPath() {
    // 预设文件优先匹配模式（音频相关）
    var audioPresetPatterns = [
        "audio_mp3", "mp3", "audio", "wav", "aac", "ogg", "m4a",
        "sound", "voice", "语音", "音频"
    ];

    // 所有可能的 AME 预设目录（按优先级排序）
    var presetSearchRoots = [
        // 用户文档目录下的 Adobe Media Encoder（你的预设实际位置）
        Folder.myDocuments.fsName + "\\Adobe\\Adobe Media Encoder\\25.0\\Presets",
        Folder.myDocuments.fsName + "\\Adobe\\Adobe Media Encoder\\24.0\\Presets",
        Folder.myDocuments.fsName + "\\Adobe\\Adobe Media Encoder\\23.0\\Presets",
        Folder.myDocuments.fsName + "\\Adobe\\Adobe Media Encoder\\22.0\\Presets",
        Folder.myDocuments.fsName + "\\Adobe\\Adobe Media Encoder\\21.0\\Presets",
        // AppData 下的 AME（系统安装的预设）
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\25.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\24.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\23.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\22.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\21.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\15.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\14.0\\Presets",
        Folder.userData.fsName + "\\Adobe\\Adobe Media Encoder\\13.0\\Presets"
    ];

    // 优先：找已知的音频预设文件
    for (var r = 0; r < presetSearchRoots.length; r++) {
        var rootFolder = new Folder(presetSearchRoots[r]);
        if (!rootFolder.exists) continue;

        var files = rootFolder.getFiles("*.epr");
        for (var i = 0; i < files.length; i++) {
            var fn = files[i].name.toLowerCase();
            for (var p = 0; p < audioPresetPatterns.length; p++) {
                if (fn.indexOf(audioPresetPatterns[p]) !== -1) {
                    return JSON.stringify({ success: true, path: files[i].fsName });
                }
            }
        }
    }

    // 兜底：找目录中第一个 .epr 文件
    for (var r = 0; r < presetSearchRoots.length; r++) {
        var rootFolder = new Folder(presetSearchRoots[r]);
        if (!rootFolder.exists) continue;

        var files = rootFolder.getFiles("*.epr");
        if (files.length > 0) {
            return JSON.stringify({ success: true, path: files[0].fsName });
        }
    }

    return JSON.stringify({ success: false, error: "未找到任何 MP3 预设文件（.epr）。请在 AME 中创建一个 MP3 导出预设，或在插件设置中手动指定预设路径。" });
}

// 执行系统命令（调用 Python 脚本）
// 使用 ExtendScript 的 File.execute() 方法执行命令
function executePythonScript(pythonPath, scriptPath, audioPath, outputDir) {
    try {
        // 预检查：Python 可执行文件是否存在
        var pyFile = new File(pythonPath);
        if (!pyFile.exists) {
            return JSON.stringify({ success: false, error: "Python 解释器不存在: " + pythonPath });
        }

        // 预检查：脚本文件是否存在
        var scrFile = new File(scriptPath);
        if (!scrFile.exists) {
            return JSON.stringify({ success: false, error: "脚本文件不存在: " + scriptPath });
        }

        // 创建输出目录（如果不存在）
        var outputFolder = new Folder(outputDir);
        if (!outputFolder.exists && !outputFolder.create()) {
            return JSON.stringify({ success: false, error: "输出目录创建失败: " + outputDir });
        }

        // 构建命令行参数
        // 注意：ExtendScript 中路径需要用双反斜杠，但 JSON.stringify polyfill 会处理
        var args = '--input "' + audioPath + '" ' +
                   '--output "' + outputDir + '" ' +
                   '--model turbo --device auto --format mp3';

        var command = '"' + pythonPath + '" "' + scriptPath + '" ' + args;

        // 使用 ExtendScript 的 File.execute() 执行命令
        // 创建临时批处理文件来执行命令
        var tempBat = new File(Folder.temp.fsName + "/ppro_audio_export_temp.bat");
        tempBat.open("w");
        tempBat.writeln("@echo off");
        tempBat.writeln(command);
        tempBat.writeln("exit /b %ERRORLEVEL%");
        tempBat.close();

        // 执行批处理文件
        var success = tempBat.execute();

        // 清理临时文件
        if (tempBat.exists) {
            tempBat.remove();
        }

        // File.execute() 返回布尔值表示是否成功启动
        if (success) {
            return JSON.stringify({
                success: true,
                data: {
                    command: command,
                    outputDir: outputDir,
                    audioPath: audioPath
                }
            });
        } else {
            return JSON.stringify({
                success: false,
                error: "Python 脚本启动失败。请检查 Python 路径和脚本路径是否正确。",
                command: command,
                outputDir: outputDir
            });
        }

    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 打开文件夹
function openFolder(folderPath) {
    try {
        var folder = new Folder(folderPath);
        if (folder.exists) {
            folder.execute();
            return JSON.stringify({ success: true });
        }
        return JSON.stringify({ success: false, error: "文件夹不存在" });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 格式化时间（秒转为 HH:MM:SS.ff）
function formatTime(seconds) {
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = Math.floor(seconds % 60);
    var f = Math.floor((seconds % 1) * 100);
    
    return (h < 10 ? "0" : "") + h + ":" +
           (m < 10 ? "0" : "") + m + ":" +
           (s < 10 ? "0" : "") + s + "." +
           (f < 10 ? "0" : "") + f;
}
