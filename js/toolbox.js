/**
 * toolbox.js - 神奇妙妙工具主页逻辑和 SPA 路由
 * 管理工具卡片的点击事件和页面切换
 */

var csInterface = new CSInterface();

// 初始化共享模块
initCommonUtils(csInterface);

// SPA 状态
var spaState = {
    currentTool: null,
    homeEl: null,
    spaEl: null
};

// 工具注册表：toolId -> { name, htmlFile, jsFile }
var toolRegistry = {
    "audio-export": {
        name: "快速降噪提取字幕",
        htmlFile: "tools/audio-export.html?v=3",
        jsFile: "js/audio-export.js?v=3"
    },
    "audio-mute": {
        name: "序列静音工具",
        htmlFile: "tools/audio-mute.html",
        jsFile: "js/audio-mute.js"
    }
    // 在此注册更多工具:
    // "another-tool": {
    //     name: "另一个工具",
    //     htmlFile: "tools/another-tool.html",
    //     jsFile: "js/another-tool.js"
    // }
};

document.addEventListener("DOMContentLoaded", function() {
    spaState.homeEl = document.querySelector(".container");
    spaState.spaEl = document.getElementById("spaContainer");

    // 绑定工具卡片点击事件
    var cards = document.querySelectorAll(".tool-card");
    for (var i = 0; i < cards.length; i++) {
        cards[i].addEventListener("click", handleCardClick);
    }

    // 绑定刷新按钮事件 - 使用 CEP 方式重新加载整个扩展
    var reloadBtn = document.getElementById("reloadBtn");
    if (reloadBtn) {
        reloadBtn.addEventListener("click", function() {
            writeLogToFile("用户点击刷新按钮", "info");
            console.log("重新加载扩展...");
            reloadExtension();
        });
    }
});

/**
 * 处理工具卡片点击
 */
function handleCardClick(e) {
    var card = e.currentTarget;
    var toolId = card.getAttribute("data-tool");
    var tool = toolRegistry[toolId];

    if (!tool) {
        console.error("未注册的工具: " + toolId);
        return;
    }

    navigateToTool(toolId, tool.htmlFile, tool.jsFile);
}

// 跟踪已加载的脚本，用于清理
var loadedScripts = [];

/**
 * 动态创建 script 标签加载 JS 文件
 * innerHTML 注入的 <script> 不会被浏览器执行，
 * 必须通过 DOM API 动态创建才能触发加载。
 * 注意：路径需要 encodeURI 处理中文等特殊字符。
 * 添加缓存清除参数确保加载最新版本。
 */
function loadScript(src, callback) {
    // 清理之前加载的脚本
    loadedScripts.forEach(function(oldScript) {
        if (oldScript && oldScript.parentNode) {
            oldScript.parentNode.removeChild(oldScript);
        }
    });
    loadedScripts = [];
    
    var script = document.createElement("script");
    // 添加缓存清除参数
    var cacheBuster = "?_=" + new Date().getTime();
    script.src = encodeURI(src) + cacheBuster;
    script.onload = function() {
        loadedScripts.push(script);
        if (callback) callback();
    };
    script.onerror = function() {
        console.error("加载脚本失败: " + src);
        if (callback) callback();
    };
    document.head.appendChild(script);
}

/**
 * 导航到指定工具页面
 * 使用 cep.fs.readFile 读取本地 HTML 片段，
 * 然后动态创建 script 标签加载对应的 JS 逻辑。
 */
function navigateToTool(toolId, htmlFile, jsFile) {
    console.log("[DEBUG] 导航到工具: " + toolId);
    spaState.currentTool = toolId;

    // 隐藏主页
    spaState.homeEl.classList.add("hidden");

    // 使用 CEP fs API 读取本地 HTML 文件（显式指定 UTF-8 编码）
    var extPath = csInterface.getSystemPath(SystemPath.EXTENSION);
    // 移除htmlFile中的查询参数以获取实际文件路径
    var htmlFileClean = htmlFile.split("?")[0];
    var filePath = extPath + "\\" + htmlFileClean;

    console.log("[DEBUG] 读取HTML文件: " + filePath);
    
    var result = window.cep.fs.readFile(filePath, window.cep.encoding.UTF8);
    if (result.err === 0) {
        // 清空之前的内容
        spaState.spaEl.innerHTML = "";
        
        // 注入 HTML 片段
        spaState.spaEl.innerHTML = result.data;
        spaState.spaEl.classList.remove("hidden");

        // 动态加载对应的 JS 逻辑文件
        if (jsFile) {
            var jsUrl = extPath.replace(/\\/g, "/") + "/" + jsFile;
            console.log("[DEBUG] 加载JS文件: " + jsUrl);
            loadScript(jsUrl, function() {
                console.log("[DEBUG] JS文件加载完成: " + jsUrl);
                // 脚本加载完成后触发自定义事件，通知工具页面初始化
                // 注意：事件必须冒泡到 document，所以用 bubbles: true
                var evt = new CustomEvent("tool-page-loaded", {
                    detail: { toolId: toolId },
                    bubbles: true
                });
                spaState.spaEl.dispatchEvent(evt);
            });
        }
    } else {
        console.error("加载工具页面失败: " + filePath + ", err=" + result.err);
        navigateToHome();
    }
}

/**
 * 返回神奇妙妙工具主页
 */
function navigateToHome() {
    spaState.currentTool = null;

    // 更彻底地清理 SPA 容器
    spaState.spaEl.innerHTML = "";
    spaState.spaEl.classList.add("hidden");
    
    // 清理之前加载的脚本
    loadedScripts.forEach(function(oldScript) {
        if (oldScript && oldScript.parentNode) {
            oldScript.parentNode.removeChild(oldScript);
        }
    });
    loadedScripts = [];
    
    // 清理可能残留的事件监听器（通过克隆清空）
    var newSpaEl = spaState.spaEl.cloneNode(false);
    spaState.spaEl.parentNode.replaceChild(newSpaEl, spaState.spaEl);
    spaState.spaEl = newSpaEl;

    // 显示主页
    spaState.homeEl.classList.remove("hidden");
}
