(async () => {
  const api = window.widgetApi;
  const $ = (id) => document.getElementById(id);
  let data = await api.get();
  let active = null;
  let generation = 0;
  let nectarlinkManualStatus = false;
  let mobileSyncManualStatus = false;

  for (const p of data.presets) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.label;
    $("soundSet").append(o);
  }

  const personaPresets = Array.isArray(data.personaPresets) ? data.personaPresets : [];
  const builtinPrompts = new Set(personaPresets.map((p) => String(p.prompt || "").trim()));
  const personaPresetButtons = [];
  let customPresetBtn = null;
  const presetBox = $("persona-presets");
  if (presetBox && personaPresets.length) {
    for (const preset of personaPresets) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "persona-chip";
      btn.textContent = preset.label;
      btn.dataset.presetId = preset.id;
      btn.onclick = () => {
        const nextPrompt = preset.prompt || "";
        const el = $("aiPersonaPrompt");
        const curText = String((el ? el.value : data.settings.aiPersonaPrompt) || "").trim();
        const patch = { aiPersonaPrompt: nextPrompt };
        if (curText && !builtinPrompts.has(curText)) {
          patch.aiCustomPersonaBackup = curText;
        }
        if (el) el.value = nextPrompt;
        save(
          patch,
          nextPrompt ? `已应用「${preset.label}」预设` : "已恢复默认傲娇猫娘人设"
        );
      };
      presetBox.append(btn);
      personaPresetButtons.push({ btn, prompt: preset.prompt || "" });
    }
    customPresetBtn = document.createElement("button");
    customPresetBtn.type = "button";
    customPresetBtn.className = "persona-chip persona-chip--custom";
    customPresetBtn.textContent = "我的自定义";
    customPresetBtn.dataset.presetId = "custom";
    customPresetBtn.onclick = () => {
      const backup = String(data.settings.aiCustomPersonaBackup || "").trim();
      const el = $("aiPersonaPrompt");
      if (!backup) {
        if (el) el.focus();
        $("saved").textContent = "在下方写入你的人设，就会自动存入「我的自定义」槽位";
        return;
      }
      if (el) el.value = backup;
      save({ aiPersonaPrompt: backup }, "已切回「我的自定义」人设");
    };
    presetBox.append(customPresetBtn);
  }

  const keys = [
    "petName",
    "hostWindowOnly",
    "easterEggs",
    "awayPatrolOn",
    "awayPatrolReturnMode",
    "idleRotationOn",
    "idleFrequency",
    "idleBroadcastMode",
    "workRotationOn",
    "taskNoticeOn",
    "taskNoticeBackgroundOnly",
    "nectarlinkEnabled",
    "nectarlinkAgentName",
    "phonePushAlarm",
    "phonePushAlarmAlways",
    "phonePushTask",
    "phonePushQuotaRefreshed",
    "phonePushQuotaLow",
    "phonePushAwayOnly",
    "mobileSyncOn",
    "mobileSyncDir",
    "aiEnabled",
    "aiProvider",
    "aiModel",
    "aiApiKey",
    "aiEndpoint",
    "aiAutoFallback",
    "aiPersonaPrompt",
    "aiProactiveOn",
    "aiScreenMetaOn",
    "aiMemoryOn",
    "aiQuickChatHotkey",
    "aiCooldownMinutes",
    "aiDailyMaxCalls",
    "scale",
    "alwaysOnTop",
    "snap",
    "reducedMotion",
    "clickThrough",
    "bubbleOn",
    "showThirdPartyQuota",
    "turnCostOn",
    "turnCostDurationMs",
    "sound",
    "actionAudio",
    "soundSet",
    "volume",
    "manualQuota",
    "manualPercent",
    "manualWeeklyPercent",
    "manualArgonPercent",
  ];
  const original = {
    ...Object.fromEntries(keys.map((key) => [key, data.settings[key]])),
    aiCustomPersonaBackup: data.settings.aiCustomPersonaBackup ?? "",
  };
  let pending = Promise.resolve();

  function save(partial, message = "已保存") {
    pending = pending.then(async () => {
      try {
        data = await api.save(partial);
        stop();
        render();
        $("saved").textContent = message;
      } catch {
        $("saved").textContent = "保存失败，请重试";
      }
    });
    return pending;
  }

  function render() {
    const q = data.quotaWindows || {};
    const labels = {
      ready: "后台额度已读取",
      querying: "正在后台读取额度",
      "waiting-host": "等待宿主连接，将自动重试",
      "unsupported-or-initializing": "宿主初始化中或接口不兼容，将自动重试",
      "quota-unavailable": "宿主未返回额度",
      "query-failed": "额度查询失败，将自动重试",
    };
    const fmt = (v) => (typeof v === "number" ? Math.round(v) + "%" : "—");
    const has3p = typeof q.thirdParty5h === "number" || typeof q.thirdPartyWeekly === "number";
    const thirdPartyPart = has3p
      ? ` · Claude/GPT ${typeof q.thirdParty5h === "number" ? `${fmt(q.thirdParty5h)}/` : ""}${fmt(q.thirdPartyWeekly)}`
      : "";
    const summary =
      q.status === "ready"
        ? ` · Gemini ${fmt(q.fiveHour)}/${fmt(q.weekly)}${q.argonSeparate || typeof q.argonWeekly === "number" ? ` · Argon ${fmt(q.argonWeekly)}` : ""}${thirdPartyPart}`
        : "";
    $("quota-status").textContent =
      (labels[q.status] || "等待后台额度") + summary + (q.stale ? " · 旧值待更新" : "");

    for (const key of keys) {
      const el = $(key);
      if (!el) continue;
      if (document.activeElement !== el) {
        if (el.type === "checkbox") el.checked = Boolean(data.settings[key]);
        else el.value = key === "volume" ? Math.round(data.settings.volume * 100) : data.settings[key] ?? "";
      }
    }
    const curPersona = String(data.settings.aiPersonaPrompt || "").trim();
    const curBackup = String(data.settings.aiCustomPersonaBackup || "").trim();
    for (const item of personaPresetButtons) {
      const matched = curPersona === item.prompt.trim();
      item.btn.classList.toggle("is-active", matched);
      item.btn.setAttribute("aria-pressed", String(matched));
    }
    if (customPresetBtn) {
      const isCustomActive = Boolean(curPersona) && !builtinPrompts.has(curPersona);
      customPresetBtn.classList.toggle("is-active", isCustomActive);
      customPresetBtn.classList.toggle("is-empty", !curBackup);
      customPresetBtn.setAttribute("aria-pressed", String(isCustomActive));
      customPresetBtn.title = curBackup
        ? "一键切回你手写的自定义人设"
        : "手写人设后会自动保存在此槽位";
    }

    const aiStats = data.aiState?.stats || { callsUsed: 0, dailyMax: data.settings.aiDailyMaxCalls || 40 };
    if (document.activeElement !== $("ai-test")) {
      $("ai-status-text").textContent = data.settings.aiEnabled
        ? `已启用 (${data.settings.aiProvider}) · 今日 ${aiStats.callsUsed}/${aiStats.dailyMax} 次`
        : "未启用 · 0 API 消耗";
    }
    if ($("nectarlink-status") && document.activeElement !== $("nectarlink-check") && document.activeElement !== $("nectarlink-test") && !nectarlinkManualStatus) {
      $("nectarlink-status").textContent = data.settings.nectarlinkEnabled
        ? `已启用 · Agent：${data.settings.nectarlinkAgentName || "star-cat"}（点击右侧可测试）`
        : "未启用 · 仅按需连接本机 127.0.0.1";
    }
    if ($("mobile-sync-status") && !mobileSyncManualStatus) {
      const ms = data.mobileSync || {};
      if (!data.settings.mobileSyncOn) {
        $("mobile-sync-status").textContent = "跨端同步未启用；请在 NectarLink Synced Folders 绑定独立干净目录，切勿指向桌宠配置目录。";
      } else if (!ms.validDir) {
        $("mobile-sync-status").textContent = ms.error || "请先选择有效的独立同步目录（不能是桌宠配置目录）";
      } else {
        const mergedText = ms.lastMergedAt ? `已合并 ${ms.processedCount || 0} 条外出记录` : "等待手机外出日记";
        $("mobile-sync-status").textContent = `已就绪 · ${ms.watching ? "目录监听中" : "已暂停"} · ${mergedText}`;
      }
    }

    $("scale-value").textContent = data.settings.scale + " px";
    $("volume-value").textContent = Math.round(data.settings.volume * 100) + "%";
    $("source").textContent =
      (data.source.online ? "已找到 " + data.source.files + " 份日志" : "未检测到会话日志") + " · 本机只读";
    $("audio-note").textContent = data.settings.sound ? "已启用" : "已静音";
    const hk = data.hotkeys?.quickChat;
    if ($("hotkey-status")) {
      $("hotkey-status").textContent = !hk?.accelerator
        ? "热键已关闭"
        : hk.registered
          ? `热键可用 (${hk.accelerator.replace("CommandOrControl", "Ctrl")})`
          : `热键被占用 (${hk.accelerator.replace("CommandOrControl", "Ctrl")})，可换一个`;
    }
    if ($("alarm-drawer") && !$("alarm-drawer").hidden && Array.isArray(data.alarms)) {
      renderAlarmList(data.alarms);
    }
    if ($("ai-log-drawer") && !$("ai-log-drawer").hidden) {
      refreshAiLogDrawer();
    }
  }

  function stop() {
    generation++;
    active?.pause();
    active = null;
  }

  for (const key of keys) {
    const el = $(key);
    if (!el) continue;
    el.addEventListener(el.type === "range" ? "input" : "change", () => {
      if (el.type === "checkbox") {
        el.dataset.jelly = el.checked ? "on" : "off";
        clearTimeout(el._jellyTimer);
        el._jellyTimer = setTimeout(() => {
          delete el.dataset.jelly;
        }, 440);
      }
      const v =
        el.type === "checkbox"
          ? el.checked
          : el.type === "range" || el.type === "number" || key === "turnCostDurationMs"
            ? el.value === ""
              ? null
              : Number(el.value)
            : el.value;
      if (key === "aiPersonaPrompt") {
        const trimmed = String(v || "").trim();
        const patch = { aiPersonaPrompt: v };
        if (trimmed && !builtinPrompts.has(trimmed)) {
          patch.aiCustomPersonaBackup = trimmed;
        }
        save(patch);
        return;
      }
      save({ [key]: key === "volume" ? v / 100 : v });
    });
  }

  $("nectarlink-check").onclick = async () => {
    const statusEl = $("nectarlink-status");
    const btn = $("nectarlink-check");
    nectarlinkManualStatus = true;
    statusEl.textContent = "正在检测本机 NectarLink 网关…";
    btn.disabled = true;
    try {
      const res = await api.nectarlinkStatus();
      statusEl.textContent = res?.message || (res?.ok ? "已连通" : "检测未通过");
    } catch (e) {
      statusEl.textContent = "检测异常：" + (e.message || e);
    } finally {
      btn.disabled = false;
    }
  };

  $("nectarlink-test").onclick = async () => {
    const statusEl = $("nectarlink-status");
    const btn = $("nectarlink-test");
    nectarlinkManualStatus = true;
    statusEl.textContent = "正在向手机发送测试提醒…";
    btn.disabled = true;
    try {
      const res = await api.nectarlinkTest();
      statusEl.textContent = res?.message || (res?.ok ? "测试提醒已发送" : "发送失败");
    } catch (e) {
      statusEl.textContent = "发送异常：" + (e.message || e);
    } finally {
      btn.disabled = false;
    }
  };

  $("mobile-sync-pick").onclick = async () => {
    const statusEl = $("mobile-sync-status");
    const btn = $("mobile-sync-pick");
    btn.disabled = true;
    try {
      const res = await api.mobileSyncPickDir();
      if (res?.canceled) return;
      mobileSyncManualStatus = true;
      if (res?.ok && res.dir) {
        if ($("mobileSyncDir")) $("mobileSyncDir").value = res.dir;
        statusEl.textContent = `已选定隔离同步目录：${res.dir}`;
        $("saved").textContent = "已更新跨端同步目录";
      } else {
        statusEl.textContent = res?.error || "目录校验未通过";
      }
    } catch (e) {
      mobileSyncManualStatus = true;
      statusEl.textContent = "选择目录异常：" + (e.message || e);
    } finally {
      btn.disabled = false;
    }
  };

  $("mobile-sync-now").onclick = async () => {
    const statusEl = $("mobile-sync-status");
    const btn = $("mobile-sync-now");
    mobileSyncManualStatus = true;
    statusEl.textContent = "正在导出脱敏快照并扫描手机外出日记…";
    btn.disabled = true;
    try {
      const res = await api.mobileSyncScan();
      if (!res?.ok) {
        statusEl.textContent = res?.error || "同步未成功";
      } else if (res.mergedEvents > 0) {
        statusEl.textContent = `同步完成：已导出快照，新合并 ${res.mergedEvents} 条外出记录${res.hasNewMemory ? "（已触发归来问候）" : ""}`;
      } else {
        statusEl.textContent = "同步完成：已导出脱敏快照，暂无新的手机外出日记";
      }
    } catch (e) {
      statusEl.textContent = "同步异常：" + (e.message || e);
    } finally {
      btn.disabled = false;
    }
  };

  $("ai-test").onclick = async () => {
    $("ai-status-text").textContent = "正在检测模型连通性…";
    $("ai-test").disabled = true;
    try {
      const res = await api.aiTest();
      if (res?.ok && res.reply) {
        const tag = res.reply.fallbackFrom ? ` (${res.reply.model} · 已顺延)` : "";
        $("ai-status-text").textContent = "连通成功" + tag + "：" + res.reply.text;
      } else {
        $("ai-status-text").textContent = "测试未通过：" + (res?.error || "未知错误");
      }
    } catch (e) {
      $("ai-status-text").textContent = "测试异常：" + (e.message || e);
    } finally {
      $("ai-test").disabled = false;
    }
  };

  let memSnapshot = null;
  let memDraftPrefs = [];

  function renderMemoryDrawer(snap) {
    memSnapshot = snap;
    if (!snap) return;
    const p = snap.profile || {};
    $("mem-callMe").value = p.callMe || "";
    $("mem-aboutMe").value = p.aboutMe || "";
    $("mem-boundaries").value = p.boundaries || "";
    memDraftPrefs = Array.isArray(p.preferences) ? [...p.preferences] : [];
    renderPrefChips();

    const autoEl = $("mem-auto-list");
    autoEl.textContent = "";
    const items = [];
    for (const n of snap.careNotes || []) {
      items.push({ tag: "备注", text: n.text, category: "note", id: n.key });
    }
    for (const t of snap.recentTopics || []) {
      items.push({ tag: "近期任务", text: t.text, category: "topic", id: t.text });
    }
    for (const h of snap.appHabits || []) {
      items.push({ tag: "常去应用", text: `${h.app} (${h.kind} · ${h.count} 次)`, category: "habit", id: h.id });
    }
    if (snap.lateNightDays > 0) {
      items.push({ tag: "作息", text: `累计深夜熬夜 ${snap.lateNightDays} 晚`, category: "lateNight", id: "lateNight" });
    }
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "mem-empty";
      empty.textContent = "暂无自动采集的短期记录。";
      autoEl.append(empty);
      return;
    }
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "mem-auto-row";
      const label = document.createElement("span");
      const badge = document.createElement("small");
      badge.textContent = `[${item.tag}]`;
      label.append(badge, document.createTextNode(item.text));
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      del.setAttribute("aria-label", `删除${item.tag}`);
      del.onclick = async () => {
        del.disabled = true;
        try {
          const res = await api.aiMemoryDeleteItem({ category: item.category, id: item.id });
          if (res?.snapshot) renderMemoryDrawer(res.snapshot);
          $("mem-status").textContent = "已删除该条记录";
        } catch {
          $("mem-status").textContent = "删除失败，请重试";
          del.disabled = false;
        }
      };
      row.append(label, del);
      autoEl.append(row);
    }
  }

  function renderPrefChips() {
    const list = $("mem-prefs-list");
    list.textContent = "";
    if (!memDraftPrefs.length) {
      const empty = document.createElement("span");
      empty.className = "mem-empty";
      empty.textContent = "暂无喜好标签";
      list.append(empty);
      return;
    }
    for (const pref of memDraftPrefs) {
      const chip = document.createElement("span");
      chip.className = "mem-chip";
      chip.append(document.createTextNode(pref));
      const rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "×";
      rm.setAttribute("aria-label", `移除 ${pref}`);
      rm.onclick = () => {
        memDraftPrefs = memDraftPrefs.filter((x) => x !== pref);
        renderPrefChips();
      };
      chip.append(rm);
      list.append(chip);
    }
  }

  async function refreshMemoryDrawer() {
    try {
      const snap = await api.aiMemoryGet();
      renderMemoryDrawer(snap);
    } catch {
      $("mem-status").textContent = "读取陪伴记忆失败";
    }
  }

  $("ai-memory-toggle").onclick = async () => {
    const drawer = $("ai-memory-drawer");
    const willOpen = drawer.hidden;
    drawer.hidden = !willOpen;
    $("ai-memory-toggle").textContent = willOpen ? "收起陪伴记忆" : "管理陪伴记忆";
    if (willOpen) {
      $("mem-status").textContent = "";
      await refreshMemoryDrawer();
    }
  };

  function addDraftPref() {
    const input = $("mem-pref-input");
    const val = input.value.trim().slice(0, 24);
    if (!val) return;
    if (memDraftPrefs.length >= 6) {
      $("mem-status").textContent = "最多保留 6 条喜好标签";
      return;
    }
    if (!memDraftPrefs.includes(val)) {
      memDraftPrefs.push(val);
      renderPrefChips();
    }
    input.value = "";
  }

  $("mem-pref-add").onclick = addDraftPref;
  $("mem-pref-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addDraftPref();
    }
  });

  $("mem-profile-save").onclick = async () => {
    $("mem-profile-save").disabled = true;
    try {
      const snap = await api.aiMemoryUpdate({
        callMe: $("mem-callMe").value,
        aboutMe: $("mem-aboutMe").value,
        boundaries: $("mem-boundaries").value,
        preferences: memDraftPrefs,
      });
      renderMemoryDrawer(snap);
      $("mem-status").textContent = "长期画像已保存";
    } catch {
      $("mem-status").textContent = "保存画像失败";
    } finally {
      $("mem-profile-save").disabled = false;
    }
  };

  function renderAlarmList(alarms = []) {
    const listEl = $("alarm-list");
    if (!listEl) return;
    listEl.textContent = "";
    if (!alarms.length) {
      const empty = document.createElement("p");
      empty.className = "mem-empty";
      empty.textContent = "暂无活跃闹钟，可直接按热键说“20分钟后提醒我喝水”或点上方按钮新建。";
      listEl.append(empty);
      return;
    }
    for (const a of alarms) {
      const row = document.createElement("div");
      row.className = "mem-auto-row";
      const label = document.createElement("span");
      const badge = document.createElement("small");
      badge.textContent = `[${a.timeLabel}${a.repeat === "daily" ? " · 每天" : ""}]`;
      label.append(badge, document.createTextNode(a.label));
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "×";
      del.setAttribute("aria-label", `删除闹钟 ${a.label}`);
      del.onclick = async () => {
        del.disabled = true;
        try {
          const res = await api.alarmRemove(a.id);
          renderAlarmList(res?.alarms || []);
          $("alarm-status").textContent = "已删除该闹钟";
        } catch {
          $("alarm-status").textContent = "删除失败，请重试";
          del.disabled = false;
        }
      };
      row.append(label, del);
      listEl.append(row);
    }
  }

  $("alarm-toggle").onclick = async () => {
    const drawer = $("alarm-drawer");
    const willOpen = drawer.hidden;
    drawer.hidden = !willOpen;
    $("alarm-toggle").textContent = willOpen ? "收起本地闹钟" : "管理本地闹钟";
    if (willOpen) {
      $("alarm-status").textContent = "";
      try {
        const list = await api.alarmList();
        renderAlarmList(list || []);
      } catch {
        $("alarm-status").textContent = "读取闹钟失败";
      }
    }
  };

  for (const btn of document.querySelectorAll("[data-alarm-quick]")) {
    btn.addEventListener("click", async () => {
      const mins = Number(btn.getAttribute("data-alarm-quick")) || 15;
      const customLabel = $("alarm-label-input").value.trim() || `${mins} 分钟提醒`;
      btn.disabled = true;
      try {
        const res = await api.alarmAdd({ delayMinutes: mins, label: customLabel });
        if (res?.ok) {
          $("alarm-label-input").value = "";
          renderAlarmList(res.alarms || []);
          $("alarm-status").textContent = `已添加 ${res.alarm.timeLabel}「${res.alarm.label}」`;
        } else {
          $("alarm-status").textContent = res?.error || "添加失败";
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  $("alarm-add-btn").onclick = async () => {
    const timeVal = $("alarm-time-input").value;
    const label = $("alarm-label-input").value.trim() || "定好的提醒";
    if (!timeVal || !/^\d{2}:\d{2}$/.test(timeVal)) {
      $("alarm-status").textContent = "请先选择提醒时刻，或点击上方快捷按钮";
      return;
    }
    const [hh, mm] = timeVal.split(":").map(Number);
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    if (target.getTime() <= Date.now() + 1000) target.setDate(target.getDate() + 1);
    $("alarm-add-btn").disabled = true;
    try {
      const res = await api.alarmAdd({ fireAt: target.getTime(), label });
      if (res?.ok) {
        $("alarm-label-input").value = "";
        renderAlarmList(res.alarms || []);
        $("alarm-status").textContent = `已添加 ${res.alarm.timeLabel}「${res.alarm.label}」`;
      } else {
        $("alarm-status").textContent = res?.error || "添加失败";
      }
    } finally {
      $("alarm-add-btn").disabled = false;
    }
  };

  const TRIGGER_LABELS = {
    manual: "手动对话",
    "task-complete": "任务完成",
    "task-error": "任务报错",
    "quota-low": "低额提醒",
    "quota-milestone": "猫粮播报",
    "quota-refreshed": "额度刷新",
    "away-nudge": "切回问候",
    "late-night-care": "熬夜关怀",
    "work-break-care": "久坐提醒",
    "app-switch-tease": "切窗感应",
    "idle-activity": "轻实况播报",
    "phone-homecoming": "手机归来",
  };

  function formatLogTime(ts) {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${mm}-${dd} ${hh}:${mi}`;
  }

  function renderAiLogDrawer(logData) {
    const listEl = $("ai-log-list");
    const summaryEl = $("ai-log-summary");
    if (!listEl || !summaryEl) return;
    const okCount = Number(logData?.todaySuccess) || 0;
    const failCount = Number(logData?.todayFailed) || 0;
    summaryEl.textContent = `今日成功 ${okCount} 次 · 失败 ${failCount} 次（失败不扣额度）`;
    listEl.textContent = "";
    const entries = Array.isArray(logData?.entries) ? logData.entries : [];
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "mem-empty";
      empty.textContent = "暂无调用记录；每次 AI 请求（成功或失败）都会在这里显示来源与模型。";
      listEl.append(empty);
      return;
    }
    for (const item of entries) {
      const row = document.createElement("div");
      row.className = "ai-log-row";
      const main = document.createElement("span");
      main.className = "ai-log-row__main";
      const timeTag = document.createElement("small");
      timeTag.textContent = `[${formatLogTime(item.at)}]`;
      const src = TRIGGER_LABELS[item.trigger] || item.trigger || "未知";
      const modelTxt = item.model ? ` · ${item.model}` : "";
      const errTxt = !item.ok && item.error ? ` · ${item.error}` : "";
      main.append(timeTag, document.createTextNode(`${src}${modelTxt}${errTxt}`));
      main.title = `${formatLogTime(item.at)} ${src}${modelTxt}${errTxt}`;
      const badge = document.createElement("span");
      badge.className = `ai-log-tag ${item.ok ? "ai-log-tag--ok" : "ai-log-tag--fail"}`;
      badge.textContent = item.ok ? "成功计次" : "失败未扣";
      row.append(main, badge);
      listEl.append(row);
    }
  }

  async function refreshAiLogDrawer() {
    try {
      const logData = await api.aiLogGet(40);
      renderAiLogDrawer(logData);
    } catch {
      if ($("ai-log-summary")) $("ai-log-summary").textContent = "读取调用记录失败";
    }
  }

  $("ai-log-toggle").onclick = async () => {
    const drawer = $("ai-log-drawer");
    const willOpen = drawer.hidden;
    drawer.hidden = !willOpen;
    $("ai-log-toggle").textContent = willOpen ? "收起调用记录" : "今日调用记录";
    if (willOpen) await refreshAiLogDrawer();
  };

  $("ai-budget-reset").onclick = async () => {
    $("ai-budget-reset").disabled = true;
    try {
      const res = await api.aiBudgetReset();
      if (res?.log) renderAiLogDrawer(res.log);
      $("saved").textContent = "已重置今日 AI 计数与模型冷却";
    } catch {
      $("saved").textContent = "重置失败，请重试";
    } finally {
      $("ai-budget-reset").disabled = false;
    }
  };

  $("ai-memory-clear").onclick = async () => {
    $("ai-memory-clear").disabled = true;
    try {
      await api.aiMemoryClear();
      $("saved").textContent = "已清空本地陪伴记忆";
      if (!$("ai-memory-drawer").hidden) await refreshMemoryDrawer();
    } catch {
      $("saved").textContent = "清空失败，请重试";
    } finally {
      $("ai-memory-clear").disabled = false;
    }
  };

  $("preview-reaction").onclick = () => api.command("preview-reaction");
  $("undo").onclick = () => save(original, "已恢复到打开设置时");
  $("dock-left").onclick = () => api.command("dock-left");
  $("dock-right").onclick = () => api.command("dock-right");
  $("reset").onclick = () => api.command("reset");
  $("quota-refresh").onclick = () => api.command("quota-refresh");
  $("refresh").onclick = () => api.command("refresh");
  $("audition").onclick = async () => {
    stop();
    if (!data.settings.sound || !data.settings.volume) {
      $("audio-note").textContent = "请先启用音效并提高音量";
      return;
    }
    const token = generation;
    const first = await api.audio("press");
    if (!first || token !== generation) return;
    active = new Audio(first.url);
    active.volume = first.effectiveVolume;
    active.onended = async () => {
      const p = await api.audio("release");
      if (p && token === generation) {
        active = new Audio(p.url);
        active.volume = p.effectiveVolume;
        active.play().catch(() => {});
      }
    };
    active.play().catch(() => ($("audio-note").textContent = "播放未成功"));
  };

  api.subscribe((next) => {
    if (
      next.settings.sound !== data.settings.sound ||
      next.settings.volume !== data.settings.volume ||
      next.settings.soundSet !== data.settings.soundSet
    ) {
      stop();
    }
    data = next;
    render();
  });
  window.addEventListener("beforeunload", stop);
  render();
})();
