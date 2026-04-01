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

// 获取项目所有序列列表
function getAllSequencesList() {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        var sequences = [];
        
        // 遍历项目获取所有序列
        function collectSequences(container) {
            if (!container || !container.children) return;
            
            for (var i = 0; i < container.children.numItems; i++) {
                var item = container.children[i];
                
                // 检查是否是序列
                if (item instanceof Sequence) {
                    sequences.push({
                        id: item.sequenceID,
                        name: item.name,
                        trackCount: item.audioTracks ? item.audioTracks.length : 0
                    });
                }
                // 如果是素材箱，递归遍历
                else if (item && item.type && item.type === "Bin") {
                    collectSequences(item);
                }
            }
        }
        
        // 从根目录开始遍历
        if (project.rootItem) {
            collectSequences(project.rootItem);
        }
        
        if (sequences.length === 0) {
            return JSON.stringify({ success: false, error: "项目中没有序列" });
        }
        
        return JSON.stringify({
            success: true,
            data: {
                sequences: sequences,
                count: sequences.length
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 获取当前时间线序列
function getActiveSequenceOnly() {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        var seq = project.activeSequence;
        if (!seq) {
            return JSON.stringify({ success: false, error: "请先打开一个序列到时间线" });
        }
        
        return JSON.stringify({
            success: true,
            data: {
                sequences: [{
                    id: seq.sequenceID,
                    name: seq.name,
                    trackCount: seq.audioTracks.length
                }],
                count: 1
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 获取选中的序列（仅时间线当前序列）
function getSelectedSequences() {
    return getActiveSequenceOnly();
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

// 批量静音/取消静音指定ID列表中的序列
// sequenceIds: 逗号分隔的序列ID列表，如 "id1,id2,id3"
// action: "mute" 或 "unmute"
function batchToggleMute(sequenceIds, action) {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        var ids = sequenceIds.split(",");
        
        // 查找序列
        function findSequence(container) {
            if (!container || !container.children) return null;
            for (var i = 0; i < container.children.numItems; i++) {
                var item = container.children[i];
                if (item instanceof Sequence) {
                    if (ids.indexOf(String(item.sequenceID)) !== -1) {
                        return item;
                    }
                }
                if (item.type === "Bin") {
                    var found = findSequence(item);
                    if (found) return found;
                }
            }
            return null;
        }
        
        var targetState = (action === "unmute" ? false : true);
        var results = [];
        
        // 遍历项目查找序列
        function findAllSequences(container) {
            if (!container || !container.children) return;
            for (var i = 0; i < container.children.numItems; i++) {
                var item = container.children[i];
                if (item instanceof Sequence) {
                    if (ids.indexOf(String(item.sequenceID)) !== -1) {
                        var tracks = item.audioTracks;
                        var count = tracks ? tracks.length : 0;
                        if (count >= 1) tracks[count-1].muted = targetState;
                        if (count >= 2) tracks[count-2].muted = targetState;
                        results.push({ name: item.name, muted: targetState });
                    }
                }
                if (item.type === "Bin") {
                    findAllSequences(item);
                }
            }
        }
        
        if (project.rootItem) {
            findAllSequences(project.rootItem);
        }
        
        var actionText = targetState ? "静音" : "取消静音";
        
        return JSON.stringify({
            success: true,
            data: {
                action: actionText,
                targetState: targetState,
                processedCount: results.length,
                results: results
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}

// 批量静音
function batchMute(sequenceIds) {
    return batchToggleMute(sequenceIds, "mute");
}

// 批量取消静音
function batchUnmute(sequenceIds) {
    return batchToggleMute(sequenceIds, "unmute");
}

// 获取项目中所有序列（带素材箱路径）
function getAllSequencesWithPath() {
    var project = app.project;
    if (!project) {
        return JSON.stringify({ success: false, error: "未找到项目" });
    }
    
    var sequences = [];
    
    function scan(container, binPath) {
        if (!container || !container.children) return;
        for (var i = 0; i < container.children.numItems; i++) {
            var item = container.children[i];
            if (item instanceof Sequence) {
                sequences.push({
                    id: String(item.sequenceID),
                    name: item.name,
                    binPath: binPath,
                    trackCount: item.audioTracks ? item.audioTracks.length : 0
                });
            }
            if (item.type === "Bin") {
                var newPath = binPath ? binPath + "/" + item.name : item.name;
                scan(item, newPath);
            }
        }
    }
    
    scan(project.rootItem, "");
    
    return JSON.stringify({
        success: true,
        data: { sequences: sequences, count: sequences.length }
    });
}

// 获取指定ID序列的最后两轨静音状态
function getSequenceMuteStateById(sequenceId) {
    try {
        var project = app.project;
        if (!project) {
            return JSON.stringify({ success: false, error: "未找到项目" });
        }
        
        // 通过序列ID查找序列
        var sequence = null;
        
        // 遍历项目查找序列
        function findSequenceById(container, targetId) {
            if (!container || !container.children) return null;
            
            for (var i = 0; i < container.children.numItems; i++) {
                var item = container.children[i];
                
                if (item instanceof Sequence && String(item.sequenceID) === String(sequenceId)) {
                    return item;
                }
                if (item && item.type === "Bin") {
                    var found = findSequenceById(item, targetId);
                    if (found) return found;
                }
            }
            return null;
        }
        
        sequence = findSequenceById(project.rootItem, sequenceId);
        
        if (!sequence) {
            return JSON.stringify({ success: false, error: "未找到序列: " + sequenceId });
        }
        
        var trackCount = sequence.audioTracks.length;
        var lastMuted = trackCount >= 1 ? sequence.audioTracks[trackCount - 1].muted : false;
        var secondLastMuted = trackCount >= 2 ? sequence.audioTracks[trackCount - 2].muted : false;
        
        return JSON.stringify({
            success: true,
            data: {
                id: sequence.sequenceID,
                name: sequence.name,
                trackCount: trackCount,
                lastMuted: lastMuted,
                secondLastMuted: secondLastMuted,
                isMuted: lastMuted || secondLastMuted
            }
        });
    } catch (e) {
        return JSON.stringify({ success: false, error: e.toString() });
    }
}
