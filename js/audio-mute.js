/**
 * audio-mute.js - 序列静音工具逻辑
 * 负责与 Premiere Pro 交互，实现选中序列的最后两轨静音/取消静音
 */

var csInterface = new CSInterface();
initCommonUtils(csInterface);

// DOM 元素
var backBtn, reloadBtn, refreshStatusBtn, muteBtn, muteStatus, selectedCountEl;
var logContainer;

function initToolPage() {
    console.log("[DEBUG] 初始化序列静音工具");
    
    // 获取 DOM 元素
    backBtn = document.getElementById("backBtn");
    reloadBtn = document.getElementById("reloadBtn");
    refreshStatusBtn = document.getElementById("refreshStatusBtn");
    muteBtn = document.getElementById("muteBtn");
    muteStatus = document.getElementById("muteStatus");
    selectedCountEl = document.getElementById("selectedCount");
    logContainer = document.getElementById("logContainer");
    
    // 绑定事件
    if (backBtn) {
        backBtn.addEventListener("click", function() {
            navigateToHome();
        });
    }
    
    if (reloadBtn) {
        reloadBtn.addEventListener("click", function() {
            reloadExtension();
        });
    }
    
    if (refreshStatusBtn) {
        refreshStatusBtn.addEventListener("click", function() {
            refreshStatus();
        });
    }
    
    if (muteBtn) {
        muteBtn.addEventListener("click", function() {
            toggleMute();
        });
    }
    
    // 初始加载状态
    refreshStatus();
}

// 刷新静音状态
function refreshStatus() {
    addLog("正在获取选中序列状态...");
    
    // 先调试查看选中项信息
    evalScript("debugSelection()", function(debugResult) {
        try {
            var debug = JSON.parse(debugResult);
            if (debug.success) {
                addLog("调试: 选中数量=" + debug.data.length, "info");
                for (var i = 0; i < debug.data.items.length; i++) {
                    var item = debug.data.items[i];
                    addLog("  [" + i + "] type=" + item.type + ", name=" + item.name, "info");
                }
            }
        } catch(e) {
            addLog("调试解析错误: " + e.message, "error");
        }
        
        // 继续获取序列
        doGetSelectedSequences();
    });
}

function doGetSelectedSequences() {
    evalScript("getSelectedSequences()", function(result) {
        try {
            var data = JSON.parse(result);
            
            if (!data.success) {
                showStatus("error", data.error);
                if (muteBtn) muteBtn.disabled = true;
                addLog("错误: " + data.error, "error");
                return;
            }
            
            // 更新选中数量显示
            if (selectedCountEl) {
                selectedCountEl.textContent = data.data.count + " 个序列";
            }
            
            // 获取静音状态摘要
            doGetMuteStateSummary();
            
        } catch (e) {
            showStatus("error", e.message);
            addLog("错误: " + e.message, "error");
        }
    });
}

function doGetMuteStateSummary() {
    evalScript("getMuteStateSummary()", function(summaryResult) {
        try {
            var summary = JSON.parse(summaryResult);
            
            if (!summary.success) {
                showStatus("error", summary.error);
                addLog("错误: " + summary.error, "error");
                return;
            }
            
            var state = summary.data;
            addLog("选中 " + state.selectedCount + " 个序列, 状态: " + state.summary);
            
            // 更新状态显示
            if (muteStatus) {
                if (state.isAllMuted) {
                    muteStatus.textContent = "已静音 - 点击取消静音";
                    muteStatus.className = "status-message success";
                    muteBtn.textContent = "🔊 取消静音最后两轨";
                } else if (state.isAllUnmuted) {
                    muteStatus.textContent = "未静音 - 点击静音";
                    muteStatus.className = "status-message";
                    muteBtn.textContent = "🔇 静音最后两轨";
                } else {
                    muteStatus.textContent = "混合状态 - 将统一静音";
                    muteStatus.className = "status-message warning";
                    muteBtn.textContent = "🔇 静音最后两轨";
                }
            }
            
            // 启用按钮
            if (muteBtn) muteBtn.disabled = false;
            
        } catch (e) {
            showStatus("error", "解析状态失败: " + e.message);
            addLog("错误: " + e.message, "error");
        }
    });
}

// 执行静音/取消静音
function toggleMute() {
    addLog("正在执行静音操作...");
    
    if (muteBtn) {
        muteBtn.disabled = true;
        muteBtn.textContent = "处理中...";
    }
    
    evalScript("toggleMuteLastTwoAudioTracks('toggle')", function(result) {
        try {
            var data = JSON.parse(result);
            
            if (!data.success) {
                showStatus("error", data.error);
                addLog("错误: " + data.error, "error");
                if (muteBtn) muteBtn.disabled = false;
                return;
            }
            
            var action = data.data.action;
            var count = data.data.processedCount;
            
            addLog("操作成功: " + action + " " + count + " 个序列", "success");
            showStatus("success", action + " 成功 (" + count + " 个序列)");
            
            // 刷新状态
            refreshStatus();
            
        } catch (e) {
            showStatus("error", "操作失败: " + e.message);
            addLog("错误: " + e.message, "error");
            if (muteBtn) muteBtn.disabled = false;
        }
    });
}

// 显示状态消息
function showStatus(type, message) {
    if (!muteStatus) return;
    
    muteStatus.textContent = message;
    muteStatus.className = "status-message";
    
    if (type === "success") {
        muteStatus.classList.add("success");
    } else if (type === "error") {
        muteStatus.classList.add("error");
    } else if (type === "warning") {
        muteStatus.classList.add("warning");
    }
}

// 添加日志
function addLog(message, level) {
    if (!logContainer) {
        logContainer = document.getElementById("logContainer");
    }
    if (!logContainer) return;
    
    var time = new Date().toLocaleTimeString();
    var logEntry = document.createElement("div");
    logEntry.className = "log-entry";
    if (level) {
        logEntry.classList.add("log-" + level);
    }
    logEntry.textContent = "[" + time + "] " + message;
    
    logContainer.appendChild(logEntry);
    logContainer.scrollTop = logContainer.scrollHeight;
}

// 执行 ExtendScript 封装
function evalScript(script, callback) {
    csInterface.evalScript(script, function(result) {
        if (callback) callback(result);
    });
}

// 刷新扩展
function reloadExtension() {
    addLog("刷新面板...", "info");
    location.reload();
}

// 监听工具页面加载完成事件
document.addEventListener("tool-page-loaded", function(event) {
    if (event.detail && event.detail.toolId === "audio-mute") {
        initToolPage();
    }
});
