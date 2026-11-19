(async () => {
  const api = window.widgetApi;
  const $ = (id) => document.getElementById(id);
  let data = await api.get();
  let active = null;
  let generation = 0;

  for (const p of data.presets) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.label;
    $("soundSet").append(o);
  }

  const keys = [
    "hostWindowOnly",
    "easterEggs",
    "awayPatrolOn",
    "awayPatrolReturnMode",
    "idleRotationOn",
    "idleFrequency",
    "workRotationOn",
    "taskNoticeOn",
    "taskNoticeBackgroundOnly",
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
  const original = Object.fromEntries(keys.map((key) => [key, data.settings[key]]));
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
    const summary =
      q.status === "ready"
        ? ` · H2 ${fmt(q.fiveHour)}/${fmt(q.weekly)}${q.argonSeparate || typeof q.argonWeekly === "number" ? ` · Argon ${fmt(q.argonWeekly)}` : ""}`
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

    const aiStats = data.aiState?.stats || { callsUsed: 0, dailyMax: data.settings.aiDailyMaxCalls || 40 };
    if (document.activeElement !== $("ai-test")) {
      $("ai-status-text").textContent = data.settings.aiEnabled
        ? `已启用 (${data.settings.aiProvider}) · 今日 ${aiStats.callsUsed}/${aiStats.dailyMax} 次`
        : "未启用 · 0 API 消耗";
    }

    $("scale-value").textContent = data.settings.scale + " px";
    $("volume-value").textContent = Math.round(data.settings.volume * 100) + "%";
    $("source").textContent =
      (data.source.online ? "已找到 " + data.source.files + " 份日志" : "未检测到会话日志") + " · 本机只读";
    $("audio-note").textContent = data.settings.sound ? "已启用" : "已静音";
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
      const v =
        el.type === "checkbox"
          ? el.checked
          : el.type === "range" || el.type === "number" || key === "turnCostDurationMs"
            ? el.value === ""
              ? null
              : Number(el.value)
            : el.value;
      save({ [key]: key === "volume" ? v / 100 : v });
    });
  }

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

  $("ai-memory-clear").onclick = async () => {
    $("ai-memory-clear").disabled = true;
    try {
      await api.aiMemoryClear();
      $("saved").textContent = "已清空本地陪伴记忆";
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
