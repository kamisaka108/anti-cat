;(function (root) {
  const TOOL_CATEGORY_RULES = [
    { kind: "edit", match: ["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content", "apply_patch"] },
    { kind: "command", match: ["run_command", "manage_task", "command_status", "send_command_input", "webview_browser", "browser"] },
    { kind: "search", match: ["search_web", "read_url_content", "grep_search", "find_by_name", "list_dir", "list_resources", "search_marketplace"] },
    { kind: "read", match: ["read_file", "view_file", "view_file_outline", "view_code_item", "list_plugin_accounts"] },
    { kind: "delegate", match: ["invoke_subagent", "send_message", "ask_question", "notify_user", "swarm", "run_workflow"] },
  ];

  const WORK_KIND_ACTIONS = {
    edit: ["写代码", "工作状态-忙碌点按", "轻快记录"],
    command: ["工作状态-忙碌点按", "写代码", "工作状态-思考冒泡"],
    search: ["工作状态-原地踱步张望", "工作状态-思考冒泡", "工作状态-清点归档"],
    read: ["工作状态-清点归档", "工作状态-思考冒泡", "写代码"],
    delegate: ["轻快记录", "星星精灵现世", "工作状态-思考冒泡"],
    compact: ["原地重力下蹲压缩", "工作状态-清点归档"],
    think: ["工作状态-思考冒泡", "写代码", "深度思考碎碎念", "工作状态-清点归档", "工作状态-原地踱步张望"],
  };

  const WORK_KIND_LINE_POOLS = {
    compact: "workCompact",
    delegate: "workDelegate",
    search: "workSearch",
    edit: "workEdit",
  };

  function workKindLinePool(workKind) {
    return WORK_KIND_LINE_POOLS[workKind] || "thinking";
  }

  const WORK_ROTATE_MIN_MS = 11000;
  const WORK_ROTATE_MAX_MS = 19000;

  function extractToolNames(toolCalls) {
    if (!Array.isArray(toolCalls)) return [];
    const names = [];
    for (const call of toolCalls) {
      if (!call || typeof call !== "object") continue;
      const raw = call.name || call.toolName || call.function?.name;
      if (typeof raw === "string" && raw.trim()) {
        names.push(raw.trim());
      }
    }
    return names;
  }

  function classifyWorkKind(toolNames) {
    if (!Array.isArray(toolNames) || toolNames.length === 0) return "think";
    const lowered = toolNames.map((n) => n.toLowerCase());
    for (const rule of TOOL_CATEGORY_RULES) {
      if (lowered.some((name) => rule.match.some((m) => name.includes(m)))) {
        return rule.kind;
      }
    }
    return "command";
  }

  function isWaitingForUserTool(toolNames) {
    if (!Array.isArray(toolNames)) return false;
    return toolNames.some((n) => {
      const low = String(n).toLowerCase();
      return low.includes("ask_question") || low.includes("notify_user") || low.includes("request_user");
    });
  }

  function nextWorkRotationDelay(random = Math.random) {
    const raw = random();
    const r = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0.5;
    return Math.round(WORK_ROTATE_MIN_MS + (WORK_ROTATE_MAX_MS - WORK_ROTATE_MIN_MS) * r);
  }

  function pickWorkAction(actionsById, workKind = "think", excludeId = null, random = Math.random) {
    const preferred = WORK_KIND_ACTIONS[workKind] || WORK_KIND_ACTIONS.think;
    const fallbackAll = ["写代码", "工作状态-思考冒泡", "工作状态-忙碌点按", "工作状态-原地踱步张望", "工作状态-清点归档", "轻快记录"];
    const validPreferred = preferred.filter((id) => !actionsById || actionsById[id]);
    const pool = validPreferred.length ? validPreferred : fallbackAll.filter((id) => !actionsById || actionsById[id]);
    if (!pool.length) return "写代码";
    const candidates = excludeId && pool.length > 1 ? pool.filter((id) => id !== excludeId) : pool;
    if (!excludeId) return candidates[0];
    return candidates[Math.floor(random() * candidates.length) % candidates.length];
  }

  const api = {
    TOOL_CATEGORY_RULES,
    WORK_KIND_ACTIONS,
    WORK_KIND_LINE_POOLS,
    WORK_ROTATE_MIN_MS,
    WORK_ROTATE_MAX_MS,
    extractToolNames,
    classifyWorkKind,
    isWaitingForUserTool,
    workKindLinePool,
    nextWorkRotationDelay,
    pickWorkAction,
  };

  root.StarWorkActivity = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof window === "object" ? window : globalThis);
