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

// ============================================================
// 素材箱序列静音功能
// ============================================================

// 调试函数：获取项目选择信息
function debugSelection() {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "无项目" });
        }
        
        var selection = project.selection;
        var activeSeq = project.activeSequence;
        
        var result = {
            hasSelection: selection ? selection.length > 0 : false,
            selectionLength: selection ? selection.length : 0,
            hasActiveSequence: activeSeq !== null,
            activeSequenceName: activeSeq ? activeSeq.name : null,
            items: []
        };
        
        if (selection && selection.length > 0) {
            for (var i = 0; i < Math.min(selection.length, 5); i++) {
                var item = selection[i];
                result.items.push({
                    type: item ? item.constructor.name : "null",
                    name: item ? item.name : "null",
                    typeName: item ? item.typeName : "null"
                });
            }
        }
        
        return JSON.stringify({ success: true, data: result });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 递归遍历素材箱获取选中的序列
function getSelectedSequencesFromBin(binItem, resultList) {
    if (!binItem || !binItem.children) return;
    
    for (var i = 0; i < binItem.children.numItems; i++) {
        var child = binItem.children[i];
        
        if (child.selected) {
            // 尝试获取序列
            var sequence = null;
            if (child instanceof Sequence) {
                sequence = child;
            }
            else if (child && typeof child.getSequence === "function") {
                sequence = child.getSequence();
            }
            
            if (sequence) {
                resultList.push({
                    id: sequence.sequenceID,
                    name: sequence.name,
                    trackCount: sequence.audioTracks ? sequence.audioTracks.length : 0,
                    itemName: child.name
                });
            }
        }
        
        // 如果是素材箱，递归遍历
        if (child && child.type && child.type === "Bin") {
            getSelectedSequencesFromBin(child, resultList);
        }
    }
}

// 获取选中的序列（支持素材箱、项目面板和时间线）
function getSelectedSequences() {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        var selectedSequences = [];
        
        // 方式1: 遍历项目根目录检查 selected 属性
        if (project.rootItem && project.rootItem.children) {
            getSelectedSequencesFromBin(project.rootItem, selectedSequences);
        }
        
        // 方式2: 如果没有选中任何序列，尝试获取时间线当前序列
        if (selectedSequences.length === 0) {
            var activeSeq = project.activeSequence;
            if (activeSeq) {
                selectedSequences.push({
                    id: activeSeq.sequenceID,
                    name: activeSeq.name,
                    trackCount: activeSeq.audioTracks.length,
                    source: "activeSequence"
                });
            }
        }
        
        if (selectedSequences.length === 0) {
            return JSON.stringify({ 
                success: false, 
                error: "请在项目面板中选中序列，或打开序列到时间线" 
            });
        }
        
        return JSON.stringify({
            success: true,
            data: {
                sequences: selectedSequences,
                count: selectedSequences.length
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 获取指定序列的最后两个音频轨道的静音状态
function getLastTwoAudioTracksMuteState(sequence) {
    var audioTracks = sequence.audioTracks;
    var trackCount = audioTracks.length;
    
    if (trackCount === 0) {
        return { last: false, secondLast: false, trackCount: 0 };
    }
    
    var lastMuted = audioTracks[trackCount - 1].muted;
    var secondLastMuted = (trackCount >= 2) ? audioTracks[trackCount - 2].muted : false;
    
    return {
        last: lastMuted,
        secondLast: secondLastMuted,
        trackCount: trackCount
    };
}

// 静音/取消静音选中序列的最后两个音频轨道
function toggleMuteLastTwoAudioTracks(action) {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        // 获取所有选中的序列
        var validSequences = [];
        
        // 方式1: 遍历项目根目录检查 selected 属性
        if (project.rootItem && project.rootItem.children) {
            getSelectedSequencesFromBin(project.rootItem, validSequences);
        }
        
        // 方式2: 时间线当前序列
        if (validSequences.length === 0 && project.activeSequence) {
            validSequences.push(project.activeSequence);
        }
        
        if (validSequences.length === 0) {
            return JSON.stringify({ success: false, error: "请在项目面板或时间线中选中序列" });
        }
        
        // 检查静音状态
        var allMuted = true;
        var allUnmuted = true;
        
        for (var i = 0; i < validSequences.length; i++) {
            var seq = validSequences[i];
            var audioTracks = seq.audioTracks;
            var trackCount = audioTracks ? audioTracks.length : 0;
            
            if (trackCount >= 1 && !audioTracks[trackCount-1].muted) {
                allMuted = false;
            }
            if (trackCount >= 1 && audioTracks[trackCount-1].muted) {
                allUnmuted = false;
            }
            if (trackCount >= 2 && !audioTracks[trackCount-2].muted) {
                allMuted = false;
            }
            if (trackCount >= 2 && audioTracks[trackCount-2].muted) {
                allUnmuted = false;
            }
        }
        
        // 确定目标状态
        var targetMuteState = allMuted ? false : true;
        
        // 执行静音操作
        var results = [];
        for (var i = 0; i < validSequences.length; i++) {
            var seq = validSequences[i];
            var audioTracks = seq.audioTracks;
            var trackCount = audioTracks ? audioTracks.length : 0;
            
            if (trackCount >= 1) {
                audioTracks[trackCount - 1].muted = targetMuteState;
            }
            if (trackCount >= 2) {
                audioTracks[trackCount - 2].muted = targetMuteState;
            }
            
            results.push({ name: seq.name, muted: targetMuteState });
        }
        
        var actionText = targetMuteState ? "静音" : "取消静音";
        
        return JSON.stringify({
            success: true,
            data: {
                action: actionText,
                targetState: targetMuteState,
                processedCount: validSequences.length,
                results: results
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 获取当前静音状态摘要
function getMuteStateSummary() {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        // 获取所有选中的序列
        var sequences = [];
        
        // 方式1: 遍历项目根目录
        if (project.rootItem && project.rootItem.children) {
            getSelectedSequencesFromBin(project.rootItem, sequences);
        }
        
        // 方式2: 时间线当前序列
        if (sequences.length === 0 && project.activeSequence) {
            sequences.push(project.activeSequence);
        }
        
        if (sequences.length === 0) {
            return JSON.stringify({ success: false, error: "未选中任何序列" });
        }
        
        // 检查静音状态
        var allMuted = true;
        var allUnmuted = true;
        
        for (var i = 0; i < sequences.length; i++) {
            // sequences[i] 可能是完整对象或只有基本信息的对象
            var seq = sequences[i];
            var actualSeq = null;
            
            if (seq instanceof Sequence) {
                actualSeq = seq;
            }
            else if (seq.id && project.sequence) {
                // 尝试通过 ID 查找序列
                // 这里简化处理，假设 seq 就是要用的对象
                actualSeq = seq;
            }
            
            if (actualSeq && actualSeq.audioTracks) {
                var trackCount = actualSeq.audioTracks.length;
                if (trackCount >= 1 && !actualSeq.audioTracks[trackCount-1].muted) {
                    allMuted = false;
                }
                if (actualSeq.audioTracks[trackCount-1].muted) {
                    allUnmuted = false;
                }
                if (trackCount >= 2 && !actualSeq.audioTracks[trackCount-2].muted) {
                    allMuted = false;
                }
                if (trackCount >= 2 && actualSeq.audioTracks[trackCount-2].muted) {
                    allUnmuted = false;
                }
            }
        }
        
        var summary = "";
        if (allMuted) {
            summary = "已静音";
        } else if (allUnmuted) {
            summary = "未静音";
        } else {
            summary = "混合状态";
        }
        
        return JSON.stringify({
            success: true,
            data: {
                summary: summary,
                isAllMuted: allMuted,
                isAllUnmuted: allUnmuted,
                selectedCount: sequences.length
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}
