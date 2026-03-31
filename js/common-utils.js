/**
 * common-utils.js - 共享工具函数
 * 被 toolbox.js 和 audio-export.js 共同使用
 * 通过 CEP 的 Node.js require 加载
 */

// 使用 CEP 内置的 cep.fs 获取扩展路径（由加载方传入 csInterface）
var _csInterface = null;

/**
 * 初始化共享模块
 * @param {CSInterface} csInterface - CSInterface 实例
 */
function initCommonUtils(csInterface) {
    _csInterface = csInterface;
}

/**
 * 获取 CSInterface 实例
 */
function getCSInterface() {
    return _csInterface;
}

// 日志文件路径（插件目录下的 logs 文件夹）
var LOG_FILE_NAME = "plugin.log";
var logFilePath = null;

/**
 * 初始化日志文件路径
 */
function initLogFilePath() {
    if (logFilePath) return logFilePath;

    var extensionRoot = _csInterface.getSystemPath(SystemPath.EXTENSION);
    var logsDir = extensionRoot + "\\logs";

    // 确保 logs 目录存在
    ensureDirExists(logsDir);

    logFilePath = logsDir + "\\" + LOG_FILE_NAME;
    return logFilePath;
}

/**
 * 确保目录存在（递归创建）
 */
function ensureDirExists(dirPath) {
    var result = window.cep.fs.stat(dirPath);
    if (result.err === 0) return true;
    var mkdirResult = window.cep.fs.makedir(dirPath);
    if (mkdirResult.err === 0) return true;
    var parent = dirPath.replace(/\\[^\\]+$/, "");
    if (parent && parent !== dirPath) {
        if (ensureDirExists(parent)) {
            mkdirResult = window.cep.fs.makedir(dirPath);
            return mkdirResult.err === 0;
        }
    }
    return false;
}

/**
 * 写入日志到文件
 */
function writeLogToFile(message, type) {
    try {
        var logPath = initLogFilePath();
        var timestamp = new Date().toLocaleTimeString("zh-CN", {
            hour12: false,
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });

        var typeStr = type ? "[" + type.toUpperCase() + "]" : "[INFO]";
        var logLine = "[" + timestamp + "]" + typeStr + " " + message + "\r\n";

        // 读取现有内容
        var existingContent = "";
        var readResult = window.cep.fs.readFile(logPath, window.cep.encoding.UTF8);
        if (readResult.err === 0) {
            existingContent = readResult.data;
        }

        // 追加新日志（限制文件大小为 1MB）
        var maxSize = 1024 * 1024;
        var newContent = existingContent + logLine;
        if (newContent.length > maxSize) {
            newContent = newContent.substring(newContent.length - 500 * 1024);
        }

        // 写入文件
        window.cep.fs.writeFile(logPath, newContent);
    } catch (e) {
        console.error("写入日志文件失败: " + e.message);
    }
}

/**
 * 重新加载整个 CEP 扩展
 * 使用多种方法确保扩展完全重新加载
 */
function reloadExtension() {
    console.log("[DEBUG] 开始重新加载扩展...");
    writeLogToFile("开始重新加载扩展...", "info");

    // 方法1: 使用 CEP API 的 reloadExtensions
    if (typeof window.cep !== 'undefined' && window.cep.api && window.cep.api.reloadExtensions) {
        console.log("[DEBUG] 使用方法1: cep.api.reloadExtensions()");
        writeLogToFile("使用方法1: cep.api.reloadExtensions()", "info");
        try {
            window.cep.api.reloadExtensions();
            return;
        } catch (e) {
            console.log("[DEBUG] 方法1失败: " + e.message);
        }
    }

    // 方法2: 使用 CSInterface 的 reloadExtension
    if (typeof _csInterface !== 'undefined' && _csInterface.reloadExtension) {
        console.log("[DEBUG] 使用方法2: csInterface.reloadExtension()");
        writeLogToFile("使用方法2: csInterface.reloadExtension()", "info");
        try {
            _csInterface.reloadExtension();
            return;
        } catch (e) {
            console.log("[DEBUG] 方法2失败: " + e.message);
        }
    }

    // 方法3: 使用 closeExtension + requestOpenExtension
    if (typeof _csInterface !== 'undefined' && _csInterface.closeExtension && _csInterface.requestOpenExtension) {
        console.log("[DEBUG] 使用方法3: closeExtension + requestOpenExtension");
        writeLogToFile("使用方法3: closeExtension + requestOpenExtension", "info");
        try {
            var extensionId = _csInterface.getExtensionID();
            _csInterface.closeExtension();
            setTimeout(function() {
                _csInterface.requestOpenExtension(extensionId, "");
            }, 500);
            return;
        } catch (e) {
            console.log("[DEBUG] 方法3失败: " + e.message);
        }
    }

    // 方法4: 强制刷新页面（带缓存清除）
    console.log("[DEBUG] 使用方法4: location.href 强制刷新");
    writeLogToFile("使用方法4: location.href 强制刷新", "info");
    var currentUrl = window.location.href.split("?")[0];
    window.location.href = currentUrl + "?_=" + new Date().getTime();
}

/**
 * 补偿 CSS :has() 伪类 —— 在 radio 选中时高亮父元素 .mode-option
 * 用于兼容不支持 :has() 的旧版 Chromium（CEP 11）
 */
function setupModeOptionHighlight() {
    var modeOptions = document.querySelectorAll(".mode-option");
    for (var i = 0; i < modeOptions.length; i++) {
        (function(option) {
            var radio = option.querySelector("input[type=\"radio\"]");
            if (!radio) return;

            function updateHighlight() {
                if (radio.checked) {
                    option.style.borderColor = "#4b9fd5";
                    option.style.backgroundColor = "rgba(75, 159, 213, 0.1)";
                } else {
                    option.style.borderColor = "";
                    option.style.backgroundColor = "";
                }
            }

            radio.addEventListener("change", updateHighlight);
            updateHighlight();
        })(modeOptions[i]);
    }
}
