(() => {
  "use strict";

  const apiBase = new URL("./api/", window.location.href);
  const forceDemo = new URLSearchParams(window.location.search).has("demo") ||
    window.location.protocol === "file:";
  const THEME_KEY = "esurfing-webui-theme";

  const mockConfig = {
    enabled: true,
    log_lv: 4,
    accounts: [{
      username: "校园网账号",
      password: "",
      channel: "windows",
      mark: "",
      time_windows: [],
      reauth_days: 1,
      reauth_time: "04:30"
    }]
  };

  const mockStatus = {
    version: "2.4.0-r1",
    service: { running: true, state: "online", pid: 2188 },
    network: { online: true, wan_ip: "10.20.218.76", gateway: "10.20.195.1" },
    session: {
      authenticated: true,
      started_at: new Date(Date.now() - 9.4 * 3600 * 1000).toISOString(),
      next_reauth_at: nextDailyAt("04:30")
    },
    auth_server: "14.146.227.141:7001",
    accounts: mockConfig.accounts
  };

  const mockLogs = [
    { time: "14:55:29", level: "info", message: "已连接至互联网" },
    { time: "14:55:24", level: "info", message: "已认证登录" },
    { time: "14:55:24", level: "info", message: "配置 1 未设置异常，当前认证通道 Windows" },
    { time: "14:55:23", level: "info", message: "选择认证服务器 14.146.227.141:7001，连接耗时 8 ms" },
    { time: "14:55:21", level: "warn", message: "需要认证，开始刷新会话" }
  ];

  const state = {
    apiOnline: false,
    demo: forceDemo,
    status: forceDemo ? structuredClone(mockStatus) : null,
    config: forceDemo ? structuredClone(mockConfig) : null,
    logs: forceDemo ? structuredClone(mockLogs) : [],
    currentView: "dashboard",
    refreshTimer: null
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  function nextDailyAt(time) {
    const [hour, minute] = String(time || "04:30").split(":").map(Number);
    const date = new Date();
    date.setDate(date.getDate() + 1);
    date.setHours(hour, minute, 0, 0);
    return date.toISOString();
  }

  function normalizeConfig(config) {
    const next = config && typeof config === "object" ? structuredClone(config) : {};
    next.accounts = Array.isArray(next.accounts) ? next.accounts : [];
    for (const account of next.accounts) {
      account.reauth_days = Number(account.reauth_days) || 0;
      account.reauth_time = account.reauth_time || "";
      account.time_windows = Array.isArray(account.time_windows) ? account.time_windows : [];
    }
    return next;
  }

  function normalizeStatus(status) {
    const next = status && typeof status === "object" ? status : {};
    next.service = next.service || {};
    next.network = next.network || {};
    next.session = next.session || {};
    next.accounts = Array.isArray(next.accounts) ? next.accounts : [];
    return next;
  }

  function normalizeLogs(logs) {
    if (typeof logs === "string") {
      return logs.split(/\r?\n/).filter(Boolean).map((line) => {
        const time = line.match(/\b(\d{2}:\d{2}:\d{2})\b/)?.[1] || "--:--:--";
        const level = /\b(ERROR|失败|断线)\b/i.test(line) ? "error" :
          /\b(WARN|警告|拒绝)\b/i.test(line) ? "warn" : "info";
        return { time, level, message: redact(line) };
      });
    }
    if (!Array.isArray(logs)) return [];
    return logs.map((entry) => {
      if (typeof entry === "string") {
        return { time: "--:--:--", level: "info", message: redact(entry) };
      }
      return {
        time: entry.time || entry.timestamp || "--:--:--",
        level: String(entry.level || "info").toLowerCase(),
        message: redact(entry.message || entry.msg || "")
      };
    });
  }

  function redact(value) {
    return String(value || "").replace(/\b\d{7,}\b/g, "<redacted>");
  }

  async function request(path, options = {}, timeout = 5000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(new URL(path, apiBase), {
        ...options,
        headers: {
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers || {})
        },
        signal: controller.signal,
        cache: "no-store"
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = response.headers.get("content-type") || "";
      return type.includes("application/json") ? response.json() : response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadRemoteData() {
    const [statusResult, configResult, logsResult] = await Promise.allSettled([
      request("status"),
      request("config"),
      request("logs?limit=100")
    ]);

    const succeeded = [statusResult, configResult, logsResult].filter((item) => item.status === "fulfilled").length;
    if (succeeded === 0) throw new Error("管理 API 未连接");

    state.apiOnline = true;
    state.demo = false;
    if (statusResult.status === "fulfilled") state.status = normalizeStatus(statusResult.value);
    if (configResult.status === "fulfilled") state.config = normalizeConfig(configResult.value);
    if (logsResult.status === "fulfilled") state.logs = normalizeLogs(logsResult.value);
  }

  function useDemoData(reason) {
    state.apiOnline = false;
    state.demo = true;
    if (!state.status) state.status = normalizeStatus(structuredClone(mockStatus));
    if (!state.config) state.config = normalizeConfig(structuredClone(mockConfig));
    if (!state.logs.length) state.logs = normalizeLogs(structuredClone(mockLogs));
    state.status.service = state.status.service || {};
    state.status.service.api_message = reason;
  }

  function formatDuration(seconds) {
    const value = Math.max(0, Math.floor(Number(seconds) || 0));
    const days = Math.floor(value / 86400);
    const hours = Math.floor((value % 86400) / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    if (days) return `${days}天 ${hours}小时`;
    if (hours) return `${hours}小时 ${minutes}分`;
    return `${minutes}分钟`;
  }

  function timeUntil(iso, fallbackText = "--") {
    if (!iso) return fallbackText;
    const value = new Date(iso).getTime();
    if (!Number.isFinite(value)) return fallbackText;
    const diff = value - Date.now();
    if (diff <= 0) return "即将执行";
    const hours = Math.floor(diff / 3600000);
    const minutes = Math.max(1, Math.floor((diff % 3600000) / 60000));
    if (hours >= 24) return `${Math.floor(hours / 24)}天 ${hours % 24}小时`;
    return `${hours}小时 ${minutes}分`;
  }

  function formatDate(value) {
    if (!value) return "--";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(date);
  }

  function channelLabel(value) {
    const labels = {
      1: "Windows", 2: "Linux", 3: "Android", 4: "iOS", 5: "macOS",
      windows: "Windows", linux: "Linux", android: "Android", ios: "iOS", macos: "macOS"
    };
    return labels[value] || String(value || "--");
  }

  function scheduleLabel(account) {
    const days = Number(account?.reauth_days) || 0;
    const time = account?.reauth_time || "";
    if ((days === 1 || days === 2) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return `${days === 1 ? "每天" : "每两天"} ${time}`;
    }
    return "默认 47h50m";
  }

  function currentAccount() {
    return state.config?.accounts?.[0] || state.status?.accounts?.[0] || null;
  }

  function setApiBadge(online, text) {
    const badge = $("#api-badge");
    badge.classList.toggle("online", online);
    badge.classList.toggle("offline", !online);
    $("#api-badge-text").textContent = text;
  }

  function renderDashboard() {
    const status = state.status || {};
    const service = status.service || {};
    const network = status.network || {};
    const session = status.session || {};
    const account = currentAccount();
    const running = Boolean(service.running);
    const online = Boolean(network.online) && running;
    const needsAuth = !online && running;

    setApiBadge(state.apiOnline, state.apiOnline ? (running ? "实时连接" : "服务已停止") : "演示模式");
    $("#connection-title").textContent = online ? "校园网已连接" : needsAuth ? "等待认证" : "认证未运行";
    $("#connection-detail").textContent = online
      ? `会话正常，已持续 ${formatDuration(session.uptime_seconds || ((Date.now() - Date.parse(session.started_at || 0)) / 1000))}`
      : needsAuth
        ? "认证进程正在运行，但尚未取得互联网访问。"
        : "控制页面仍在运行，可随时启动认证程序。";
    $("#status-hero").classList.toggle("online", online);
    $("#status-hero").classList.toggle("offline", !online);
    $("#page-summary").textContent = online
      ? "认证会话运行正常，所有管理功能可用。"
      : running
        ? "认证服务正在尝试恢复连接。"
        : "认证服务当前停止，Web 控制台保持可用。";

    $("#metric-process").textContent = running ? "运行中" : "已停止";
    $("#metric-process-note").textContent = service.pid ? `PID ${service.pid}` : state.demo ? "示例进程" : "无进程";
    $("#metric-uptime").textContent = online
      ? formatDuration(session.uptime_seconds || ((Date.now() - Date.parse(session.started_at || 0)) / 1000))
      : "--";
    $("#metric-reauth").textContent = online
      ? timeUntil(session.next_reauth_at, scheduleLabel(account))
      : "--";
    $("#metric-reauth-note").textContent = scheduleLabel(account);
    $("#metric-channel").textContent = channelLabel(account?.channel);
    $("#metric-account").textContent = account?.username || "未配置账号";
    $("#primary-action").textContent = running ? "重启认证" : "启动认证";
    $("#primary-action").dataset.action = running ? "restart" : "start";

    $("#detail-ip").textContent = network.wan_ip || network.ip || "--";
    $("#detail-gateway").textContent = network.gateway || "--";
    $("#detail-login-time").textContent = formatDate(session.started_at || session.login_time);
    $("#detail-server").textContent = status.auth_server || session.auth_server || "--";
    $("#version-label").textContent = `v${status.version || "2.4.0-r1"}`;
    $("#last-updated").textContent = `更新于 ${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`;

    renderEvents();
    renderAccounts();
    renderSchedule();
    renderLogs();
  }

  function renderEvents() {
    const container = $("#event-list");
    const entries = state.logs.slice(-5).reverse();
    if (!entries.length) {
      container.innerHTML = `<div class="empty-state">暂无运行事件</div>`;
      return;
    }
    container.replaceChildren(...entries.map((entry) => {
      const row = document.createElement("div");
      row.className = "event-row";
      row.innerHTML = `<span class="event-time"></span><span class="event-message"></span><span class="event-level"></span>`;
      $(".event-time", row).textContent = entry.time;
      $(".event-message", row).textContent = entry.message;
      $(".event-level", row).textContent = entry.level.toUpperCase();
      $(".event-level", row).classList.add(entry.level);
      return row;
    }));
  }

  function renderAccounts() {
    const body = $("#account-table");
    const accounts = state.config?.accounts || state.status?.accounts || [];
    if (!accounts.length) {
      body.innerHTML = `<tr><td colspan="5" class="empty-cell">尚未配置认证账号</td></tr>`;
      return;
    }
    body.replaceChildren(...accounts.map((account, index) => {
      const row = document.createElement("tr");
      row.innerHTML = `<td></td><td></td><td></td><td></td><td><button class="button ghost" type="button">编辑</button></td>`;
      const cells = $$("td", row);
      cells[0].textContent = account.username || "(未填写)";
      cells[1].textContent = channelLabel(account.channel);
      cells[2].textContent = account.mark || "(自动)";
      cells[3].textContent = scheduleLabel(account);
      $("button", cells[4]).addEventListener("click", () => openAccountModal(index));
      return row;
    }));
  }

  function renderSchedule() {
    const days = Number(currentAccount()?.reauth_days) || 0;
    $$(".schedule-panel").forEach((panel) => {
      panel.classList.toggle("active", Number(panel.dataset.mode) === days);
    });
    const account = currentAccount();
    if (account?.reauth_time) {
      $("#daily-time").value = account.reauth_time;
      $("#two-days-time").value = account.reauth_time;
    }
  }

  function renderLogs() {
    const text = state.logs.length
      ? state.logs.map((entry) => `[${entry.time}] [${entry.level.toUpperCase()}] ${redact(entry.message)}`).join("\n")
      : "暂无日志。若认证程序尚未运行，控制页面仍可正常使用。";
    $("#log-view").textContent = text;
    $("#log-view").scrollTop = $("#log-view").scrollHeight;
  }

  function showToast(message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.role = "status";
    toast.textContent = message;
    $("#toast-region").append(toast);
    setTimeout(() => toast.remove(), 3600);
  }

  async function performAction(action) {
    const labels = { start: "正在启动认证", stop: "正在停止认证", restart: "正在重新认证" };
    showToast(labels[action] || "正在执行操作");
    if (state.demo) {
      if (action === "stop") {
        state.status.service.running = false;
        state.status.network.online = false;
      } else {
        state.status.service.running = true;
        state.status.network.online = true;
        state.status.session.started_at = new Date().toISOString();
      }
      state.logs.push({ time: new Date().toLocaleTimeString("zh-CN", { hour12: false }), level: "info", message: `模拟操作：${labels[action]}` });
      renderDashboard();
      showToast("操作已应用（演示模式）");
      return;
    }
    try {
      await request("action", { method: "POST", body: JSON.stringify({ action }) });
      showToast("操作已提交");
      await refresh(false);
    } catch (error) {
      showToast(`操作失败：${error.message}`);
    }
  }

  async function saveConfig() {
    if (state.demo) {
      showToast("配置已保存（演示模式）");
      renderDashboard();
      return;
    }
    try {
      await request("config", { method: "POST", body: JSON.stringify(state.config) });
      showToast("配置已保存并应用");
      await refresh(false);
    } catch (error) {
      showToast(`保存失败：${error.message}`);
      throw error;
    }
  }

  function openAccountModal(index = null) {
    const modal = $("#account-modal");
    const account = index === null
      ? { username: "", password: "", channel: "windows", mark: "", reauth_days: 0, reauth_time: "" }
      : state.config.accounts[index];
    $("#account-index").value = index === null ? "" : String(index);
    $("#account-modal-title").textContent = index === null ? "添加认证账号" : "编辑认证账号";
    $("#account-username").value = account.username || "";
    $("#account-password").value = account.password || "";
    $("#account-channel").value = String(account.channel || "windows");
    $("#account-mark").value = account.mark || "";
    $("#account-reauth-days").value = String(Number(account.reauth_days) || 0);
    $("#account-reauth-time").value = account.reauth_time || "";
    updateModalReauth();
    modal.showModal();
    $("#account-username").focus();
  }

  function updateModalReauth() {
    const enabled = $("#account-reauth-days").value !== "0";
    $("#account-reauth-time").disabled = !enabled;
    if (!enabled) $("#account-reauth-time").value = "";
  }

  function closeModal() {
    $("#account-modal").close();
  }

  async function handleAccountSubmit(event) {
    event.preventDefault();
    const indexValue = $("#account-index").value;
    const index = indexValue === "" ? null : Number(indexValue);
    let reauthDays = Number($("#account-reauth-days").value) || 0;
    let reauthTime = $("#account-reauth-time").value || "";
    if (reauthDays !== 0 && !reauthTime) {
      reauthDays = 0;
      reauthTime = "";
      showToast("未选择固定时间，已回退到默认 47h50m");
    }
    if (reauthDays === 0) reauthTime = "";
    const account = {
      username: $("#account-username").value.trim(),
      password: $("#account-password").value,
      channel: $("#account-channel").value,
      mark: $("#account-mark").value.trim(),
      time_windows: index === null ? [] : (state.config.accounts[index].time_windows || []),
      reauth_days: reauthDays,
      reauth_time: reauthTime
    };
    if (index === null) state.config.accounts.push(account);
    else state.config.accounts[index] = account;
    closeModal();
    try {
      await saveConfig();
      renderDashboard();
      showToast("账号配置已保存");
    } catch {
      // saveConfig 已显示错误。
    }
  }

  async function saveSchedule(mode) {
    const account = currentAccount();
    if (!account) {
      showToast("请先添加认证账号");
      switchView("accounts");
      return;
    }
    account.reauth_days = mode;
    account.reauth_time = mode === 0 ? "" :
      mode === 1 ? $("#daily-time").value : $("#two-days-time").value;
    if (mode !== 0 && !account.reauth_time) {
      account.reauth_days = 0;
      showToast("未选择时间，已回退到默认 47h50m");
    }
    if (!state.config.accounts.length) state.config.accounts = [account];
    else state.config.accounts[0] = account;
    await saveConfig();
    renderDashboard();
  }

  function switchView(name) {
    state.currentView = name;
    $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
    $$(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${name}`));
    window.history.replaceState(null, "", `#${name}`);
  }

  async function refresh(showErrors = true) {
    if (!state.demo) {
      try {
        await loadRemoteData();
      } catch (error) {
        useDemoData(error.message);
      }
    }
    renderDashboard();
    if (showErrors && state.demo) {
      $("#page-summary").textContent = "管理 API 未连接，当前显示可交互的演示数据。";
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
  }

  function toggleTheme() {
    const current = document.documentElement.dataset.theme ||
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
  }

  function bindEvents() {
    $$(".nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
    $$("[data-view-link]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.viewLink)));
    $$("[data-action]").forEach((button) => button.addEventListener("click", () => performAction(button.dataset.action)));
    $$("[data-schedule-mode]").forEach((button) => button.addEventListener("click", () => saveSchedule(Number(button.dataset.scheduleMode))));
    $("#theme-toggle").addEventListener("click", toggleTheme);
    $("#add-account").addEventListener("click", () => openAccountModal());
    $("#account-reauth-days").addEventListener("change", updateModalReauth);
    $("#account-form").addEventListener("submit", handleAccountSubmit);
    $$("[data-close-modal]").forEach((button) => button.addEventListener("click", closeModal));
    $("#refresh-logs").addEventListener("click", () => refresh());
  }

  async function init() {
    initTheme();
    bindEvents();
    const hash = window.location.hash.replace("#", "");
    switchView(["dashboard", "accounts", "schedule", "logs"].includes(hash) ? hash : "dashboard");
    await refresh();
    state.refreshTimer = setInterval(() => refresh(false), 10000);
  }

  init();
})();
