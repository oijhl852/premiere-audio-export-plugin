/**
 * audio-export.js - 快速降噪提取字幕逻辑
 * 由 toolbox.js 通过 SPA 路由动态加载
 */

// CSInterface 实例由 toolbox.js 创建，此处直接使用全局变量
// 共享函数（initLogFilePath, writeLogToFile, ensureDirExists, reloadExtension）由 common-utils.js 提供

// 导出任务状态控制
var exportState = {
    isRunning: false,
    isCancelled: false,
    filePollingTimer: null,
    currentOutputPath: null,
    currentStage: "idle",
    lastFileSize: -1,
    stableFileTicks: 0
};

// 配置文件路径（使用 CEP 用户数据目录下的独立子目录）
var CONFIG_DIR_NAME = "com.audio.pipeline.exporter";
var CONFIG_FILE = "config.json";


// 默认配置
var DEFAULT_CONFIG = {
    pythonPath: "",  // 留空则自动查找系统Python
    scriptPath: "",  // 留空则使用插件自带的 audio_processor.py
    outputDir: "",
    presetPath: "",  // 用户自定义预设路径，为空则自动搜索
    processingMode: "legacy",  // legacy, doubao, 或 ata
    doubaoAppid: "",
    doubaoToken: ""
};

// 当前运行配置
var config = {};

// DOM 元素（延迟初始化，在 initAudioExport 中获取）
var sequenceNameEl, inPointEl, outPointEl, durationEl;
var exportBtn, refreshBtn, cancelBtn;
var statusEl, logContainer;

// 头部操作按钮
var reloadBtn;

// 设置面板 DOM
var settingsToggle, settingsPanel;
var pythonPathInput, scriptPathInput, outputDirInput;
var presetPathInput, presetBrowseBtn, presetStatus;
var pythonStatus, scriptStatus, outputStatus;
var pythonBrowseBtn, scriptBrowseBtn, outputBrowseBtn;
var validateBtn, saveSettingsBtn;
var doubaoSettings;
var doubaoAppidInput, doubaoTokenInput;

// 模式选择 DOM
var modeLegacyRadio, modeDoubaoRadio, modeAtaRadio, modeHint;

// ATA文本输入 DOM
var ataTextSection, ataTextInput, ataTextStatus, loadTextFileBtn;

// 日志函数、ensureDirExists、reloadExtension 等由 common-utils.js 提供（全局可用）

function getConfigDir() {
    // 当前运行配置
    return csInterface.getSystemPath(SystemPath.USER_DATA) + "\\" + CONFIG_DIR_NAME;
}

function getConfigPath() {
    return getConfigDir() + "\\" + CONFIG_FILE;
}

function setCurrentStage(stage, message) {
    exportState.currentStage = stage;
    if (message) {
        addLog("[阶段] " + message);
    }
}

function getFsErrorMessage(errCode) {
    var map = {
        1: "未知文件系统错误",
        2: "参数无效",
        3: "文件或目录不存在",
        4: "没有权限访问该路径",
        5: "编码不受支持",
        6: "目标已存在或被占用",
        7: "文件内容为空或不可读",
        8: "对话框被取消"
    };
    return map[errCode] || ("错误码 " + errCode);
}

// ============================================================
// 工具初始化（由 SPA 路由触发）
// ============================================================


/**
 * 监听 tool-page-loaded 事件，工具页面加载完成后初始化
 */
document.addEventListener("tool-page-loaded", function(e) {
    if (e.detail.toolId !== "audio-export") return;
    initAudioExport();
});

function initAudioExport() {
    // 获取 DOM 元素引用
    sequenceNameEl = document.getElementById("sequenceName");
    inPointEl = document.getElementById("inPoint");
    outPointEl = document.getElementById("outPoint");
    durationEl = document.getElementById("duration");
    exportBtn = document.getElementById("exportBtn");
    refreshBtn = document.getElementById("refreshBtn");
    cancelBtn = document.getElementById("cancelBtn");
    statusEl = document.getElementById("status");
    logContainer = document.getElementById("logContainer");

    // 头部操作按钮
    reloadBtn = document.getElementById("reloadBtn");
    
    settingsToggle = document.getElementById("settingsToggle");
    settingsPanel = document.getElementById("settingsPanel");
    pythonPathInput = document.getElementById("pythonPathInput");
    scriptPathInput = document.getElementById("scriptPathInput");
    outputDirInput = document.getElementById("outputDirInput");
    presetPathInput = document.getElementById("presetPathInput");
    pythonStatus = document.getElementById("pythonStatus");
    scriptStatus = document.getElementById("scriptStatus");
    outputStatus = document.getElementById("outputStatus");
    presetStatus = document.getElementById("presetStatus");
    pythonBrowseBtn = document.getElementById("pythonBrowseBtn");
    scriptBrowseBtn = document.getElementById("scriptBrowseBtn");
    outputBrowseBtn = document.getElementById("outputBrowseBtn");
    presetBrowseBtn = document.getElementById("presetBrowseBtn");
    validateBtn = document.getElementById("validateBtn");
    saveSettingsBtn = document.getElementById("saveSettingsBtn");
    doubaoSettings = document.getElementById("doubaoSettings");
    doubaoAppidInput = document.getElementById("doubaoAppid");
    doubaoTokenInput = document.getElementById("doubaoToken");
    
    // 模式选择元素
    modeLegacyRadio = document.getElementById("modeLegacy");
    modeDoubaoRadio = document.getElementById("modeDoubao");
    modeAtaRadio = document.getElementById("modeAta");
    modeHint = document.getElementById("modeHint");
    
    // ATA文本输入元素
    ataTextSection = document.getElementById("ataTextSection");
    ataTextInput = document.getElementById("ataTextInput");
    ataTextStatus = document.getElementById("ataTextStatus");
    loadTextFileBtn = document.getElementById("loadTextFileBtn");

    // 清空日志
    if (logContainer) logContainer.innerHTML = "";

    // 加载配置
    loadConfig();
    // 检查并清理无效的配置路径
    if (config.pythonPath && !checkFileExists(config.pythonPath)) {
        addLog("Python路径已失效，将自动查找: " + config.pythonPath, "warning");
        config.pythonPath = "";
    }
    if (config.scriptPath && !checkFileExists(config.scriptPath)) {
        addLog("脚本路径已失效，使用默认: " + config.scriptPath, "warning");
        config.scriptPath = "";
    }
    
    addLog("快速降噪提取字幕已加载");
    addLog("输出目录: " + config.outputDir);
    addLog("Python: " + (config.pythonPath || "自动查找"));
    addLog("脚本: " + (config.scriptPath || "插件默认 (tools/audio_processor.py)"));

    // 刷新序列信息
    refreshSequenceInfo();

    // 绑定事件
    setupEventListeners();
    setupSettingsListeners();
}

function setupEventListeners() {
    exportBtn.addEventListener("click", handleExport);
    refreshBtn.addEventListener("click", refreshSequenceInfo);
    cancelBtn.addEventListener("click", cancelExport);

    // 刷新面板按钮 - 重新加载整个扩展
    if (reloadBtn) {
        reloadBtn.addEventListener("click", function() {
            addLog("正在重新加载扩展...");
            reloadExtension();
        });
    }

    // 返回按钮
    var backBtn = document.getElementById("backBtn");
    if (backBtn) {
        backBtn.addEventListener("click", function() {
            // 如果正在导出，先确认取消
            if (exportState.isRunning) {
                cancelExport();
            }
            navigateToHome();
        });
    }
}

// ============================================================
// 配置管理
// ============================================================

function loadConfig() {
    // ⚠️ 必须使用 SystemPath.USER_DATA，不可使用 EXTENSION（安装目录受 Windows 权限保护，不可写）
    var configDir = getConfigDir();
    var configPath = getConfigPath();

    ensureDirExists(configDir);

    var result = window.cep.fs.readFile(configPath, window.cep.encoding.UTF8);
    if (result.err === 0) {
        try {
            var saved = JSON.parse(result.data);
            config = {
                pythonPath: saved.pythonPath || DEFAULT_CONFIG.pythonPath,
                scriptPath: saved.scriptPath || DEFAULT_CONFIG.scriptPath,
                outputDir: saved.outputDir || DEFAULT_CONFIG.outputDir,
                presetPath: saved.presetPath || DEFAULT_CONFIG.presetPath,
                processingMode: saved.processingMode || DEFAULT_CONFIG.processingMode,
                doubaoAppid: saved.doubaoAppid || DEFAULT_CONFIG.doubaoAppid,
                doubaoToken: saved.doubaoToken || DEFAULT_CONFIG.doubaoToken
            };
            addLog("已加载保存的配置: " + configPath);
        } catch (e) {
            config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
            addLog("配置文件解析失败，使用默认配置: " + e.message, "warning");
        }
    } else {
        config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
        if (result.err !== 3) {
            addLog("未能读取配置文件（" + getFsErrorMessage(result.err) + "），使用默认配置", "warning");
        }
    }

    // 输出目录为空时设置默认值
    if (!config.outputDir) {
        config.outputDir = configDir + "\\PremiereAudioExport";
    }

    syncSettingsUI();
}

function saveConfig() {
    // ⚠️ 必须使用 SystemPath.USER_DATA，不可使用 EXTENSION
    var configDir = getConfigDir();
    var configPath = getConfigPath();
    var data = JSON.stringify(config, null, 2);

    // 确保目录存在
    if (!ensureDirExists(configDir)) {
        addLog("配置目录创建失败: " + configDir, "error");
        return false;
    }

    var result = window.cep.fs.writeFile(configPath, data);
    if (result.err === 0) {
        addLog("配置已保存到: " + configPath, "success");
        return true;
    } else {
        addLog("配置保存失败（" + getFsErrorMessage(result.err) + "）", "error");
        addLog("提示：请检查 %APPDATA% 目录是否有写入权限", "error");
        return false;
    }
}


function syncSettingsUI() {
    if (pythonPathInput) pythonPathInput.value = config.pythonPath;
    if (scriptPathInput) scriptPathInput.value = config.scriptPath;
    if (outputDirInput) outputDirInput.value = config.outputDir;
    if (presetPathInput) presetPathInput.value = config.presetPath;
    if (doubaoAppidInput) doubaoAppidInput.value = config.doubaoAppid;
    if (doubaoTokenInput) doubaoTokenInput.value = config.doubaoToken;
    
    // 同步模式选择单选按钮
    if (modeLegacyRadio) modeLegacyRadio.checked = (config.processingMode === "legacy");
    if (modeDoubaoRadio) modeDoubaoRadio.checked = (config.processingMode === "doubao");
    if (modeAtaRadio) modeAtaRadio.checked = (config.processingMode === "ata");
    if (modeHint) {
        if (config.processingMode === "doubao") {
            modeHint.textContent = "在线识别，需配置API密钥";
        } else if (config.processingMode === "ata") {
            modeHint.textContent = "ATA音频文本对齐，需豆包API密钥";
        } else {
            modeHint.textContent = "离线处理，无需网络";
        }
    }
    
    updateModeSettingsVisibility();
    clearValidationUI();
}

function readSettingsUI() {
    config.pythonPath = pythonPathInput ? pythonPathInput.value.trim() : config.pythonPath;
    config.scriptPath = scriptPathInput ? scriptPathInput.value.trim() : config.scriptPath;
    config.outputDir = outputDirInput ? outputDirInput.value.trim() : config.outputDir;
    config.presetPath = presetPathInput ? presetPathInput.value.trim() : config.presetPath;
    // 处理模式现在由单选按钮控制，不需要从 processingModeSelect 读取
    config.doubaoAppid = doubaoAppidInput ? doubaoAppidInput.value.trim() : config.doubaoAppid;
    config.doubaoToken = doubaoTokenInput ? doubaoTokenInput.value.trim() : config.doubaoToken;
}

// ============================================================
// 路径验证
// ============================================================

function validatePathChars(path) {
    // Windows 文件名非法字符: < > : " | ? *
    var illegalChars = /[<>:"|?*]/;
    // 移除盘符部分（处理正斜杠和反斜杠）
    // C:\ 或 C:/ 或 \\server\share\ 或 //server/share/
    var pathWithoutDrive = path
        .replace(/^[a-zA-Z]:[\\/]/, "")
        .replace(/^[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]/, "");
    if (illegalChars.test(pathWithoutDrive)) {
        return "路径包含非法字符: < > : \" | ? *";
    }
    return null;
}

function checkFileExists(filePath) {
    var result = window.cep.fs.stat(filePath);
    return result.err === 0;
}

function validateExtension(filePath, allowedExtensions) {
    var ext = filePath.split(".").pop().toLowerCase();
    return allowedExtensions.indexOf(ext) !== -1;
}

function validateAllPaths() {
    readSettingsUI();
    var hasError = false;

    // 1. 验证 Python 路径（可选，留空则自动查找）
    if (config.pythonPath) {
        var pyErr = validatePathChars(config.pythonPath);
        if (pyErr) {
            showFieldStatus(pythonStatus, pyErr, false);
            pythonPathInput.className = "setting-input invalid";
            hasError = true;
        } else if (!validateExtension(config.pythonPath, ["exe"])) {
            showFieldStatus(pythonStatus, "Python 路径必须指向 .exe 文件", false);
            pythonPathInput.className = "setting-input invalid";
            hasError = true;
        } else if (!checkFileExists(config.pythonPath)) {
            showFieldStatus(pythonStatus, "文件不存在", false);
            pythonPathInput.className = "setting-input invalid";
            hasError = true;
        } else {
            showFieldStatus(pythonStatus, "✓ 使用自定义 Python", true);
            pythonPathInput.className = "setting-input valid";
        }
    } else {
        showFieldStatus(pythonStatus, "✓ 将自动查找系统 Python", true);
        pythonPathInput.className = "setting-input valid";
    }

    // 2. 验证脚本路径（可选，留空则使用插件自带脚本）
    if (config.scriptPath) {
        var scErr = validatePathChars(config.scriptPath);
        if (scErr) {
            showFieldStatus(scriptStatus, scErr, false);
            scriptPathInput.className = "setting-input invalid";
            hasError = true;
        } else if (!validateExtension(config.scriptPath, ["py"])) {
            showFieldStatus(scriptStatus, "脚本路径必须指向 .py 文件", false);
            scriptPathInput.className = "setting-input invalid";
            hasError = true;
        } else if (!checkFileExists(config.scriptPath)) {
            showFieldStatus(scriptStatus, "文件不存在", false);
            scriptPathInput.className = "setting-input invalid";
            hasError = true;
        } else {
            showFieldStatus(scriptStatus, "✓ 使用自定义脚本", true);
            scriptPathInput.className = "setting-input valid";
        }
    } else {
        // 显示将使用的默认脚本路径
        var extensionRoot = csInterface.getSystemPath(SystemPath.EXTENSION);
        var defaultScript = extensionRoot + "\\tools\\audio_processor.py";
        showFieldStatus(scriptStatus, "✓ 使用默认: tools/audio_processor.py", true);
        scriptPathInput.className = "setting-input valid";
    }

    // 3. 验证输出目录
    var odErr = validatePathChars(config.outputDir);
    if (odErr) {
        showFieldStatus(outputStatus, odErr, false);
        outputDirInput.className = "setting-input invalid";
        hasError = true;
    } else if (config.outputDir.length < 3) {
        showFieldStatus(outputStatus, "输出目录路径过短", false);
        outputDirInput.className = "setting-input invalid";
        hasError = true;
    } else {
        if (ensureDirExists(config.outputDir)) {
            showFieldStatus(outputStatus, "目录就绪", true);
        } else {
            showFieldStatus(outputStatus, "目录创建失败，请手动创建", false);
            hasError = true;
        }
        outputDirInput.className = hasError ? "setting-input invalid" : "setting-input valid";
    }

    // 4. 验证预设路径（可选，为空则自动搜索）
    if (config.presetPath) {
        var preErr = validatePathChars(config.presetPath);
        if (preErr) {
            showFieldStatus(presetStatus, preErr, false);
            presetPathInput.className = "setting-input invalid";
            hasError = true;
        } else if (!validateExtension(config.presetPath, ["epr"])) {
            showFieldStatus(presetStatus, "预设文件必须为 .epr 格式", false);
            presetPathInput.className = "setting-input invalid";
            hasError = true;
        } else if (!checkFileExists(config.presetPath)) {
            showFieldStatus(presetStatus, "预设文件不存在", false);
            presetPathInput.className = "setting-input invalid";
            hasError = true;
        } else {
            showFieldStatus(presetStatus, "预设就绪", true);
            presetPathInput.className = "setting-input valid";
        }
    } else {
        showFieldStatus(presetStatus, "自动搜索（见下方说明）", true);
        presetPathInput.className = "setting-input";
    }

    return !hasError;
}

function showFieldStatus(el, message, ok) {
    if (!el) return;
    el.textContent = (ok ? "✓ " : "✗ ") + message;
    el.className = "setting-status " + (ok ? "ok" : "err");
}

function clearValidationUI() {
    [pythonStatus, scriptStatus, outputStatus, presetStatus].forEach(function(el) {
        if (el) { el.textContent = ""; el.className = "setting-status"; }
    });
    [pythonPathInput, scriptPathInput, outputDirInput, presetPathInput].forEach(function(el) {
        if (el) el.className = "setting-input";
    });
}

// ============================================================
// 文件/目录浏览对话框
// ============================================================

function browseFile(title, filters) {
    // showOpenDialog(allowMultiple, chooseDirectory, title, initialPath, fileTypes)
    // allowMultiple=false, chooseDirectory=false → 选择单个文件
    var result = window.cep.fs.showOpenDialog(false, false, title, "", filters);
    if (result && result.data && result.data.length > 0) {
        return result.data[0];
    }
    return null;
}

function browseFolder(title) {
    // showOpenDialog(allowMultiple, chooseDirectory, title, initialPath, fileTypes)
    // allowMultiple=false, chooseDirectory=true → 选择目录
    var result = window.cep.fs.showOpenDialog(false, true, title, "", []);
    if (result && result.data && result.data.length > 0) {
        return result.data[0];
    }
    return null;
}

// ============================================================
// 导出取消控制
// ============================================================

function cancelExport() {
    if (!exportState.isRunning) return;

    exportState.isCancelled = true;
    setCurrentStage("cancelled", "用户请求取消当前任务");

    if (exportState.filePollingTimer) {
        clearTimeout(exportState.filePollingTimer);
        exportState.filePollingTimer = null;
    }

    showStatus("warning", "正在取消导出...");
    addLog("用户取消了导出任务", "warning");

    if (exportState.currentOutputPath) {
        var delResult = window.cep.fs.deleteFile(exportState.currentOutputPath);
        if (delResult.err === 0) {
            addLog("已清理部分生成的文件", "warning");
        }
    }

    setExportRunning(false);
    showStatus("warning", "导出已取消");
}

function setExportRunning(running) {
    exportState.isRunning = running;
    exportState.lastFileSize = -1;
    exportState.stableFileTicks = 0;
    if (!running) {
        exportState.filePollingTimer = null;
    }
    exportBtn.disabled = running;
    cancelBtn.className = running ? "btn btn-danger" : "btn btn-danger hidden";
    if (settingsToggle) settingsToggle.disabled = running;
}

// ============================================================
// ATA文本处理函数
// ============================================================

/**
 * 从文件加载ATA参考文本
 * 支持 .txt, .srt, .vtt 格式
 */
function loadAtaTextFromFile(filePath) {
    if (!filePath) return;
    
    addLog("正在加载参考文本文件: " + filePath);
    
    var result = window.cep.fs.readFile(filePath, window.cep.encoding.UTF8);
    if (result.err !== 0) {
        addLog("读取文件失败: " + getFsErrorMessage(result.err), "error");
        if (ataTextStatus) {
            ataTextStatus.textContent = "读取失败";
            ataTextStatus.className = "ata-text-status err";
        }
        return;
    }
    
    var content = result.data;
    if (!content || content.trim().length === 0) {
        addLog("文件内容为空", "warning");
        if (ataTextStatus) {
            ataTextStatus.textContent = "文件为空";
            ataTextStatus.className = "ata-text-status err";
        }
        return;
    }
    
    // 清理内容（移除SRT/VTT时间戳等）
    var cleanedContent = cleanAtaText(content);
    
    if (ataTextInput) {
        ataTextInput.value = cleanedContent;
    }
    
    var charCount = cleanedContent.length;
    addLog("已加载参考文本，共 " + charCount + " 字符", "success");
    
    if (ataTextStatus) {
        ataTextStatus.textContent = "已加载 " + charCount + " 字符";
        ataTextStatus.className = "ata-text-status ok";
    }
}

/**
 * 清理ATA参考文本
 * 移除SRT/VTT时间戳、序号等格式标记
 */
function cleanAtaText(text) {
    if (!text) return "";
    
    // 移除SRT时间戳行 (00:00:00,000 --> 00:00:00,000)
    text = text.replace(/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/g, "");
    
    // 移除VTT时间戳行
    text = text.replace(/\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}\.\d{3}/g, "");
    
    // 移除行首的序号 (SRT中的字幕序号)
    text = text.replace(/^\d+\s*$/gm, "");
    
    // 移除WEBVTT标记
    text = text.replace(/WEBVTT/gi, "");
    
    // 移除NOTE注释
    text = text.replace(/NOTE\s+.*/g, "");
    
    // 合并多余空行
    text = text.replace(/\n\s*\n\s*\n/g, "\n\n");
    
    // 清理行首行尾空白
    text = text.split("\n").map(function(line) {
        return line.trim();
    }).join("\n");
    
    return text.trim();
}

/**
 * 获取ATA参考文本内容
 * 用于传递给Python脚本
 */
function getAtaReferenceText() {
    if (ataTextInput) {
        return ataTextInput.value.trim();
    }
    return "";
}


// ============================================================
// 设置面板事件
// ============================================================

function updateModeSettingsVisibility() {
    if (doubaoSettings) {
        // 豆包设置：在doubao和ata模式下都显示（都需要API密钥）
        if (config.processingMode === "doubao" || config.processingMode === "ata") {
            doubaoSettings.style.display = "block";
        } else {
            doubaoSettings.style.display = "none";
        }
    }
    
    // ATA文本输入区域：仅在ata模式下显示
    if (ataTextSection) {
        if (config.processingMode === "ata") {
            ataTextSection.classList.remove("hidden");
        } else {
            ataTextSection.classList.add("hidden");
        }
    }
}

function setupSettingsListeners() {
    settingsToggle.addEventListener("click", function() {
        settingsPanel.classList.toggle("hidden");
    });

    // 模式选择单选按钮事件
    if (modeLegacyRadio) {
        modeLegacyRadio.addEventListener("change", function() {
            if (this.checked) {
                config.processingMode = "legacy";
                if (modeHint) modeHint.textContent = "离线处理，无需网络";
                updateModeSettingsVisibility();
            }
        });
    }
    
    if (modeDoubaoRadio) {
        modeDoubaoRadio.addEventListener("change", function() {
            if (this.checked) {
                config.processingMode = "doubao";
                if (modeHint) modeHint.textContent = "在线识别，需配置API密钥";
                updateModeSettingsVisibility();
            }
        });
    }
    
    if (modeAtaRadio) {
        modeAtaRadio.addEventListener("change", function() {
            if (this.checked) {
                config.processingMode = "ata";
                if (modeHint) modeHint.textContent = "ATA音频文本对齐，需豆包API密钥";
                updateModeSettingsVisibility();
            }
        });
    }
    
    // 补偿 CSS :has() 伪类（CEP 旧版 Chromium 不支持）
    setupModeOptionHighlight();
    
    // ATA文本文件加载按钮
    if (loadTextFileBtn) {
        loadTextFileBtn.addEventListener("click", function() {
            var filePath = browseFile("选择参考文本文件", [
                { name: "Text files", ext: ["txt", "srt", "vtt"] },
                { name: "All files", ext: ["*"] }
            ]);
            if (filePath) {
                loadAtaTextFromFile(filePath);
            }
        });
    }

    pythonBrowseBtn.addEventListener("click", function() {
        var path = browseFile("选择 Python 可执行文件", [
            { name: "Executable", ext: ["exe"] }
        ]);
        if (path) {
            pythonPathInput.value = path;
            if (checkFileExists(path)) {
                showFieldStatus(pythonStatus, "文件存在", true);
                pythonPathInput.className = "setting-input valid";
            }
        }
    });

    scriptBrowseBtn.addEventListener("click", function() {
        var path = browseFile("选择 audio_pipeline.py", [
            { name: "Python Script", ext: ["py"] }
        ]);
        if (path) {
            scriptPathInput.value = path;
            if (checkFileExists(path)) {
                showFieldStatus(scriptStatus, "文件存在", true);
                scriptPathInput.className = "setting-input valid";
            }
        }
    });

    outputBrowseBtn.addEventListener("click", function() {
        var path = browseFolder("选择输出目录");
        if (path) {
            outputDirInput.value = path;
            showFieldStatus(outputStatus, "目录已选择", true);
            outputDirInput.className = "setting-input valid";
        }
    });

    presetBrowseBtn.addEventListener("click", function() {
        var path = browseFile("选择 AME 预设文件", [
            { name: "Adobe Media Encoder Preset", ext: ["epr"] }
        ]);
        if (path) {
            presetPathInput.value = path;
            if (checkFileExists(path)) {
                showFieldStatus(presetStatus, "预设文件已选择", true);
                presetPathInput.className = "setting-input valid";
            }
        }
    });

    validateBtn.addEventListener("click", function() {
        validateAllPaths();
    });

    saveSettingsBtn.addEventListener("click", function() {
        readSettingsUI();
        if (validateAllPaths()) {
            if (saveConfig()) {
                showStatus("success", "设置已保存");
            } else {
                showStatus("error", "设置保存失败，请查看日志");
            }
        } else {
            showStatus("error", "存在无效路径，请修正后重试");
        }
    });

}

/**
 * 安全解析 evalScript 返回的 JSON 字符串。
 * 防御 ExtendScript 字符串跨进程传递时可能注入 null byte 的问题。
 */
function safeParseResult(result) {
    if (result === null || result === undefined) {
        return { success: false, error: "evalScript 返回 null/undefined" };
    }
    if (result === "EvalScript error.") {
        return { success: false, error: "EvalScript error." };
    }
    // 去掉可能的 null byte（ExtendScript 字符串跨进程传递时会污染）
    var cleaned = String(result).replace(/\0/g, "");
    try {
        return { success: true, data: JSON.parse(cleaned) };
    } catch (e) {
        // 解析失败，尝试从原始字符串中用正则提取关键字段
        var raw = String(result);
        return { success: false, error: "JSON.parse 失败: " + e.message, raw: raw };
    }
}

// ============================================================
// 核心导出逻辑
// ============================================================

function refreshSequenceInfo() {
    addLog("正在获取序列信息...");

    csInterface.evalScript("getActiveSequence()", function(result) {
        var parsed = safeParseResult(result);
        if (!parsed.success) {
            showStatus("error", parsed.error === "EvalScript error." ? "ExtendScript 执行失败" : "解析序列信息失败");
            addLog("错误: " + parsed.error + (parsed.raw ? " | 原始: " + parsed.raw : ""), "error");
            return;
        }
        var data = parsed.data;

        if (!data.success) {
            showStatus("error", data.error);
            sequenceNameEl.textContent = "未选择";
            inPointEl.textContent = "--:--:--";
            outPointEl.textContent = "--:--:--";
            durationEl.textContent = "--:--:--";
            exportBtn.disabled = true;
            return;
        }

        var seq = data.data;
        sequenceNameEl.textContent = seq.name;
        inPointEl.textContent = formatTime(parseFloat(seq.inPoint));
        outPointEl.textContent = formatTime(parseFloat(seq.outPoint));

        var duration = parseFloat(seq.outPoint) - parseFloat(seq.inPoint);
        durationEl.textContent = formatTime(duration);

        exportBtn.disabled = exportState.isRunning;
        showStatus("success", "已加载序列: " + seq.name);
        addLog("序列: " + seq.name + ", 时长: " + formatTime(duration));
    });
}

function handleExport() {
    // 导出前验证配置
    readSettingsUI();

    if (exportState.isRunning) {
        addLog("已有任务正在执行，请等待当前任务结束", "warning");
        return;
    }

    if (!validateAllPaths()) {
        showStatus("error", "配置验证失败，请先修正设置项");
        addLog("导出中止：配置验证未通过", "error");
        settingsPanel.classList.remove("hidden");
        return;
    }

    // 开始导出
    exportState.isCancelled = false;
    exportState.currentOutputPath = null;
    setExportRunning(true);
    setCurrentStage("prepare", "开始准备导出环境");
    showStatus("info", "正在准备导出...");
    addLog("开始导出流程");
    addLog("当前输出目录: " + config.outputDir);
    addLog("当前 Python: " + config.pythonPath);

    // 步骤1: 获取预设文件路径（优先使用用户指定的路径）
    if (config.presetPath) {
        setCurrentStage("preset", "使用用户手动指定的 AME 预设");
        addLog("使用自定义预设: " + config.presetPath);
        _handleExportStep2WithPreset(config.presetPath);
    } else {
        setCurrentStage("preset", "自动搜索 AME 预设文件");
        addLog("自动搜索 MP3 预设文件...");
        csInterface.evalScript("getPresetPath()", function(result) {
            try {
                _handleExportStep2(result);
            } catch (e) {
                addLog("导出流程异常: " + (e.message || e), "error");
                showStatus("error", "导出流程异常，请查看日志");
                setExportRunning(false);
            }
        });
    }
}


/**
 * 导出步骤2（自动搜索预设路径）：解析自动搜索结果
 */
function _handleExportStep2(presetResult) {
    if (exportState.isCancelled) return;

    var parsed = safeParseResult(presetResult);
    if (!parsed.success) {
        showStatus("error", parsed.error === "EvalScript error." ? "ExtendScript 执行失败，请检查 host.jsx" : "解析预设数据失败");
        addLog("错误: " + parsed.error + (parsed.raw ? " | 原始: " + parsed.raw : ""), "error");
        setExportRunning(false);
        return;
    }
    var presetData = parsed.data;

    if (!presetData.success) {
        showStatus("error", presetData.error);
        addLog("错误: " + presetData.error, "error");
        // 提示用户可以手动指定预设路径
        addLog("提示：在设置中手动指定 AME 预设路径（.epr 文件）可以解决此问题", "warning");
        settingsPanel.classList.remove("hidden");
        setExportRunning(false);
        return;
    }

    var presetPath = presetData.path;
    addLog("自动找到预设: " + presetPath);
    _handleExportStep2WithPreset(presetPath);
}

/**
 * 导出步骤2（自定义预设路径）：直接使用预设并继续导出流程
 */
function _handleExportStep2WithPreset(presetPath) {

    // 获取序列信息准备输出路径
    csInterface.evalScript("getActiveSequence()", function(seqResult) {
        _handleExportStep3(seqResult, presetPath);
    });
}

/**
 * 导出步骤3：调用 ExtendScript 导出音频
 */
function _handleExportStep3(seqResult, presetPath) {
    if (exportState.isCancelled) return;

    var parsed = safeParseResult(seqResult);
    if (!parsed.success) {
        showStatus("error", parsed.error === "EvalScript error." ? "ExtendScript 执行失败" : "解析序列数据失败");
        addLog("错误: " + parsed.error + (parsed.raw ? " | 原始: " + parsed.raw : ""), "error");
        setExportRunning(false);
        return;
    }
    var seqData = parsed.data;

    if (!seqData.success) {
        showStatus("error", seqData.error || "获取序列失败");
        addLog("错误: " + (seqData.error || "未找到活动序列"), "error");
        setExportRunning(false);
        return;
    }

    var seqName = (seqData.data.name || "sequence").replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "_");
    var timestamp = new Date().toISOString().replace(/[:.]/g, "-").substring(0, 19);
    var outputFileName = seqName + "_" + timestamp + ".mp3";
    // 统一使用反斜杠，避免混用正斜杠和反斜杠
    var outputDirNormalized = config.outputDir.replace(/\//g, "\\");
    var outputPath = outputDirNormalized + "\\" + outputFileName;

    // 验证输出路径合法性
    var outputErr = validatePathChars(outputPath);
    if (outputErr) {
        showStatus("error", "输出路径无效: " + outputErr);
        addLog("错误: " + outputErr, "error");
        setExportRunning(false);
        return;
    }

    // 确保输出目录存在
    if (!ensureDirExists(config.outputDir)) {
        showStatus("error", "输出目录不可用，请检查设置");
        addLog("错误: 无法创建输出目录 " + config.outputDir, "error");
        settingsPanel.classList.remove("hidden");
        setExportRunning(false);
        return;
    }

    exportState.currentOutputPath = outputPath;
    addLog("输出路径: " + outputPath);
    showStatus("info", "正在导出音频...");

    // 调用 ExtendScript 导出音频
    var exportScript = 'exportAudioToMP3("' + outputPath.replace(/\\/g, "\\\\") + '", "' + presetPath.replace(/\\/g, "\\\\") + '")';

    csInterface.evalScript(exportScript, function(exportResult) {
        try {
            _handleExportStep4(exportResult, outputPath);
        } catch (e) {
            addLog("导出流程异常: " + (e.message || e), "error");
            showStatus("error", "导出流程异常，请查看日志");
            setExportRunning(false);
        }
    });
}

/**
 * 导出步骤4：等待文件生成，然后调用 Python 管道
 */
function _handleExportStep4(exportResult, outputPath) {
    if (exportState.isCancelled) return;

    var parsed = safeParseResult(exportResult);
    if (!parsed.success) {
        // 尝试从原始字符串中用正则提取 outputPath
        var match = null;
        if (parsed.raw) {
            match = parsed.raw.match(/"outputPath"\s*:\s*"([^"]+)"/);
        }
        if (!match) {
            showStatus("error", "解析导出结果失败");
            addLog("错误: " + parsed.error + (parsed.raw ? " | 原始: " + parsed.raw : ""), "error");
            setExportRunning(false);
            return;
        }
        // 正则提取到了 path，但 JSON 解析失败，仅警告不阻断
        addLog("⚠ JSON 解析失败（数据有损坏），但文件路径有效，继续流程", "warning");
        outputPath = match[1];
    }

    var exportData = parsed.data;
    if (exportData && !exportData.success) {
        showStatus("error", "音频导出失败: " + exportData.error);
        addLog("导出失败: " + exportData.error, "error");
        setExportRunning(false);
        return;
    }

    addLog("音频导出成功", "success");
    showStatus("info", "正在等待 Adobe Media Encoder 完成渲染...");

    // 等待文件生成
    waitForFile(outputPath, function(fileExists) {
        if (exportState.isCancelled) return;

        if (!fileExists) {
            showStatus("error", "音频文件生成超时");
            addLog("错误: 文件生成超时", "error");
            setExportRunning(false);
            return;
        }

        addLog("音频文件已生成: " + outputPath);
        showStatus("info", "正在调用音频处理管道...");

        // 调用 Python 脚本
        callPythonPipeline(outputPath);
    });
}

function waitForFile(filePath, callback, retryCount) {
    retryCount = retryCount || 0;
    var maxRetries = 90;

    if (exportState.isCancelled) { callback(false); return; }
    if (retryCount >= maxRetries) { callback(false); return; }

    exportState.filePollingTimer = setTimeout(function() {
        exportState.filePollingTimer = null;
        if (exportState.isCancelled) { callback(false); return; }

        var statResult = window.cep.fs.stat(filePath);
        if (statResult.err === 0) {
            var currentSize = -1;
            if (typeof statResult.data === "number") {
                currentSize = statResult.data;
            } else if (typeof statResult.data === "object" && statResult.data && typeof statResult.data.size === "number") {
                currentSize = statResult.data.size;
            }

            // 某些 CEP 版本 stat().data 不返回 size，此时文件存在即可认为导出完成
            if (currentSize < 0) {
                addLog("已检测到音频文件存在（当前 CEP 无法读取文件大小），继续后续处理");
                callback(true);
                return;
            }

            if (currentSize > 0 && currentSize === exportState.lastFileSize) {
                exportState.stableFileTicks += 1;
            } else {
                exportState.stableFileTicks = 0;
                exportState.lastFileSize = currentSize;
            }

            if (currentSize > 0 && exportState.stableFileTicks >= 2) {
                addLog("检测到音频文件已稳定生成，大小约 " + currentSize + " 字节");
                callback(true);
            } else {
                addLog("等待文件写入完成... (" + (retryCount + 1) + "/" + maxRetries + ") 当前大小: " + currentSize + " 字节");
                waitForFile(filePath, callback, retryCount + 1);
            }
        } else {
            addLog("等待文件生成... (" + (retryCount + 1) + "/" + maxRetries + ")");
            waitForFile(filePath, callback, retryCount + 1);
        }
    }, 1000);
}

function getPythonPath() {
    // 如果配置了Python路径且存在，使用配置的
    if (config.pythonPath && checkFileExists(config.pythonPath)) {
        // 测试这个 Python 是否可用
        if (testPythonExecutable(config.pythonPath)) {
            return config.pythonPath;
        } else {
            addLog("警告: 配置的 Python 无法执行，尝试查找其他 Python", "warning");
        }
    }
    
    // 尝试查找系统Python
    var child_process = require('child_process');
    try {
        // 尝试 'python' 命令
        var result = child_process.execSync('where python', { encoding: 'utf8' });
        if (result) {
            var lines = result.trim().split('\n');
            for (var i = 0; i < lines.length; i++) {
                var pyPath = lines[i].trim();
                if (pyPath && checkFileExists(pyPath) && testPythonExecutable(pyPath)) {
                    addLog("使用系统 Python: " + pyPath);
                    return pyPath;
                }
            }
        }
    } catch (e) {
        // 忽略错误
    }
    
    try {
        // 尝试 'python3' 命令
        var result = child_process.execSync('where python3', { encoding: 'utf8' });
        if (result) {
            var lines = result.trim().split('\n');
            for (var i = 0; i < lines.length; i++) {
                var pyPath = lines[i].trim();
                if (pyPath && checkFileExists(pyPath) && testPythonExecutable(pyPath)) {
                    addLog("使用系统 Python: " + pyPath);
                    return pyPath;
                }
            }
        }
    } catch (e) {
        // 忽略错误
    }
    
    // 尝试常见路径
    var commonPaths = [
        "C:\\Python310\\python.exe",
        "C:\\Python311\\python.exe",
        "C:\\Python312\\python.exe",
        "C:\\Users\\User\\AppData\\Local\\Programs\\Python\\Python310\\python.exe",
        "C:\\Users\\User\\AppData\\Local\\Programs\\Python\\Python311\\python.exe",
        "C:\\Users\\User\\AppData\\Local\\Programs\\Python\\Python312\\python.exe"
    ];
    
    for (var i = 0; i < commonPaths.length; i++) {
        if (checkFileExists(commonPaths[i]) && testPythonExecutable(commonPaths[i])) {
            addLog("使用系统 Python: " + commonPaths[i]);
            return commonPaths[i];
        }
    }
    
    return null;
}

function testPythonExecutable(pythonPath) {
    // 测试 Python 可执行文件是否能正常运行
    try {
        var child_process = require('child_process');
        var result = child_process.spawnSync(pythonPath, ['-c', 'print(1)'], {
            encoding: 'utf8',
            timeout: 5000
        });
        return result.status === 0;
    } catch (e) {
        return false;
    }
}

/**
 * 获取插件内置的FFmpeg路径
 * FFmpeg应该放在插件目录的 ffmpeg/bin 文件夹中
 */
function getBuiltInFFmpegPath() {
    var extensionRoot = csInterface.getSystemPath(SystemPath.EXTENSION);
    // 内置FFmpeg路径: 插件目录/ffmpeg/bin
    var ffmpegDir = extensionRoot + "\\ffmpeg\\bin";
    var ffmpegExe = ffmpegDir + "\\ffmpeg.exe";
    
    if (checkFileExists(ffmpegExe)) {
        return ffmpegDir;
    }
    
    // 也尝试直接放在ffmpeg目录下（没有bin子目录的情况）
    ffmpegDir = extensionRoot + "\\ffmpeg";
    ffmpegExe = ffmpegDir + "\\ffmpeg.exe";
    if (checkFileExists(ffmpegExe)) {
        return ffmpegDir;
    }
    
    return null;
}

function callPythonPipeline(audioPath) {
    if (exportState.isCancelled) return;

    // 统一使用反斜杠
    var outputDirNormalized = config.outputDir.replace(/\//g, "\\");
    var outputDir = outputDirNormalized + "\\pipeline_output";
    setCurrentStage("python", "调用外部 Python 音频处理管道");

    // 查找Python
    var pythonPath = getPythonPath();
    if (!pythonPath) {
        addLog("错误: 找不到Python，请在设置中指定Python路径", "error");
        showStatus("error", "找不到Python");
        setExportRunning(false);
        return;
    }
    
    // 查找内置FFmpeg
    var ffmpegPath = getBuiltInFFmpegPath();
    if (ffmpegPath) {
        addLog("使用内置 FFmpeg: " + ffmpegPath);
    } else {
        addLog("警告: 未找到内置 FFmpeg，将尝试使用系统 PATH 中的 FFmpeg", "warning");
    }
    
    // ATA模式：验证参考文本
    if (config.processingMode === "ata") {
        var ataText = getAtaReferenceText();
        if (!ataText || ataText.length < 10) {
            addLog("错误: ATA模式需要提供参考文本（至少10个字符）", "error");
            showStatus("error", "请提供ATA参考文本");
            setExportRunning(false);
            return;
        }
        addLog("ATA参考文本长度: " + ataText.length + " 字符");
    }
    
    addLog("执行 Python 脚本...");
    addLog("输入音频: " + audioPath);
    addLog("处理模式: " + (config.processingMode === "doubao" ? "豆包API" : config.processingMode === "ata" ? "ATA对齐" : "本地Whisper"));
    addLog("输出目录: " + outputDir);

    try {
        // 使用 Node.js 的 child_process 异步执行
        var child_process = require('child_process');
        var path = require('path');
        
        // 确定脚本路径
        var scriptPath;
        if (config.scriptPath && checkFileExists(config.scriptPath)) {
            scriptPath = config.scriptPath;
        } else {
            // 使用插件自带的脚本
            var extensionRoot = csInterface.getSystemPath(SystemPath.EXTENSION);
            scriptPath = extensionRoot + "/tools/audio_processor.py";
        }
        addLog("使用脚本: " + scriptPath);
        
        // 获取脚本所在目录作为工作目录
        var scriptDir = path.dirname(scriptPath);
        addLog("工作目录: " + scriptDir);
        
        // 检查脚本文件是否存在
        if (!checkFileExists(scriptPath)) {
            addLog("错误: 脚本文件不存在: " + scriptPath, "error");
            showStatus("error", "脚本文件不存在");
            setExportRunning(false);
            return;
        }
        addLog("正在启动 Python 进程（异步模式，不会阻塞界面）...");
        
        showStatus("info", "Python 处理中，请稍候...");
        
        // 构建命令参数
        var scriptArgs = [
            scriptPath,
            '--input', audioPath,
            '--output', outputDir,
            '--mode', config.processingMode || 'legacy'
        ];
        
        // 如果是豆包模式或ATA模式，添加API参数
        if (config.processingMode === 'doubao' || config.processingMode === 'ata') {
            if (config.doubaoAppid) {
                scriptArgs.push('--appid', config.doubaoAppid);
            }
            if (config.doubaoToken) {
                scriptArgs.push('--token', config.doubaoToken);
            }
        }
        
        // 如果是ATA模式，将参考文本写入临时文件
        if (config.processingMode === 'ata') {
            var ataText = getAtaReferenceText();
            if (ataText) {
                // 将参考文本写入临时文件，避免命令行参数过长
                var tempTextFile = outputDir + "\\_ata_reference_text.txt";
                var writeResult = window.cep.fs.writeFile(tempTextFile, ataText);
                if (writeResult.err === 0) {
                    scriptArgs.push('--text', tempTextFile);
                    addLog("参考文本已保存到: " + tempTextFile);
                } else {
                    addLog("警告: 无法保存参考文本文件，尝试通过参数传递", "warning");
                    // 如果文本不太长，尝试直接传递
                    if (ataText.length < 8000) {
                        scriptArgs.push('--text', ataText);
                    } else {
                        addLog("错误: 参考文本过长且无法写入文件", "error");
                        showStatus("error", "参考文本处理失败");
                        setExportRunning(false);
                        return;
                    }
                }
            }
        }
        
        // 设置环境变量，包括内置FFmpeg路径
        var env = Object.assign({}, process.env);
        if (ffmpegPath) {
            env.FFMPEG_PATH = ffmpegPath;
            // 将FFmpeg路径添加到PATH开头，确保优先使用
            var currentPath = env.PATH || "";
            if (currentPath.indexOf(ffmpegPath) === -1) {
                env.PATH = ffmpegPath + ";" + currentPath;
            }
        }
        
        // 使用 spawn 异步执行，避免阻塞 UI
        var pythonProcess = child_process.spawn(
            pythonPath,
            scriptArgs,
            {
                cwd: scriptDir,
                env: env
            }
        );
        
        var stdoutData = '';
        var stderrData = '';
        var lastProgressShown = -1;  // 上次显示的进度点
        
        // 收集标准输出
        pythonProcess.stdout.on('data', function(data) {
            stdoutData += data.toString();
            // 实时显示进度信息（只显示关键节点）
            var lines = data.toString().split('\n');
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i].trim();
                // 检测进度行并提取百分比
                if (line && line.indexOf('%') !== -1) {
                    var match = line.match(/(\d+)%/);
                    if (match) {
                        var progress = parseInt(match[1], 10);
                        // 只显示关键进度点: 0%, 10%, 20%, ..., 100%
                        var milestone = Math.floor(progress / 10) * 10;
                        if (milestone > lastProgressShown) {
                            lastProgressShown = milestone;
                            addLog("进度: " + progress + "%", "info");
                        }
                    }
                }
            }
        });
        
        // 收集错误输出
        pythonProcess.stderr.on('data', function(data) {
            var text = data.toString();
            stderrData += text;
            // 实时显示错误输出到日志
            var lines = text.split('\n');
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i].trim();
                if (line) {
                    addLog("[STDERR] " + line, "error");
                }
            }
        });
        
        // 进程结束回调
        pythonProcess.on('close', function(code, signal) {
            addLog("Python 进程已结束，退出码: " + code);
            
            // 显示 stdout 输出（用于诊断）
            if (stdoutData) {
                addLog("Python 输出:", "info");
                var lines = stdoutData.split('\n');
                for (var i = 0; i < lines.length && i < 50; i++) {
                    var line = lines[i].trim();
                    if (line) {
                        addLog("  " + line.substring(0, 200));
                    }
                }
            }
            
            if (exportState.isCancelled) {
                setExportRunning(false);
                return;
            }
            
            if (code !== 0) {
                addLog("Python 退出码异常: " + code, "error");
                if (code === 4294967295 || code === -1) {
                    addLog("提示: 退出码 -1 通常表示 Python 脚本崩溃或缺少依赖", "warning");
                    addLog("请检查: 1) MSST_WebUI 是否正确安装 2) Python 环境是否正常", "warning");
                }
                if (stderrData) {
                    addLog("错误输出:", "error");
                    var errLines = stderrData.split('\n');
                    for (var j = 0; j < errLines.length && j < 20; j++) {
                        var errLine = errLines[j].trim();
                        if (errLine) {
                            addLog("  " + errLine.substring(0, 200), "error");
                        }
                    }
                }
                showStatus("error", "Python 处理失败，请查看日志");
                setExportRunning(false);
                return;
            }
            
            addLog("Python 脚本执行成功", "success");
            showStatus("info", "音频处理完成，正在打开输出目录...");
            
            // 打开输出目录
            csInterface.evalScript('openFolder("' + outputDir.replace(/\\/g, "\\\\") + '")', function(openResult) {
                var openParsed = safeParseResult(openResult);
                if (!openParsed.success || !openParsed.data.success) {
                    addLog("输出目录打开失败，请手动前往: " + outputDir, "warning");
                } else {
                    addLog("已打开输出目录: " + outputDir);
                }
                addLog("✅ 处理完成！", "success");
            });
            
            setCurrentStage("done", "导出和 Python 处理均已完成");
            setExportRunning(false);
        });
        
        // 错误处理
        pythonProcess.on('error', function(err) {
            addLog("Python 进程启动失败: " + err.message, "error");
            showStatus("error", "无法启动 Python 进程");
            setExportRunning(false);
        });
        
    } catch (e) {
        addLog("Python 脚本执行失败: " + e.message, "error");
        addLog("错误详情: " + JSON.stringify(e), "error");
        showStatus("error", "Python 处理失败，请查看日志");
        setExportRunning(false);
    }
}

// ============================================================
// 辅助函数
// ============================================================

function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) return "00:00:00.00";

    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = Math.floor(seconds % 60);
    var f = Math.floor((seconds % 1) * 100);

    return (h < 10 ? "0" : "") + h + ":" +
           (m < 10 ? "0" : "") + m + ":" +
           (s < 10 ? "0" : "") + s + "." +
           (f < 10 ? "0" : "") + f;
}

function showStatus(type, message) {
    if (!statusEl) return;
    statusEl.className = "status-message " + type;
    statusEl.textContent = message;
}

function addLog(message, type) {
    // 同时写入日志文件
    writeLogToFile(message, type);
    
    if (!logContainer) return;

    var logEntry = document.createElement("div");
    logEntry.className = "log-entry" + (type ? " " + type : "");

    var timestamp = new Date().toLocaleTimeString("zh-CN", {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
    });

    logEntry.innerHTML = '<span class="log-time">[' + timestamp + ']</span>' + message;
    logContainer.appendChild(logEntry);
    logContainer.scrollTop = logContainer.scrollHeight;

    while (logContainer.children.length > 100) {
        logContainer.removeChild(logContainer.firstChild);
    }
}

/**
 * 重新加载扩展（由 common-utils.js 提供，此处不再重复定义）
 */
