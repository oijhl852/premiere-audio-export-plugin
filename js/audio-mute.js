var csInterface = new CSInterface();
initCommonUtils(csInterface);

var binPathInput, loadBtn, muteBtn, unmuteBtn, sequenceList, logContainer;

function initTool() {
    binPathInput = document.getElementById("binPathInput");
    loadBtn = document.getElementById("loadBtn");
    muteBtn = document.getElementById("muteBtn");
    unmuteBtn = document.getElementById("unmuteBtn");
    sequenceList = document.getElementById("sequenceList");
    logContainer = document.getElementById("logContainer");
    
    document.getElementById("backBtn").onclick = function() { navigateToHome(); };
    loadBtn.onclick = loadSequences;
    muteBtn.onclick = function() { batchMute(); };
    unmuteBtn.onclick = function() { batchUnmute(); };
}

var selectedIds = [];

function log(msg) {
    var div = document.createElement("div");
    div.style.cssText = "font-size:11px;padding:2px 5px;border-bottom:1px solid #eee";
    div.textContent = "[" + new Date().toLocaleTimeString() + "] " + msg;
    logContainer.insertBefore(div, logContainer.firstChild);
}

function loadSequences() {
    var binPath = binPathInput.value.trim();
    if (!binPath) {
        log("请输入素材箱路径");
        return;
    }
    
    log("加载中...");
    csInterface.evalScript('getSequencesInBin("' + binPath + '")', function(result) {
        try {
            var data = JSON.parse(result);
            if (!data.success) {
                log("错误: " + data.error);
                return;
            }
            
            var arr = data.data.sequences;
            sequenceList.innerHTML = "";
            selectedIds = [];
            
            if (arr.length === 0) {
                log("素材箱中没有序列");
                return;
            }
            
            log("找到 " + arr.length + " 个序列");
            
            for (var i = 0; i < arr.length; i++) {
                var seq = arr[i];
                var div = document.createElement("div");
                div.style.cssText = "padding:5px;cursor:pointer;display:flex;align-items:center;gap:8px";
                div.innerHTML = '<input type="checkbox" value="' + seq.id + '" style="pointer-events:none"><span>' + seq.name + ' (' + seq.trackCount + '轨)</span>';
                div.onclick = function(e) {
                    if (e.target.type === "checkbox") return;
                    var cb = this.querySelector("input");
                    cb.checked = !cb.checked;
                    updateSelected();
                };
                div.querySelector("input").onchange = updateSelected;
                sequenceList.appendChild(div);
            }
        } catch(e) {
            log("解析错误: " + e.message);
        }
    });
}

function updateSelected() {
    var cbs = sequenceList.querySelectorAll("input[type=checkbox]");
    selectedIds = [];
    for (var i = 0; i < cbs.length; i++) {
        if (cbs[i].checked) selectedIds.push(cbs[i].value);
    }
    muteBtn.disabled = selectedIds.length === 0;
    unmuteBtn.disabled = selectedIds.length === 0;
    muteBtn.textContent = "🔇 静音 (" + selectedIds.length + "个)";
    unmuteBtn.textContent = "🔊 取消静音 (" + selectedIds.length + "个)";
}

function batchMute() {
    if (selectedIds.length === 0) return;
    csInterface.evalScript('batchMute("' + selectedIds.join(",") + '")', function(result) {
        try {
            var data = JSON.parse(result);
            if (data.success) {
                log("静音成功: " + data.data.processedCount + "个序列");
            } else {
                log("错误: " + data.error);
            }
        } catch(e) { log("错误: " + e.message); }
    });
}

function batchUnmute() {
    if (selectedIds.length === 0) return;
    csInterface.evalScript('batchUnmute("' + selectedIds.join(",") + '")', function(result) {
        try {
            var data = JSON.parse(result);
            if (data.success) {
                log("取消静音成功: " + data.data.processedCount + "个序列");
            } else {
                log("错误: " + data.error);
            }
        } catch(e) { log("错误: " + e.message); }
    });
}

document.addEventListener("tool-page-loaded", function(e) {
    if (e.detail.toolId === "audio-mute") initTool();
});
