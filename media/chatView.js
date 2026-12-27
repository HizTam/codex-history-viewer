// Webview script. Communicates with the extension via postMessage.
(function () {
  const vscode = acquireVsCodeApi();
  const localization = globalThis.CHVLocaleBridge?.connect("chat", vscode);
  if (!localization) { vscode.postMessage({ type: "localizationLoadFailed" }); return; }

  const toolbarEl = document.getElementById("toolbar");
  const scrollRootEl = document.getElementById("scrollRoot");
  const metaEl = document.getElementById("meta");
  const annotationEl = document.getElementById("annotation");
  const timelineEl = document.getElementById("timeline");
  const resumeActionEl = document.getElementById("resumeAction");
  const btnResumeInCodex = document.getElementById("btnResumeInCodex");
  const btnResumeMenu = document.getElementById("btnResumeMenu");
  const btnPinToggle = document.getElementById("btnPinToggle");
  const btnTabMode = document.getElementById("btnTabMode");
  const btnCustomTitle = document.getElementById("btnCustomTitle");
  const btnMarkdown = document.getElementById("btnMarkdown");
  const btnCopyResume = document.getElementById("btnCopyResume");
  const btnToggleDetails = document.getElementById("btnToggleDetails");
  const btnPathMode = document.getElementById("btnPathMode");
  const btnScrollTop = document.getElementById("btnScrollTop");
  const btnScrollBottom = document.getElementById("btnScrollBottom");
  const btnPageSearch = document.getElementById("btnPageSearch");
  const btnPerformanceMode = document.getElementById("btnPerformanceMode");
  const btnAutoRefresh = document.getElementById("btnAutoRefresh");
  const btnBranchMap = document.getElementById("btnBranchMap");
  const btnClaudeOwner = document.getElementById("btnClaudeOwner");
  const btnAgentRuns = document.getElementById("btnAgentRuns");
  const btnReload = document.getElementById("btnReload");
  const rolloutNoticeEl = document.getElementById("rolloutNotice");
  const rolloutNoticeTextEl = document.getElementById("rolloutNoticeText");
  const btnSwitchRollout = document.getElementById("btnSwitchRollout");
  let rolloutNoticeToken = "";
  let rolloutSwitchPending = false;
  const pageSearchBarEl = document.getElementById("pageSearchBar");
  const pageSearchResizeHandleEl = document.getElementById("pageSearchResizeHandle");
  const pageSearchTitleEl = document.getElementById("pageSearchTitle");
  const pageSearchRoleFiltersEl = document.getElementById("pageSearchRoleFilters");
  const pageSearchInputEl = document.getElementById("pageSearchInput");
  const pageSearchCountEl = document.getElementById("pageSearchCount");
  const pageSearchSuggestionsEl = document.getElementById("pageSearchSuggestions");
  const pageSearchResultsEl = document.getElementById("pageSearchResults");
  const btnPageSearchPrev = document.getElementById("btnPageSearchPrev");
  const btnPageSearchNext = document.getElementById("btnPageSearchNext");
  const btnPageSearchClose = document.getElementById("btnPageSearchClose");
  const branchOverlayRootEl = document.getElementById("branchOverlayRoot");
  const agentRunsOverlayRootEl = document.getElementById("agentRunsOverlayRoot");
  const toolbarContentKeyByElement = new WeakMap();
  let pageSearchRoleFiltersPresentationKey = "";
  let sessionMetadataPresentationKey = "";
  let sessionAnnotationPresentationKey = "";
  const mermaidPaneRootEl = document.getElementById("mermaidPaneRoot");

  const md = createMarkdownRenderer();
  const markdownTableSourceByElement = new WeakMap();
  const CODE_COMMENT_DIRECTIVE_PREFIX = "::code-comment{";
  const MAX_CODE_COMMENT_DIRECTIVES_PER_MESSAGE = 50;
  const MAX_CODE_COMMENT_DIRECTIVE_LENGTH = 20000;
  const MAX_CODE_COMMENT_FILE_LENGTH = 4096;
  const MAX_CODE_COMMENT_TITLE_LENGTH = 512;
  const MAX_CODE_COMMENT_BODY_LENGTH = 20000;
  const MAX_CROSS_SESSION_MESSAGE_CHARS = 64000;
  const MAX_SHIKI_DIFF_CHARACTERS = 200000;
  const PATCH_GROUP_FILE_PREVIEW_COUNT = 3;
  const MAX_PAGE_SEARCH_HISTORY_CANDIDATES = 20;
  const MAX_BRANCH_OVERLAY_CARDS = 200;
  const MAX_BRANCH_CONTROL_CHOICES = 20;
  const MAX_BRANCH_CONTROL_OCCURRENCES = 20;
  const MAX_AGENT_RUN_NODES = 500;
  const MAX_AGENT_RUN_DEPTH = 64;
  const MAX_AGENT_RUN_CHILDREN = 200;
  const DIAGRAM_PAN_THRESHOLD_PX = 5;
  const BRANCH_CHOICE_PREVIEW_DELAY_MS = 220;
  const BRANCH_CHOICE_PREVIEW_CLOSE_DELAY_MS = 180;
  const CODE_COMMENT_ATTRIBUTE_KEYS = new Set(["file", "title", "body", "start", "end", "priority"]);
  const COPY_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10 1.5H6A1.5 1.5 0 0 0 4.5 3H3.75A1.75 1.75 0 0 0 2 4.75v8.5C2 14.216 2.784 15 3.75 15h8.5c.966 0 1.75-.784 1.75-1.75v-8.5C14 3.784 13.216 3 12.25 3H11.5A1.5 1.5 0 0 0 10 1.5Zm-4 1H10a.5.5 0 0 1 .5.5V3H5.5V3a.5.5 0 0 1 .5-.5ZM3.75 4h8.5a.75.75 0 0 1 .75.75v8.5a.75.75 0 0 1-.75.75h-8.5a.75.75 0 0 1-.75-.75v-8.5A.75.75 0 0 1 3.75 4Z"/></svg>';
  const REVEAL_FILE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M1.75 2.5h4.1c.2 0 .39.08.53.22L7.66 4h4.59A1.75 1.75 0 0 1 14 5.75v.75h-1.5v-.75a.25.25 0 0 0-.25-.25H7.35a.75.75 0 0 1-.53-.22L5.54 4H1.75a.25.25 0 0 0-.25.25v7.5c0 .1.06.19.15.23L3.4 7.62A1.75 1.75 0 0 1 5.02 6.5h8.23a1.25 1.25 0 0 1 1.16 1.72l-1.9 4.75A1.75 1.75 0 0 1 10.89 14H1.75A1.75 1.75 0 0 1 0 12.25v-8A1.75 1.75 0 0 1 1.75 2.5Zm3.27 5.5a.25.25 0 0 0-.23.16L3.05 12.5h7.84a.25.25 0 0 0 .23-.16L12.86 8H5.02Z"/></svg>';
  const FILE_HISTORY_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6a6 6 0 1 1 0 4M2 2v4h4M8 4.5V8l2.5 1.5"/></svg>';
  const RELOAD_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2.25a5.75 5.75 0 1 0 5.75 5.75.75.75 0 0 0-1.5 0A4.25 4.25 0 1 1 8 3.75h2.06l-.8.8a.75.75 0 0 0 1.06 1.06l2.08-2.08a.75.75 0 0 0 0-1.06L10.32.39A.75.75 0 0 0 9.26 1.45l.8.8H8Z"/></svg>';
  const SCROLL_TOP_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.25 2h9.5a.75.75 0 0 1 0 1.5h-9.5a.75.75 0 0 1 0-1.5Zm4.22 2.47a.75.75 0 0 1 1.06 0l3.25 3.25a.75.75 0 1 1-1.06 1.06L8.75 6.81V13a.75.75 0 0 1-1.5 0V6.81L5.28 8.78a.75.75 0 1 1-1.06-1.06l3.25-3.25Z"/></svg>';
  const SCROLL_BOTTOM_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.25 12.5h9.5a.75.75 0 0 1 0 1.5h-9.5a.75.75 0 0 1 0-1.5Zm4-9.5a.75.75 0 0 1 1.5 0v6.19l1.97-1.97a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L4.22 8.28a.75.75 0 1 1 1.06-1.06l1.97 1.97V3Z"/></svg>';
  const NAV_UP_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 3.2a.75.75 0 0 1 .53.22l4.1 4.1a.75.75 0 1 1-1.06 1.06L8 4.99 4.43 8.58a.75.75 0 1 1-1.06-1.06l4.1-4.1A.75.75 0 0 1 8 3.2Z"/></svg>';
  const NAV_DOWN_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 12.8a.75.75 0 0 1-.53-.22l-4.1-4.1a.75.75 0 0 1 1.06-1.06L8 11.01l3.57-3.59a.75.75 0 0 1 1.06 1.06l-4.1 4.1A.75.75 0 0 1 8 12.8Z"/></svg>';
  const NAV_LEFT_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M9.53 3.22a.75.75 0 0 1 0 1.06L5.81 8l3.72 3.72a.75.75 0 1 1-1.06 1.06l-4.25-4.25a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0Z"/></svg>';
  const NAV_RIGHT_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.47 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L10.19 8 6.47 4.28a.75.75 0 0 1 0-1.06Z"/></svg>';
  const CARD_EXPAND_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.75 2h3a.75.75 0 0 1 0 1.5H5.56l2.22 2.22a.75.75 0 1 1-1.06 1.06L4.5 4.56v1.19a.75.75 0 0 1-1.5 0v-3A.75.75 0 0 1 3.75 2Zm5.5 0h3a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0V4.56L9.28 6.78a.75.75 0 1 1-1.06-1.06l2.22-2.22H9.25a.75.75 0 0 1 0-1.5ZM7.78 10.28 5.56 12.5h1.19a.75.75 0 0 1 0 1.5h-3A.75.75 0 0 1 3 13.25v-3a.75.75 0 0 1 1.5 0v1.19l2.22-2.22a.75.75 0 1 1 1.06 1.06Zm1.44 0a.75.75 0 0 1 1.06-1.06l2.22 2.22v-1.19a.75.75 0 0 1 1.5 0v3a.75.75 0 0 1-.75.75h-3a.75.75 0 0 1 0-1.5h1.19l-2.22-2.22Z"/></svg>';
  const OPEN_RIGHT_PANE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.25 1.5a.75.75 0 0 1 .75.75v11.5a.75.75 0 0 1-1.5 0V2.25a.75.75 0 0 1 .75-.75ZM6.28 3.97a.75.75 0 0 1 0 1.06L4.06 7.25h6.19a.75.75 0 0 1 0 1.5H4.06l2.22 2.22a.75.75 0 1 1-1.06 1.06l-3.5-3.5a.75.75 0 0 1 0-1.06l3.5-3.5a.75.75 0 0 1 1.06 0Z"/></svg>';
  const COLOR_MODE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 12.5v-11a5.5 5.5 0 0 1 0 11Z"/></svg>';
  const CARD_RESTORE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.75 2a.75.75 0 0 1 .75.75v3A.75.75 0 0 1 6.75 6h-3a.75.75 0 0 1 0-1.5h1.19L2.72 2.28a.75.75 0 1 1 1.06-1.06L6 3.44V2.75A.75.75 0 0 1 6.75 2Zm2.5 0a.75.75 0 0 1 .75.75v.69l2.22-2.22a.75.75 0 1 1 1.06 1.06L11.06 4.5h1.19a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75v-3A.75.75 0 0 1 9.25 2ZM3.75 10h3a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0v-.69l-2.22 2.22a.75.75 0 1 1-1.06-1.06L4.94 12H3.75a.75.75 0 0 1 0-1.5Zm5.5 0h3a.75.75 0 0 1 0 1.5h-1.19l2.22 2.22a.75.75 0 1 1-1.06 1.06L10 12.56v.69a.75.75 0 0 1-1.5 0v-3a.75.75 0 0 1 .75-.75Z"/></svg>';
  const RESUME_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5.5 2.5a.75.75 0 0 1 .75.75v2.53A5.25 5.25 0 1 1 2.75 8a.75.75 0 0 1 1.5 0 3.75 3.75 0 1 0 2-3.31v2.06a.75.75 0 0 1-1.28.53L2.7 5.03a.75.75 0 0 1 0-1.06l2.27-2.25a.75.75 0 0 1 .53-.22Z"/></svg>';
  const TERMINAL_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 2h10.5C14.216 2 15 2.784 15 3.75v8.5A1.75 1.75 0 0 1 13.25 14H2.75A1.75 1.75 0 0 1 1 12.25v-8.5C1 2.784 1.784 2 2.75 2Zm0 1A.75.75 0 0 0 2 3.75v8.5c0 .414.336.75.75.75h10.5a.75.75 0 0 0 .75-.75v-8.5a.75.75 0 0 0-.75-.75H2.75Zm1.47 2.22a.75.75 0 0 1 1.06 0l2 2a.75.75 0 0 1 0 1.06l-2 2a.75.75 0 1 1-1.06-1.06L5.69 7.75 4.22 6.28a.75.75 0 0 1 0-1.06ZM8.75 10h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1 0-1.5Z"/></svg>';
  const PIN_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5.25 1.5a.75.75 0 0 0-.53 1.28L5.94 4v2.38L3.72 8.6a.75.75 0 0 0 .53 1.28h3v4.37a.75.75 0 0 0 1.5 0V9.88h3a.75.75 0 0 0 .53-1.28L10.06 6.38V4l1.22-1.22a.75.75 0 0 0-.53-1.28h-5.5Z"/></svg>';
  const BOOKMARK_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.25 2A1.25 1.25 0 0 1 5.5.75h5A1.25 1.25 0 0 1 11.75 2v11.8a.75.75 0 0 1-1.14.64L8 12.86l-2.61 1.58a.75.75 0 0 1-1.14-.64V2Zm1.5.25v10.22l1.86-1.13a.75.75 0 0 1 .78 0l1.86 1.13V2.25h-4.5Z"/></svg>';
  const TAG_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 2.75C2 2.34 2.34 2 2.75 2h4.69c.2 0 .39.08.53.22l5.81 5.81a1.75 1.75 0 0 1 0 2.47l-3.28 3.28a1.75 1.75 0 0 1-2.47 0L2.22 7.97A.75.75 0 0 1 2 7.44V2.75Zm1.5.75v3.63l5.59 5.59a.25.25 0 0 0 .35 0l3.28-3.28a.25.25 0 0 0 0-.35L7.13 3.5H3.5Zm2.25 1a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z"/></svg>';
  const NOTE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.75 1.5h6.94c.2 0 .39.08.53.22l2.06 2.06c.14.14.22.33.22.53v8.94A1.25 1.25 0 0 1 12.25 14.5h-8.5a1.25 1.25 0 0 1-1.25-1.25V2.75A1.25 1.25 0 0 1 3.75 1.5ZM4 3v10h8V5H9.75A.75.75 0 0 1 9 4.25V3H4Zm1.75 4h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5Zm0 3h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5Z"/></svg>';
  const CUSTOM_TITLE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M11.56 1.56a1.9 1.9 0 0 1 2.68 2.68l-7.4 7.4a2.25 2.25 0 0 1-1.01.57l-2.24.56a.75.75 0 0 1-.91-.91l.56-2.24c.1-.4.3-.74.57-1.01l7.4-7.4Zm1.62 1.06a.4.4 0 0 0-.56 0l-1.04 1.04 1.62 1.62 1.04-1.04a.4.4 0 0 0 0-.56l-1.06-1.06ZM10.52 4.72 4.31 10.93a.75.75 0 0 0-.19.34l-.3 1.2 1.2-.3a.75.75 0 0 0 .34-.19l6.21-6.21-1.05-1.05Z"/></svg>';
  const MARKDOWN_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.25 2h9.5A1.75 1.75 0 0 1 14.5 3.75v8.5A1.75 1.75 0 0 1 12.75 14h-9.5A1.75 1.75 0 0 1 1.5 12.25v-8.5A1.75 1.75 0 0 1 3.25 2Zm0 1.5a.25.25 0 0 0-.25.25v8.5c0 .14.11.25.25.25h9.5a.25.25 0 0 0 .25-.25v-8.5a.25.25 0 0 0-.25-.25h-9.5Zm1.5 1.75h1.5l1.25 1.88 1.25-1.88h1.5v5.5H9V7.55L7.5 9.75 6 7.55v3.2H4.75v-5.5Zm6.5 3h1.25l-1.88 2.5-1.87-2.5h1.25V5.25h1.25v3Z"/></svg>';
  const SEARCH_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.75 2a4.75 4.75 0 1 1 0 9.5 4.75 4.75 0 0 1 0-9.5Zm0 1.5a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Zm4.9 6.83 2.13 2.14a.75.75 0 1 1-1.06 1.06l-2.14-2.13a.75.75 0 1 1 1.07-1.07Z"/></svg>';
  const BRANCH_MAP_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><g fill="none"><circle cx="4" cy="2.75" r="1.5"/><circle cx="12" cy="2.75" r="1.5"/><circle cx="8" cy="13.25" r="1.5"/><path d="M4 4.25V7.5a1.75 1.75 0 0 0 1.75 1.75H8M12 4.25V7.5a1.75 1.75 0 0 1-1.75 1.75H8M8 9.25v2.5"/></g></svg>';
  const AGENT_RUNS_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><g fill="none"><circle cx="5" cy="3" r="1.5"/><circle cx="11.5" cy="8" r="1.5"/><circle cx="11.5" cy="13" r="1.5"/><path d="M5 4.5v5A3.5 3.5 0 0 0 8.5 13H10M5 7.9h3A3.5 3.5 0 0 1 11.5 8"/></g></svg>';
  const CODEX_SOURCE_ICON_SVG =
    '<svg class="agentRunsSourceIcon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle class="agentRunsSourceIconDisc" cx="8" cy="8" r="7"/><path class="agentRunsSourceIconGlyph" d="M10.2 4.9C9.6 4.4 8.9 4.1 8.1 4.1C6.1 4.1 4.5 5.8 4.5 7.8C4.5 9.8 6.1 11.5 8.1 11.5C8.9 11.5 9.6 11.2 10.2 10.7" stroke-width="1.5"/></svg>';
  const CLAUDE_SOURCE_ICON_SVG =
    '<svg class="agentRunsSourceIcon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle class="agentRunsSourceIconDisc" cx="8" cy="8" r="7"/><path class="agentRunsSourceIconGlyph" d="M5.2 10.7L7.8 5.1L10.8 10.7M6.1 8.8H9.9" stroke-width="1.4"/></svg>';
  const BRANCH_ZOOM_OUT_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 7.25h10.5a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5Z"/></svg>';
  const BRANCH_ZOOM_IN_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M7.25 2.75a.75.75 0 0 1 1.5 0v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5Z"/></svg>';
  const BRANCH_FIT_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 1.5h3a.75.75 0 0 1 0 1.5H3.5v2.25a.75.75 0 0 1-1.5 0v-3a.75.75 0 0 1 .75-.75Zm7.5 0h3a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0V3h-2.25a.75.75 0 0 1 0-1.5ZM2 10.75a.75.75 0 0 1 1.5 0V13h2.25a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75v-3Zm11.25-.75a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-.75.75h-3a.75.75 0 0 1 0-1.5h2.25v-2.25a.75.75 0 0 1 .75-.75Z"/></svg>';
  const BRANCH_CENTER_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.5a.75.75 0 0 1 .75.75v1.02a4.75 4.75 0 0 1 3.98 3.98h1.02a.75.75 0 0 1 0 1.5h-1.02a4.75 4.75 0 0 1-3.98 3.98v1.02a.75.75 0 0 1-1.5 0v-1.02a4.75 4.75 0 0 1-3.98-3.98H2.25a.75.75 0 0 1 0-1.5h1.02a4.75 4.75 0 0 1 3.98-3.98V2.25A.75.75 0 0 1 8 1.5Zm0 3.25a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Zm0 1.75a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z"/></svg>';
  const AUTO_REFRESH_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><g fill="none"><path d="M5.2 2.6A5.2 5.2 0 0 1 13 7"/><path d="M13 7l1.15-1.55M13 7l-1.55-1.15"/><path d="M10.8 13.4A5.2 5.2 0 0 1 3 9"/><path d="M3 9l-1.15 1.55M3 9l1.55 1.15"/><circle cx="8" cy="8" r="2.25"/><path d="M8 6.75v1.45l1.05.65"/></g></svg>';
  const PERFORMANCE_NORMAL_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><g fill="none"><path d="M2.75 10.75a5.25 5.25 0 1 1 10.5 0"/><path d="M8 10.75 10.7 6.9"/><path d="M4.75 10.75h6.5"/></g></svg>';
  const PERFORMANCE_SIMPLIFIED_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><g fill="none"><path d="M2.75 10.75a5.25 5.25 0 1 1 10.5 0"/><path d="M8 10.75 11.6 5.5"/><path d="M6.9 2.95 5.65 6.3h2.3l-1.1 3.05 3.45-4.6H8.1l1.05-1.8"/></g></svg>';
  const CLOSE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 1 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z"/></svg>';
  const SAVE_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.75 2h7.5c.4 0 .78.16 1.06.44l1.25 1.25c.28.28.44.66.44 1.06v7.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm0 1.5a.25.25 0 0 0-.25.25v8.5c0 .14.11.25.25.25h8.5a.25.25 0 0 0 .25-.25V5.06L10.94 3.5H10.5v2.25c0 .414-.336.75-.75.75h-4.5a.75.75 0 0 1-.75-.75V3.5h-.75Zm2.25 0V5h3V3.5H6Zm-.25 5h4.5A1.75 1.75 0 0 1 12 10.25v2.25h-1.5v-2.25a.25.25 0 0 0-.25-.25h-4.5a.25.25 0 0 0-.25.25v2.25H4v-2.25C4 9.284 4.784 8.5 5.75 8.5Z"/></svg>';
  const TRASH_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.25 1.75h3.5c.69 0 1.25.56 1.25 1.25v.5h2.25a.75.75 0 0 1 0 1.5H12.9l-.62 8.05A1.75 1.75 0 0 1 10.54 14H5.46a1.75 1.75 0 0 1-1.74-1.95L3.1 5H2.75a.75.75 0 0 1 0-1.5H5V3c0-.69.56-1.25 1.25-1.25Zm1.25 5a.75.75 0 0 0-1.5 0v5a.75.75 0 0 0 1.5 0v-5Zm2.5 0a.75.75 0 0 0-1.5 0v5a.75.75 0 0 0 1.5 0v-5ZM6.5 3.5h3V3h-3v.5Zm-1 1.5.61 7.94c.01.03.03.06.07.06h5.08c.04 0 .06-.03.07-.06L11.5 5h-6Z"/></svg>';
  const CODE_LINE_NUMBERS_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m4 5 3 3-3 3m5-6 3 3-3 3"/></svg>';
  const PATCH_JUMP_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.75 2h5.5a.75.75 0 0 1 0 1.5h-5.5a.25.25 0 0 0-.25.25v8.5c0 .14.11.25.25.25h8.5a.25.25 0 0 0 .25-.25v-5.5a.75.75 0 0 1 1.5 0v5.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm4.72 1.22a.75.75 0 0 1 .53-.22h4.25a.75.75 0 0 1 .75.75V8a.75.75 0 0 1-1.5 0V5.56L8.78 9.28a.75.75 0 1 1-1.06-1.06l3.72-3.72H9a.75.75 0 0 1-.53-1.28Z"/></svg>';
  const DETAILS_ON_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 3.25c3.53 0 6.25 3.62 6.25 4.75S11.53 12.75 8 12.75 1.75 9.13 1.75 8 4.47 3.25 8 3.25Zm0 1.5c-2.7 0-4.75 2.54-4.75 3.25s2.05 3.25 4.75 3.25 4.75-2.54 4.75-3.25S10.7 4.75 8 4.75Zm0 1a2.25 2.25 0 1 1 0 4.5 2.25 2.25 0 0 1 0-4.5Z"/></svg>';
  const DETAILS_OFF_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.28 1.72a.75.75 0 1 0-1.06 1.06l11 11a.75.75 0 0 0 1.06-1.06l-1.45-1.45A7.74 7.74 0 0 0 14.25 8C14.25 6.87 11.53 3.25 8 3.25c-.97 0-1.88.27-2.72.7L2.28 1.72Zm4.09 4.09a2.25 2.25 0 0 1 3.82 2.43L6.37 5.81Zm2.82 5.94A5.65 5.65 0 0 1 8 12.75C4.47 12.75 1.75 9.13 1.75 8c0-.7 1.07-2.14 2.75-2.86l1.16 1.16a2.25 2.25 0 0 0 3.04 3.04l.49.49Z"/></svg>';
  const PATH_RECORDED_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5Zm0 1.5a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5Zm.75 2.25v2.18l1.47 1.47a.75.75 0 1 1-1.06 1.06L7.47 8.53A.75.75 0 0 1 7.25 8V5.5a.75.75 0 0 1 1.5 0Z"/></svg>';
  const PATH_RELOCATED_ICON_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 3.25h4.4a.75.75 0 0 1 .53.22L9.2 5h4.05c.97 0 1.75.78 1.75 1.75v6A1.75 1.75 0 0 1 13.25 14H2.75A1.75 1.75 0 0 1 1 12.75v-7.5c0-.97.78-1.75 1.75-1.75Zm0 1.5a.25.25 0 0 0-.25.25v7.5c0 .14.11.25.25.25h10.5a.25.25 0 0 0 .25-.25v-6a.25.25 0 0 0-.25-.25H8.58a.75.75 0 0 1-.53-.22L6.83 4.75H2.75Zm2.5 3.5h4.69l-.72-.72a.75.75 0 1 1 1.06-1.06l2 2a.75.75 0 0 1 0 1.06l-2 2a.75.75 0 1 1-1.06-1.06l.72-.72H5.25a.75.75 0 0 1 0-1.5Z"/></svg>';
  const TOOL_ICON_SVGS = Object.freeze({
    agent:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.75a.75.75 0 0 1 .75.75v.84a4.5 4.5 0 0 1 3.91 3.91h.84a.75.75 0 0 1 0 1.5h-.84a4.5 4.5 0 0 1-3.91 3.91v.84a.75.75 0 0 1-1.5 0v-.84a4.5 4.5 0 0 1-3.91-3.91H2.5a.75.75 0 0 1 0-1.5h.84a4.5 4.5 0 0 1 3.91-3.91V2.5A.75.75 0 0 1 8 1.75Zm0 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/></svg>',
    bash:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 2h10.5C14.216 2 15 2.784 15 3.75v8.5c0 .966-.784 1.75-1.75 1.75H2.75A1.75 1.75 0 0 1 1 12.25v-8.5C1 2.784 1.784 2 2.75 2Zm0 1.5a.25.25 0 0 0-.25.25v8.5c0 .14.11.25.25.25h10.5a.25.25 0 0 0 .25-.25v-8.5a.25.25 0 0 0-.25-.25H2.75Zm1.66 2.03a.75.75 0 0 1 1.06 0l1.94 1.94a.75.75 0 0 1 0 1.06l-1.94 1.94a.75.75 0 1 1-1.06-1.06L5.81 8 4.41 6.59a.75.75 0 0 1 0-1.06ZM8 10.25h3a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1 0-1.5Z"/></svg>',
    edit:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M11.56 1.56a1.9 1.9 0 0 1 2.68 2.68l-7.4 7.4a2.25 2.25 0 0 1-1.01.57l-2.24.56a.75.75 0 0 1-.91-.91l.56-2.24c.1-.4.3-.74.57-1.01l7.4-7.4Zm1.62 1.06a.4.4 0 0 0-.56 0l-1.04 1.04 1.62 1.62 1.04-1.04a.4.4 0 0 0 0-.56l-1.06-1.06ZM10.52 4.72 4.31 10.93a.75.75 0 0 0-.19.34l-.3 1.2 1.2-.3a.75.75 0 0 0 .34-.19l6.21-6.21-1.05-1.05Z"/></svg>',
    // Code brackets identify code execution without implying a shell or a browser.
    exec:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5.5 3.94 1.44 8l4.06 4.06 1.06-1.06-3-3 3-3-1.06-1.06Zm5 0L9.44 5l3 3-3 3 1.06 1.06L14.56 8 10.5 3.94ZM8.73 2.5l-2.9 11 1.45.38 2.9-11-1.45-.38Z"/></svg>',
    glob:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 3A1.75 1.75 0 0 0 1 4.75v6.5C1 12.216 1.784 13 2.75 13h5.7a.75.75 0 0 0 0-1.5h-5.7a.25.25 0 0 1-.25-.25v-6.5c0-.14.11-.25.25-.25h3.12l1.5 1.5h1.88a.25.25 0 0 1 .25.25v1.2a.75.75 0 0 0 1.5 0v-1.2A1.75 1.75 0 0 0 9.25 4.5H7.99L6.49 3H2.75Zm9.82 5.6a2.6 2.6 0 1 1-1.84 4.44l-1.7 1.7a.75.75 0 1 1-1.06-1.06l1.7-1.7A2.6 2.6 0 0 1 12.57 8.6Zm0 1.5a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"/></svg>',
    grep:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.75 2a4.75 4.75 0 1 1 0 9.5 4.75 4.75 0 0 1 0-9.5Zm0 1.5a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Zm4.9 6.83 2.13 2.14a.75.75 0 1 1-1.06 1.06l-2.14-2.13a.75.75 0 1 1 1.07-1.07Zm-5.9-4.08h2.8a.75.75 0 0 1 0 1.5h-2.8a.75.75 0 0 1 0-1.5Z"/></svg>',
    imageGeneration:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.75 2h10.5C14.216 2 15 2.784 15 3.75v8.5c0 .966-.784 1.75-1.75 1.75H2.75A1.75 1.75 0 0 1 1 12.25v-8.5C1 2.784 1.784 2 2.75 2Zm0 1.5a.25.25 0 0 0-.25.25v6.12l2.35-2.35a.75.75 0 0 1 1.06 0l1.46 1.46 2.21-2.21a.75.75 0 0 1 1.06 0l2.61 2.61V3.75a.25.25 0 0 0-.25-.25H2.75Zm10.5 9a.25.25 0 0 0 .25-.25v-.75l-3.14-3.14-2.21 2.21a.75.75 0 0 1-1.06 0L5.63 9.11 2.5 12.24v.01c0 .14.11.25.25.25h10.5ZM5.25 4.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z"/></svg>',
    read:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.25 1.75h6.7c.4 0 .78.16 1.06.44l1.8 1.8c.28.28.44.66.44 1.06v7.7c0 .97-.78 1.75-1.75 1.75h-8A1.75 1.75 0 0 1 1.75 12.75v-9c0-.97.78-1.75 1.75-1.75Zm0 1.5a.25.25 0 0 0-.25.25v9c0 .14.11.25.25.25h8a.25.25 0 0 0 .25-.25V5.56L9.69 3.75H3.25Zm1.5 3.5h5.5a.75.75 0 0 1 0 1.5h-5.5a.75.75 0 0 1 0-1.5Zm0 2.5h5.5a.75.75 0 0 1 0 1.5h-5.5a.75.75 0 0 1 0-1.5Z"/></svg>',
    unknown:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.75a3.25 3.25 0 0 1 3.25 3.25c0 1.11-.53 1.88-1.1 2.43-.27.26-.52.45-.72.6-.14.1-.27.2-.36.29-.18.16-.32.34-.32.68v.25a.75.75 0 0 1-1.5 0V9c0-.9.43-1.44.82-1.79.16-.15.34-.28.51-.41.17-.12.33-.24.47-.38.42-.4.7-.82.7-1.42A1.75 1.75 0 0 0 6.25 5a.75.75 0 0 1-1.5 0A3.25 3.25 0 0 1 8 1.75Zm0 11.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"/></svg>',
    // A static clock indicates the operation category, not an in-progress status.
    wait: PATH_RECORDED_ICON_SVG,
    webFetch:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5Zm0 1.5A4.75 4.75 0 0 0 5.15 12h1.28c-.28-.78-.45-1.7-.45-2.7H3.55a4.74 4.74 0 0 0 1.6 2.7H8Zm2.85-1.25h-1.28c.28.78.45 1.7.45 2.7h2.43a4.74 4.74 0 0 0-1.6-2.7Zm-5.7 0a4.74 4.74 0 0 0-1.6 2.7h2.43c0-1 .17-1.92.45-2.7H5.15ZM8 3.37c-.35.52-.68 1.4-.68 2.83h1.36c0-1.43-.33-2.31-.68-2.83Zm2.02 4.33H6c0 1.24.18 2.28.48 3.05h3.04c.3-.77.48-1.81.48-3.05Zm-.77 5.55h1.6a4.76 4.76 0 0 0 1.6-2.7h-2.43c0 .99-.17 1.92-.45 2.7Zm-2.5 0c-.28-.78-.45-1.71-.45-2.7H3.55a4.76 4.76 0 0 0 1.6 2.7h1.6Zm1.25-.62c.35-.52.68-1.4.68-2.83H7.32c0 1.43.33 2.31.68 2.83Z"/></svg>',
    webSearch:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6.75 2a4.75 4.75 0 1 1 0 9.5 4.75 4.75 0 0 1 0-9.5Zm0 1.5a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Zm4.9 6.83 2.13 2.14a.75.75 0 1 1-1.06 1.06l-2.14-2.13a.75.75 0 1 1 1.07-1.07Z"/></svg>',
    write:
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.25 1.75h7.5c.4 0 .78.16 1.06.44l1 1c.28.28.44.66.44 1.06v8.5c0 .97-.78 1.75-1.75 1.75h-8A1.75 1.75 0 0 1 1.75 12.75v-9c0-.97.78-1.75 1.75-1.75Zm0 1.5a.25.25 0 0 0-.25.25v9c0 .14.11.25.25.25h8a.25.25 0 0 0 .25-.25v-8.19l-.81-.81H3.25Zm1.5 1.5h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5Zm3 3.25a.75.75 0 0 1 .75.75v1h1a.75.75 0 0 1 0 1.5h-1v1a.75.75 0 0 1-1.5 0v-1h-1a.75.75 0 0 1 0-1.5h1v-1A.75.75 0 0 1 7.75 8Z"/></svg>',
  });
  const PAGE_SEARCH_ROLE_ORDER = Object.freeze(["user", "assistant", "tool"]);
  const PAGE_SEARCH_ROLE_SET = new Set(PAGE_SEARCH_ROLE_ORDER);
  const PAGE_SEARCH_ROLE_SHORT_LABELS = Object.freeze({
    user: "U",
    assistant: "A",
    tool: "T",
  });
  const PATCH_LANGUAGE_BY_EXTENSION = Object.freeze({
    ".ascx": "html",
    ".aspx": "html",
    ".automount": "systemd",
    ".bas": "vb",
    ".bash": "shellscript",
    ".bat": "bat",
    ".bicep": "bicep",
    ".bicepparam": "bicep",
    ".c": "c",
    ".c++": "cpp",
    ".cc": "cpp",
    ".cjs": "javascript",
    ".cmd": "bat",
    ".cpp": "cpp",
    ".cs": "csharp",
    ".cshtml": "razor",
    ".csl": "kusto",
    ".css": "css",
    ".csx": "csharp",
    ".cts": "typescript",
    ".cxx": "cpp",
    ".ddl": "sql",
    ".device": "systemd",
    ".dml": "sql",
    ".dtx": "latex",
    ".env": "dotenv",
    ".frm": "vb",
    ".fs": "fsharp",
    ".fsi": "fsharp",
    ".fsscript": "fsharp",
    ".fsx": "fsharp",
    ".go": "go",
    ".h": "c",
    ".hcl": "hcl",
    ".hh": "cpp",
    ".hpp": "cpp",
    ".htaccess": "apache",
    ".htm": "html",
    ".html": "html",
    ".hxx": "cpp",
    ".ini": "ini",
    ".ins": "latex",
    ".java": "java",
    ".js": "javascript",
    ".json": "json",
    ".json5": "json",
    ".jsonc": "jsonc",
    ".jsx": "jsx",
    ".kql": "kusto",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".kusto": "kusto",
    ".link": "systemd",
    ".ltx": "latex",
    ".master": "html",
    ".md": "markdown",
    ".mjs": "javascript",
    ".mount": "systemd",
    ".mts": "typescript",
    ".mysql": "sql",
    ".netdev": "systemd",
    ".network": "systemd",
    ".nginx": "nginx",
    ".path": "systemd",
    ".pck": "plsql",
    ".pgsql": "sql",
    ".php": "php",
    ".pkb": "plsql",
    ".pkh": "plsql",
    ".pks": "plsql",
    ".pl": "perl",
    ".plb": "plsql",
    ".plpgsql": "sql",
    ".plsql": "plsql",
    ".pm": "perl",
    ".pod": "perl",
    ".proto": "proto",
    ".ps1": "powershell",
    ".psd1": "powershell",
    ".psgi": "perl",
    ".psm1": "powershell",
    ".psql": "sql",
    ".py": "python",
    ".pyw": "python",
    ".razor": "razor",
    ".rb": "ruby",
    ".reg": "reg",
    ".rs": "rust",
    ".scope": "systemd",
    ".service": "systemd",
    ".sh": "shellscript",
    ".slice": "systemd",
    ".snapshot": "systemd",
    ".socket": "systemd",
    ".sql": "sql",
    ".sty": "latex",
    ".swap": "systemd",
    ".swift": "swift",
    ".target": "systemd",
    ".tex": "latex",
    ".tf": "terraform",
    ".timer": "systemd",
    ".toml": "toml",
    ".ts": "typescript",
    ".tsql": "sql",
    ".tsx": "tsx",
    ".vb": "vb",
    ".vba": "vb",
    ".vbhtml": "razor",
    ".vbs": "vb",
    ".xml": "xml",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".zsh": "shellscript",
  });
  const PATCH_LANGUAGE_BY_FILENAME = Object.freeze({
    "apache2.conf": "apache",
    cpanfile: "perl",
    dockerfile: "dockerfile",
    envvars: "apache",
    gemfile: "ruby",
    "httpd-ssl.conf": "apache",
    "httpd-vhosts.conf": "apache",
    "httpd.conf": "apache",
    makefile: "makefile",
    "nginx.conf": "nginx",
    rakefile: "ruby",
    ssh_config: "ssh-config",
    sshd_config: "ssh-config",
    vagrantfile: "ruby",
  });
  const MIN_PAGE_SEARCH_WIDTH = 280;
  const PAGE_SEARCH_HORIZONTAL_MARGIN = 16;
  const MIN_BRANCH_OVERLAY_WIDTH = 480;
  const BRANCH_OVERLAY_HORIZONTAL_MARGIN = 16;
  const MIN_AGENT_RUNS_OVERLAY_WIDTH = 480;
  const AGENT_RUNS_OVERLAY_HORIZONTAL_MARGIN = 16;
  const MIN_MERMAID_PANE_WIDTH = 360;
  const DEFAULT_MERMAID_PANE_WIDTH = 560;
  const MIN_MERMAID_PANE_SCALE = 0.1;
  const MAX_MERMAID_PANE_SCALE = 8;
  const MERMAID_PANE_ZOOM_STEP = 0.25;
  const MAX_MERMAID_DIAGRAMS_PER_MESSAGE = 20;
  const MAX_MERMAID_EXPORT_SCOPE_NUMBER = 999999999;
  const MAX_MERMAID_EXPORT_ORDINAL = 999;
  const MAX_MERMAID_SOURCE_LENGTH = 100000;
  const MAX_MERMAID_PNG_DIMENSION = 8192;
  const MAX_MERMAID_PNG_PIXELS = 16 * 1024 * 1024;
  const MAX_MERMAID_PNG_BYTES = 16 * 1024 * 1024;
  const MAX_MERMAID_SVG_BYTES = 5 * 1024 * 1024;
  const MAX_MERMAID_SVG_ELEMENTS = 100000;
  const MAX_MERMAID_SVG_DEPTH = 512;
  const MAX_MERMAID_DISPLAY_DIMENSION = 16384;
  const MAX_MERMAID_DISPLAY_PIXELS = 64 * 1024 * 1024;
  const MAX_MERMAID_PALETTE_NODES = 2048;
  const MAX_MERMAID_SEQUENCE_REGIONS = 256;
  const MERMAID_LIGHT_SEQUENCE_TEXT_RGB = Object.freeze([15, 23, 42]);
  const MERMAID_LIGHT_SEQUENCE_LINE_RGB = Object.freeze([51, 65, 85]);
  const MERMAID_LIGHT_SEQUENCE_ACCENT_RGB = Object.freeze([37, 99, 235]);
  const MERMAID_MIN_TEXT_CONTRAST = 4.5;
  const MERMAID_MIN_LINE_CONTRAST = 3.5;
  const MERMAID_INLINE_VISUAL_OVERFLOW_TOLERANCE_PX = 2;
  const PAGE_SEARCH_REFRESH_DEBOUNCE_MS = 180;
  const RESTORE_POSITION_SAVE_DEBOUNCE_MS = 500;
  const OPEN_POSITION_SAVE_DEBOUNCE_MS = 800;
  const MAX_CACHED_IMAGE_DATA = 64;
  const TIME_GUIDE_REBUILD_IDLE_TIMEOUT_MS = 900;
  const TIME_GUIDE_REBUILD_FALLBACK_DELAY_MS = 80;
  const DEFERRED_RENDER_FRAME_BUDGET_MS = 8;
  const VISIBLE_LAYOUT_STABLE_FRAME_COUNT = 2;
  const VISIBLE_LAYOUT_MAX_FRAME_COUNT = 30;
  const DEFERRED_PATCH_ROOT_MARGIN = "1200px 0px";
  const DEFERRED_PATCH_PLACEHOLDER_MIN_HEIGHT = 120;
  const DEFERRED_SEARCH_REFRESH_DELAY_MS = 180;
  const SIMPLIFIED_FILE_SIZE_BYTES = 16 * 1024 * 1024;
  const SIMPLIFIED_ITEM_COUNT = 1000;
  const SIMPLIFIED_DIFF_ENTRY_COUNT = 300;
  const SIMPLIFIED_DIFF_LINE_ESTIMATE = 8000;
  const SIMPLIFIED_IMAGE_COUNT = 80;
  const CHAT_RENDER_FINGERPRINT_RE = /^v1:[0-9a-f]{64}$/u;
  const STICKY_USER_SUMMARY_LIMIT = 180;
  const STICKY_USER_PREVIEW_LIMIT = 6000;
  const STICKY_USER_BOUNDARY_TOLERANCE_PX = 1;
  const STICKY_USER_SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ", "Spacebar"]);

  /** @type {any} */
  let model = null;
  let currentModelRenderFingerprint = "";
  let lastRenderedSessionDataKey = "";
  /** @type {any} */
  let i18n = { ...localization.defaults };
  /** @type {any} */
  let resumeSnapshot = null;
  let resumeRevision = 0;
  let resumePresentationPending = false;
  let resumeSessionDataPending = false;
  /** @type {{ revision: number, sessionId?: string, fileName: string, filePath: string } | null} */
  let sessionInfoSnapshot = null;
  let pendingQuestion = null;
  let questionExpiryTimer;
  let lastQuestionRevision = 0;
  let invalidatedQuestionRevision = 0;
  let followNavigationRevision = 0;
  /** @type {{ timeZone?: string }} */
  let dateTime = {};
  let toolDisplayMode = "detailsOnly";
  let userLongMessageFolding = "off";
  let assistantLongMessageFolding = "off";
  let stickyUserPromptEnabled = true;
  let turnTimelineMode = "off";
  let turnQuotaWindows = [];
  let imageSettings = { thumbnailSize: "medium" };
  let isClaudeAgent = false;
  let panelKind = "session";
  let tabMode = "dedicated";
  let tabModeRevision = -1;
  let chatOpenPosition = "top";
  let configuredPerformanceMode = "auto";
  let temporaryPerformanceMode = null;
  let effectivePerformanceMode = "normal";
  let performanceStats = {};
  let lastPerformanceDebugSignature = "";
  let autoPerformanceToastShown = false;
  let autoRefreshAvailable = false;
  let autoRefreshMode = "off";
  let pathMode = "recorded";
  let pathModeEnabled = false;
  let debugLoggingEnabled = false;
  let imagePreview = null;
  const imageDataById = new Map();
  const pendingImageIds = new Set();
  const failedImageIds = new Set();
  let showDetails = false;
  let detailsLoaded = false;
  let detailReloadPending = false;
  let expandedNote = false;
  let selectedMessageIndex = null;
  let pendingDetailScrollAnchor = null;
  let messageNavMap = new Map();
  let patchGroupNavMap = new Map();
  let currentTurnSummaryById = new Map();
  let currentTurnQuotaById = new Map();
  let turnQuotaDescriptionSequence = 0;
  const turnQuotaTooltipState = {
    bindings: new WeakMap(),
    element: null,
    activeBinding: null,
    hoveredBinding: null,
    focusedBinding: null,
    pointerWithin: false,
    showTimer: 0,
    closeTimer: 0,
    positionFrame: 0,
    listening: false,
  };
  let expandedMessageIndexes = new Set();
  const manuallyCollapsedMessageIndexes = new Set();
  const messageFolds = new WeakMap();
  let messageFoldContext = null;
  let middleClickMessageFold = null;
  let messageFoldKeyRepeating = false;
  let middleClickMessageFolding = false;
  let codeBlockLineNumbers = false;
  let codeBlockWordWrap = false;
  let terminalOutputWordWrap = true;
  const codeBlockDisplays = new WeakMap();
  let expandedClaudeProgressIds = new Set();
  let expandedClaudeVoiceCallIds = new Set();
  let claudeVoiceCallSessionKey = "";
  let expandedAntigravityProgressIds = new Set();
  let expandedAntigravityEditRecords = new Set();
  let expandedAntigravityTurnFiles = new Set();
  let expandedAntigravityDiffs = new Set();
  let antigravityProgressSessionKey = "";
  let expandedStickyUserKeys = new Set();
  let collapsedTurnIds = new Set();
  let pageSearchTemporaryTurnExpansionActive = false;
  let pageSearchTemporaryPatchGroupExpansionActive = false;
  let pageSearchTemporaryAttachmentExpansionActive = false;
  let stickyUserOverlayEl = null;
  let stickyUserRows = [];
  let stickyUserUpdateFrame = 0;
  let activeStickyUserKey = null;
  let stickyUserSuppressedUntilUserScroll = false;
  let stickyUserPointerScrollIntent = false;
  let runningTurnAnchorEl = null;
  let runningTurnFallbackEl = null;
  let runningTurnFallbackFrame = 0;
  let runningTurnElapsedTimer = 0;
  let runningTurnElapsedTimerIntervalMs = 0;
  let runningTurnActivitySignatures = new Map();
  let expandedPatchEntries = new Set();
  let expandedPatchGroupFileLists = new Set();
  let allDiffPatchGroupKeys = new Set();
  let allDiffPatchGroupPreviouslyWideKeys = new Set();
  let expandedAttachmentDetails = new Set();
  let expandedProtocolContextKeys = new Set();
  let pageSearchTemporaryAttachmentDetailKeys = new Set();
  let expandedUsageCardKeys = new Set();
  let wideTimelineCardKeys = new Set();
  const patchHunkWrapOverrides = new Map();
  let isPinned = false;
  let bookmarkedKeys = new Set();
  let nativeBookmarkedKeys = new Set();
  let nativeBookmarkToken = 0;
  let branchNavigation = null;
  let branchFeatureEnabled = false;
  let branchGroupByAnchor = new Map();
  let branchNavigationGeneration = 0;
  let branchNavigationPending = false;
  let branchSwitchPending = false;
  let branchSwitchRequestId = 0;
  let branchSwitchPendingRequestId = 0;
  let branchOverlayOpen = false;
  let branchOverlayReturnFocus = null;
  let branchOverlayFocusKey = "";
  let branchOverlayRestorePageSearch = false;
  let branchOverlayPagePending = false;
  let branchOverlayWidth = null;
  let branchOverlayResizeState = null;
  let branchTreeScale = 1;
  let branchTreeScrollLeft = 0;
  let branchTreeScrollTop = 0;
  let branchTreeNeedsInitialFit = true;
  let branchTreeRenderFrame = 0;
  let branchTreeFocusNodeId = "";
  let expandedBranchPreviewKeys = new Set();
  let branchChoiceMenuEl = null;
  let branchChoiceMenuReturnFocus = null;
  let branchChoicePreviewEl = null;
  let branchChoicePreviewAnchor = null;
  let branchChoicePreviewTimer = 0;
  let branchChoicePreviewCloseTimer = 0;
  let agentRunsState = "disabled";
  let agentRunsGeneration = 0;
  let agentRunsNavigationRequestId = 0;
  let agentRunsPinRevision = 0;
  let agentRunsPinRequestId = 0;
  let agentRunsPendingPins = new Map();
  let agentRunsModel = null;
  let agentRunsOverlayOpen = false;
  let agentRunsOverlayReturnFocus = null;
  let agentRunsOverlayFocusKey = "";
  let agentRunsOverlayWidth = null;
  let agentRunsOverlayResizeState = null;
  let agentRunsTreeScrollTop = 0;
  let agentRunsTreeNeedsInitialReveal = true;
  let agentRunsTreeRenderFrame = 0;
  let agentRunsTreeFocusNodeId = "";
  let agentRunsPageRequestId = 0;
  let agentRunsPagePending = null;
  let agentRunsPageTimeout = 0;
  let agentRunsBufferedPageRevision = -1;
  let agentRunsResumePageOnOpen = false;
  let agentRunsPinRevisions = new Map();
  let agentRunsPresentationRevisions = new Map();
  let agentRunsBufferedPins = new Map();
  let agentRunsBufferedPresentations = new Map();
  let agentRunsRestoreAnchor = null;
  let agentRunsNextPageFocusId = "";
  let mermaidPaneModel = null;
  let mermaidPaneReturnFocus = null;
  let mermaidPaneWidth = null;
  let mermaidPaneResizeState = null;
  let mermaidPaneScale = 1;
  let mermaidPaneScrollLeft = 0;
  let mermaidPaneScrollTop = 0;
  let mermaidPanePointerState = null;
  let mermaidPaneSuppressNextClick = false;
  let mermaidPaneWidthAnchorFrame = 0;
  let mermaidPanePendingWidthAnchor = null;
  let mermaidPaneStageEl = null;
  let mermaidPaneScalerEl = null;
  let mermaidPaneCanvasEl = null;
  let mermaidPaneSaveControl = null;
  let mermaidRenderGeneration = 0;
  let mermaidRenderSequence = 0;
  let mermaidThemeMode = "";
  let mermaidThemePreference = "auto";
  let mermaidSaveFormat = "svg";
  let mermaidInlineOverflowFrame = 0;
  let mermaidModelByElement = new WeakMap();
  let mermaidModelsByKey = new Map();
  let mermaidSearchRecordsByKey = new Map();
  let sessionOverlayDocumentKeydownAttached = false;
  let sessionOverlayBackdropFocusFrame = 0;
  let pageSearchMatches = [];
  let pageSearchResults = [];
  let activePageSearchResultIndex = -1;
  let pageSearchHistoryCandidates = [];
  let pendingPageSearchSeed = null;
  let pendingPageSearchRefreshOptions = null;
  let pageSearchShowingSuggestions = false;
  let activePageSearchSuggestionIndex = -1;
  let suppressNextPageSearchFocusSuggestions = false;
  let pageSearchCaseSensitive = false;
  let pageSearchErrorText = "";
  let pageSearchRefreshTimer = 0;
  let pageSearchContentRevision = 0;
  let lastCommittedPageSearchHistory = null;
  let pageSearchSelectedRoles = new Set();
  let pageSearchSuppressedTemporaryAttachmentDetailKeys = new Set();
  let pageSearchPanelWidth = null;
  let pageSearchResizeState = null;
  let renderDepth = 0;
  let renderAfterCurrentFrame = 0;
  let renderAfterCurrentCallbacks = [];
  let openPositionSaveTimer = 0;
  let restorePositionSaveTimer = 0;
  let toolbarCompactFrame = 0;
  let lastToolbarCompactLayoutKey = "";
  let visibleLayoutResumeFrame = 0;
  let visibleLayoutResumePending = true;
  let visibleLayoutReturnPending = false;
  let hostViewStateRevision = 0;
  let lastStableVisibleLayoutWidth = Math.max(0, Math.round(Number(window.innerWidth) || 0));
  let lastStableVisibleLayoutHeight = Math.max(0, Math.round(Number(window.innerHeight) || 0));
  let patchLayoutFrame = 0;
  let timeGuideEnabled = false;
  let timeGuide = null;
  let timeGuideItems = [];
  let timeGuideUpdateFrame = 0;
  let timeGuideUpdateTimer = 0;
  let timeGuideUpdateIdle = 0;
  let timeGuideUpdateNeedsRebuild = false;
  let timeGuideUpdateGeneration = 0;
  let hostViewVisible = true;
  let deferredRenderGeneration = 0;
  let deferredRenderQueue = [];
  let deferredRenderKeys = new Set();
  let deferredRenderFrame = 0;
  let deferredRenderTimer = 0;
  let deferredPatchObserver = null;
  let deferredPageSearchRefreshTimer = 0;
  const patchBodyHeightByEntryId = new Map();
  const patchEntrySummaryById = new Map();
  const patchEntryDetailsById = new Map();
  const patchEntryDetailsLoading = new Set();
  const patchEntryDetailsFailed = new Set();
  const deferredPatchBodyRequests = new WeakMap();
  let webviewState = typeof vscode.getState === "function" ? vscode.getState() || {} : {};
  expandedClaudeProgressIds = new Set(Array.isArray(webviewState.claudeProgressExpanded)
    ? webviewState.claudeProgressExpanded.filter((id) => normalizeClaudeProgressId(id)).slice(0, 1000) : []);
  claudeVoiceCallSessionKey = typeof webviewState.claudeVoiceCallSessionKey === "string" ? webviewState.claudeVoiceCallSessionKey.slice(0, 32768) : "";
  expandedClaudeVoiceCallIds = new Set(Array.isArray(webviewState.claudeVoiceCallExpanded)
    ? webviewState.claudeVoiceCallExpanded.filter(id => normalizeClaudeVoiceCallId(id)).slice(0, 1000) : []);
  antigravityProgressSessionKey = typeof webviewState.antigravityProgressSessionKey === "string"
    ? webviewState.antigravityProgressSessionKey.slice(0, 32768) : "";
  expandedAntigravityProgressIds = new Set(Array.isArray(webviewState.antigravityProgressExpanded)
    ? webviewState.antigravityProgressExpanded.filter(id => normalizeAntigravityProgressId(id)).slice(0, 1000) : []);
  branchOverlayOpen = webviewState && webviewState.branchOverlayOpen === true;
  branchOverlayWidth = normalizeBranchOverlayWidth(webviewState.branchOverlayWidth);
  branchTreeScale = normalizeBranchTreeScale(webviewState.branchTreeScale);
  branchTreeScrollLeft = normalizeBranchTreeScroll(webviewState.branchTreeScrollLeft);
  branchTreeScrollTop = normalizeBranchTreeScroll(webviewState.branchTreeScrollTop);
  agentRunsOverlayWidth = normalizeAgentRunsOverlayWidth(webviewState.agentRunsOverlayWidth);
  mermaidPaneWidth = normalizeMermaidPaneWidth(webviewState.mermaidPaneWidth);
  const lazyImageObserver =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              if (!(entry.target instanceof HTMLElement)) continue;
              lazyImageObserver.unobserve(entry.target);
              requestImageData(entry.target.dataset.imageId);
            }
          },
          {
            root: scrollRootEl instanceof Element ? scrollRootEl : null,
            rootMargin: "720px 0px",
          },
        )
      : null;
  const lazyMermaidObserver =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
              lazyMermaidObserver.unobserve(entry.target);
              const diagramModel = mermaidModelByElement.get(entry.target);
              if (diagramModel) void renderMermaidDiagram(diagramModel);
            }
          },
          {
            root: scrollRootEl instanceof Element ? scrollRootEl : null,
            rootMargin: "600px 0px",
          },
        )
      : null;
  const toolbarResizeObserver =
    typeof ResizeObserver === "function" && toolbarEl instanceof HTMLElement
      ? new ResizeObserver(() => {
          scheduleToolbarCompactMode();
        })
      : null;

  if (Number.isFinite(Number(webviewState.pageSearchPanelWidth))) {
    pageSearchPanelWidth = Number(webviewState.pageSearchPanelWidth);
  }

  if (scrollRootEl instanceof HTMLElement) {
    scrollRootEl.addEventListener("scroll", handleScrollRootScroll, { passive: true });
    scrollRootEl.addEventListener("wheel", handleStickyUserDirectScrollIntent, { passive: true });
    scrollRootEl.addEventListener("touchmove", handleStickyUserDirectScrollIntent, { passive: true });
    scrollRootEl.addEventListener("pointerdown", handleStickyUserPointerScrollIntent, { passive: true });
    scrollRootEl.addEventListener("mousedown", handleStickyUserPointerScrollIntent, { passive: true });
  }
  window.addEventListener("blur", () => {
    hideTurnQuotaTooltip();
    cancelBranchOverlayResize(true);
    cancelAgentRunsOverlayResize(true);
    cancelMermaidPaneResize(true);
    cancelMermaidPanePointer();
    persistCurrentChatOpenPosition({ immediate: true });
    persistRestorePosition({ immediate: true });
  });
  window.addEventListener("pagehide", () => {
    stopQuestionExpiryTimer();
    visibleLayoutReturnPending = true;
    activateVisibleLayoutAtomicMask();
    debugVisibleLayout("pagehide");
    pauseVisibleLayoutWork();
    persistCurrentChatOpenPosition({ immediate: true });
    persistRestorePosition({ immediate: true });
  });
  window.addEventListener("pageshow", () => {
    scheduleQuestionExpiry();
    debugVisibleLayout("pageshow");
    scheduleVisibleLayoutResume();
  });
  window.addEventListener("resize", handleVisibleLayoutViewportResize);
  if (document.fonts && typeof document.fonts.addEventListener === "function") {
    document.fonts.addEventListener("loadingdone", scheduleBranchTreeRelayout);
    document.fonts.addEventListener("loadingdone", scheduleAgentRunsTreeRelayout);
    document.fonts.addEventListener("loadingdone", () => {
      lastToolbarCompactLayoutKey = "";
      scheduleToolbarCompactMode();
    });
  }
  document.addEventListener("visibilitychange", () => {
    debugVisibleLayout("visibilitychange", { state: document.visibilityState });
    if (document.visibilityState === "hidden") {
      stopQuestionExpiryTimer();
      stopRunningTurnElapsedTimer();
      visibleLayoutReturnPending = true;
      activateVisibleLayoutAtomicMask();
      pauseVisibleLayoutWork();
      persistCurrentChatOpenPosition({ immediate: true });
      persistRestorePosition({ immediate: true });
    } else if (document.visibilityState === "visible") {
      scheduleQuestionExpiry();
      scheduleVisibleLayoutResume();
    }
  });

  // Resume UI remains hidden until the host supplies localized session data.
  setResumeActionHidden(true);
  setToolbarIconButton(btnPinToggle, PIN_ICON_SVG, localization.defaults.pinTooltip);
  setToolbarIconButton(btnCustomTitle, CUSTOM_TITLE_ICON_SVG, localization.defaults.customTitleTooltip);
  setToolbarIconButton(btnMarkdown, MARKDOWN_ICON_SVG, localization.defaults.markdownTooltip);
  setToolbarIconButton(btnCopyResume, COPY_ICON_SVG, localization.defaults.copyResumeTooltip);
  // Scroll buttons stay icon-only in the toolbar.
  setToolbarIconButton(btnToggleDetails, DETAILS_OFF_ICON_SVG, localization.defaults.detailsOnTooltip);
  setToolbarIconButton(btnPathMode, PATH_RECORDED_ICON_SVG, localization.defaults.pathModeRecordedTooltip);
  setToolbarIconButton(btnScrollTop, SCROLL_TOP_ICON_SVG, localization.defaults.scrollTopTooltip);
  setToolbarIconButton(btnScrollBottom, SCROLL_BOTTOM_ICON_SVG, localization.defaults.scrollBottomTooltip);
  setToolbarIconButton(btnPageSearch, SEARCH_ICON_SVG, localization.defaults.pageSearchTooltip);
  setToolbarIconButton(btnPerformanceMode, PERFORMANCE_NORMAL_ICON_SVG, localization.defaults.performanceAutoNormal);
  setToolbarIconButton(btnAutoRefresh, AUTO_REFRESH_ICON_SVG, localization.defaults.autoRefreshOffTooltip);
  setToolbarIconButton(btnBranchMap, BRANCH_MAP_ICON_SVG, "");
  setToolbarIconButton(btnAgentRuns, AGENT_RUNS_ICON_SVG, "");
  // Reload is icon-only (tooltip is set via i18n).
  setToolbarIconButton(btnReload, RELOAD_ICON_SVG, localization.defaults.reloadTooltip);
  setToolbarIconButton(btnPageSearchPrev, NAV_UP_ICON_SVG, localization.defaults.pageSearchPrevTooltip);
  setToolbarIconButton(btnPageSearchNext, NAV_DOWN_ICON_SVG, localization.defaults.pageSearchNextTooltip);
  setToolbarIconButton(btnPageSearchClose, CLOSE_ICON_SVG, localization.defaults.pageSearchCloseTooltip);

  if (btnResumeInCodex instanceof HTMLElement) {
    btnResumeInCodex.addEventListener("click", handleResumePrimaryClick);
  }
  if (btnResumeMenu instanceof HTMLButtonElement) {
    btnResumeMenu.addEventListener("click", toggleResumeMethodMenu);
    btnResumeMenu.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      showResumeMethodMenu();
    });
  }
  btnTabMode?.addEventListener("click", () => {
    if (!model?.fsPath || tabModeRevision < 0) return;
    vscode.postMessage({ type: "setTabMode", fsPath: model.fsPath, revision: tabModeRevision, mode: tabMode === "dedicated" ? "temporary" : "dedicated" });
  });
  btnPinToggle.addEventListener("click", () => {
    vscode.postMessage({ type: "togglePin" });
  });
  if (btnCustomTitle instanceof HTMLElement) {
    btnCustomTitle.addEventListener("click", () => {
      vscode.postMessage({ type: "manageCustomTitle" });
    });
  }
  btnPageSearch.addEventListener("click", () => {
    togglePageSearch();
  });
  if (btnPerformanceMode instanceof HTMLElement) {
    btnPerformanceMode.addEventListener("click", () => {
      toggleTemporaryPerformanceMode();
    });
  }

  btnMarkdown.addEventListener("click", () => {
    vscode.postMessage({
      type: "openMarkdown",
      revealMessageIndex: typeof selectedMessageIndex === "number" ? selectedMessageIndex : undefined,
    });
  });
  btnCopyResume.addEventListener("click", () => {
    vscode.postMessage({ type: "copyResumePrompt" });
  });

  btnScrollTop.addEventListener("click", () => {
    scrollToBoundary("top");
  });

  btnScrollBottom.addEventListener("click", () => {
    scrollToBoundary("bottom");
  });

  btnAutoRefresh.addEventListener("click", () => {
    if (!autoRefreshAvailable) return;
    autoRefreshMode = cycleAutoRefreshMode(autoRefreshMode);
    updateToolbar();
    vscode.postMessage({ type: "setAutoRefreshMode", mode: autoRefreshMode });
    persistRestoreState();
    showToast(getAutoRefreshToast(autoRefreshMode), { key: "autoRefresh" });
  });

  if (btnBranchMap instanceof HTMLElement) {
    btnBranchMap.addEventListener("click", () => openBranchOverlay(btnBranchMap));
  }
  btnClaudeOwner?.addEventListener("click", () => vscode.postMessage({ type: "openClaudeOwner", fsPath: model?.fsPath }));
  if (btnAgentRuns instanceof HTMLElement) {
    btnAgentRuns.addEventListener("click", () => openAgentRunsOverlay(btnAgentRuns));
  }

  btnReload.addEventListener("click", () => {
    requestReload();
  });

  btnSwitchRollout?.addEventListener("click", requestSwitchCodexRollout);

  function requestSwitchCodexRollout() {
    if (!rolloutNoticeToken || rolloutSwitchPending || !sessionInfoSnapshot) return;
    rolloutSwitchPending = true;
    if (btnSwitchRollout) btnSwitchRollout.disabled = true;
    updateResumeToolbarSafely();
    vscode.postMessage({
      type: "switchCodexRollout",
      token: rolloutNoticeToken,
      sessionInfoRevision: sessionInfoSnapshot.revision,
      scrollY: scrollRootEl?.scrollTop || 0,
    });
  }

  btnToggleDetails.addEventListener("click", toggleDetails);
  function toggleDetails() {
    const nextShowDetails = !showDetails;
    const anchor = captureTimelineScrollAnchor();
    const expectsSessionData = nextShowDetails ? !detailsLoaded : true;
    pendingDetailScrollAnchor = anchor
      ? {
          ...anchor,
          targetShowDetails: nextShowDetails,
        }
      : null;

    withPageSearchContentMutation(() => {
      showDetails = nextShowDetails;
      return true;
    });
    syncPageSearchRoleFilters({ reset: false });
    updateToolbar();
    persistRestoreState();
    if (showDetails) requestFullDetailsIfNeeded({ restoreByCard: true });
    else requestReload({ includeDetails: false, preserveUiState: true, restoreByCard: true });
    render();
    restorePendingDetailScrollAnchorAfterRender({ clear: !expectsSessionData });
  }
  if (btnPathMode instanceof HTMLElement) {
    btnPathMode.addEventListener("click", () => {
      if (!pathModeEnabled) return;
      withPageSearchContentMutation(() => {
        pathMode = getEffectivePathMode() === "relocated" ? "recorded" : "relocated";
        return true;
      });
      updateToolbar();
      render();
      persistRestoreState({ preserveReveal: true });
      vscode.postMessage({ type: "setPathMode", mode: pathMode });
    });
  }
  btnPageSearchPrev.addEventListener("click", () => {
    navigatePageSearchResults(-1);
  });
  btnPageSearchNext.addEventListener("click", () => {
    navigatePageSearchResults(1);
  });
  btnPageSearchClose.addEventListener("click", () => {
    closePageSearch();
  });
  pageSearchInputEl.addEventListener("input", () => {
    pageSearchSuppressedTemporaryAttachmentDetailKeys = new Set();
    if (pageSearchShowingSuggestions) {
      updatePageSearchSuggestionsAfterInput();
    }
    schedulePageSearchRefresh({ reveal: false, expandThinking: true, keepSuggestions: true });
  });
  pageSearchInputEl.addEventListener("focus", () => {
    if (suppressNextPageSearchFocusSuggestions) {
      suppressNextPageSearchFocusSuggestions = false;
    }
  });
  pageSearchInputEl.addEventListener("click", () => {
    showPageSearchSuggestions();
  });
  pageSearchInputEl.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (pageSearchShowingSuggestions) movePageSearchSuggestion(1);
      else showPageSearchSuggestions();
      return;
    }
    if (pageSearchShowingSuggestions && event.key === "ArrowUp") {
      event.preventDefault();
      movePageSearchSuggestion(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (pageSearchShowingSuggestions && activatePageSearchSuggestion(activePageSearchSuggestionIndex)) return;
      if (!getCurrentPageSearchQuery()) {
        clearPageSearchForEmptyInput();
        return;
      }
      commitCurrentPageSearchQuery();
      if (!flushPageSearchRefresh({ preserveIndex: true, reveal: false, expandThinking: true })) {
        refreshPageSearchResults({ preserveIndex: true, reveal: false, expandThinking: true });
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (pageSearchShowingSuggestions) {
        hidePageSearchSuggestions();
        return;
      }
      closePageSearch();
    }
  });
  if (pageSearchResizeHandleEl instanceof HTMLElement) {
    pageSearchResizeHandleEl.addEventListener("pointerdown", (event) => {
      if (!(pageSearchBarEl instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      pageSearchResizeState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: pageSearchBarEl.getBoundingClientRect().width,
      };
      pageSearchResizeHandleEl.setPointerCapture(event.pointerId);
      document.body.classList.add("pageSearchResizing");
    });
    pageSearchResizeHandleEl.addEventListener("pointermove", (event) => {
      if (!pageSearchResizeState || pageSearchResizeState.pointerId !== event.pointerId) return;
      event.preventDefault();
      const nextWidth = normalizePageSearchPanelWidth(pageSearchResizeState.startWidth + (pageSearchResizeState.startX - event.clientX));
      if (nextWidth == null) return;
      pageSearchPanelWidth = nextWidth;
      applyPageSearchPanelWidth();
    });
    const finishResize = (event) => {
      if (!pageSearchResizeState || pageSearchResizeState.pointerId !== event.pointerId) return;
      pageSearchResizeState = null;
      document.body.classList.remove("pageSearchResizing");
      persistPageSearchPanelWidth();
      if (pageSearchResizeHandleEl.hasPointerCapture(event.pointerId)) {
        pageSearchResizeHandleEl.releasePointerCapture(event.pointerId);
      }
    };
    pageSearchResizeHandleEl.addEventListener("pointerup", finishResize);
    pageSearchResizeHandleEl.addEventListener("pointercancel", finishResize);
    pageSearchResizeHandleEl.addEventListener("dblclick", (event) => {
      event.preventDefault();
      pageSearchPanelWidth = null;
      applyPageSearchPanelWidth();
      persistPageSearchPanelWidth();
    });
  }

  applyPageSearchPanelWidth();
  applyMermaidPaneWidth();
  if (toolbarResizeObserver) toolbarResizeObserver.observe(toolbarEl);

  mermaidThemeMode = getMermaidThemeMode();
  if (typeof MutationObserver === "function") {
    const mermaidThemeObserver = new MutationObserver(() => {
      const nextMode = getMermaidThemeMode();
      if (nextMode === mermaidThemeMode) return;
      const previousRenderMode = getActiveMermaidThemeMode();
      mermaidThemeMode = nextMode;
      syncMermaidThemeControls();
      if (getActiveMermaidThemeMode() !== previousRenderMode) rerenderVisibleMermaidDiagrams();
    });
    mermaidThemeObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (pageSearchShowingSuggestions && !isPageSearchSuggestionInteractionTarget(target)) {
      hidePageSearchSuggestions();
    }
    const anchor = target.closest("a");
    if (!anchor) return;

    const href = String(anchor.getAttribute("href") || "").trim();
    const thread = anchor.dataset.codexHistoryThread;
    if (thread) {
      event.preventDefault();
      event.stopPropagation();
      vscode.postMessage({ type: "openCodexHistoryThread", href: thread, fsPath: model?.fsPath, revision: sessionInfoSnapshot?.revision });
      return;
    }
    if (!tryParseLocalFileLink(href)) return;

    event.preventDefault();
    event.stopPropagation();
    vscode.postMessage({
      type: "openMarkdownFileLink",
      href,
      fsPath: model?.fsPath,
      revision: sessionInfoSnapshot?.revision,
    });
  });

  document.addEventListener("pointerdown", clearMessageFoldContext, true);
  document.addEventListener("contextmenu", prepareMessageFoldContext, true);
  document.addEventListener("keydown", (event) => {
    if (event.isTrusted) publishMessageFoldKeyRepeat(event.repeat);
  }, true);
  window.addEventListener("blur", () => publishMessageFoldKeyRepeat(false));
  document.addEventListener("mousedown", handleMessageFoldMiddleDown);
  timelineEl.addEventListener("auxclick", handleMessageFoldMiddleClick);
  timelineEl.addEventListener("dblclick", handleMessageFoldDoubleClick);
  timelineEl.addEventListener("click", handleCodeDisplayClick, true);
  document.addEventListener("copy", handleCodeSelectionCopy);

  window.addEventListener("keydown", handleMermaidPaneKeydown, true);

  document.addEventListener("keydown", (event) => {
    if (handleMermaidPaneKeydown(event)) return;
    handleStickyUserKeyScrollIntent(event);
    if (event.key === "Escape" && isImagePreviewOpen()) {
      event.preventDefault();
      closeImagePreview();
      return;
    }
    if (event.key === "Escape" && branchChoiceMenuEl?.dataset.menuKind === "mermaidSave") {
      event.preventDefault();
      closeBranchOccurrenceMenuAndRestoreFocus();
      return;
    }
    if (event.key === "Escape" && isMermaidPaneOpen()) {
      event.preventDefault();
      closeMermaidPane();
      return;
    }
    if (isImagePreviewOpen() && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      navigateImagePreview(event.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      openPageSearch();
      return;
    }
    if (event.key === "F3") {
      event.preventDefault();
      if (isPageSearchOpen()) navigatePageSearchResults(event.shiftKey ? -1 : 1);
      else openPageSearch();
      return;
    }
    if (event.key === "Escape" && isPageSearchOpen() && !isTextInputElement(document.activeElement)) {
      event.preventDefault();
      closePageSearch();
    }
  });

  window.addEventListener("message", (event) => {
    const msg = localization.receive(event.data);
    if (msg.type === "messageFoldAction") {
      runMessageFoldAction(msg.action, msg.token);
      return;
    }
    if (msg.type === "chatDisplayOptions") {
      applyChatDisplayOptions(msg.displayOptions, true);
      return;
    }
    if (msg.type === "nativeSourceUnavailable") {
      if (model?.meta?.historySource === "antigravity") invalidateQuestion();
      i18n = msg.i18n || i18n;
      let notice = document.getElementById("nativeSourceUnavailable");
      if (!notice) {
        notice = document.createElement("div");
        notice.id = "nativeSourceUnavailable";
        notice.className = "nativeSourceUnavailable";
        notice.setAttribute("role", "status");
        timelineEl?.before(notice);
      }
      notice.replaceChildren();
      const label = document.createElement("p");
      label.textContent = i18n.nativeSourceUnavailable || localization.defaults.nativeSourceUnavailable;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = i18n.reload || localization.defaults.reload;
      retry.addEventListener("click", () => vscode.postMessage({ type: "retryNativeSource" }));
      notice.append(label, retry);
      return;
    }
    if (msg.type === "viewState") {
      const revision = Number(msg.revision);
      if (Number.isSafeInteger(revision) && revision >= 0) {
        if (revision < hostViewStateRevision) {
          debugVisibleLayout("viewStateStale", {
            receivedRevision: revision,
            visible: msg.visible === true,
          });
          return;
        }
        hostViewStateRevision = revision;
      }
      if (msg.visible === false) {
        hostViewVisible = false;
        visibleLayoutReturnPending = true;
        activateVisibleLayoutAtomicMask();
        pauseVisibleLayoutWork();
      } else if (msg.visible === true) {
        hostViewVisible = true;
        applyChatDisplayOptions(msg.displayOptions, true);
        scheduleVisibleLayoutResume();
      }
      debugVisibleLayout("viewState", { receivedRevision: revision, visible: msg.visible === true });
      return;
    }
    if (msg.type === "mermaidPreferences") {
      applyMermaidPreferences(msg.preferences);
      return;
    }
    if (msg.type === "setCodexAgentRunsState") {
      handleCodexAgentRunsStateMessage(msg);
      return;
    }
    if (msg.type === "codexAgentRunsPage") {
      handleAgentRunsPageMessage(msg);
      return;
    }
    if (msg.type === "codexAgentRunsPresentationStates") {
      handleAgentRunsPresentationMessage(msg);
      return;
    }
    if (msg.type === "setCodexAgentRunPinState") {
      handleCodexAgentRunPinStateMessage(msg);
      return;
    }
    if (msg.type === "codexAgentRunPinResult") {
      handleCodexAgentRunPinResultMessage(msg);
      return;
    }
    if (msg.type === "tabModeState") {
      applyTabModeState(msg);
      return;
    }
    if (msg.type === "pinState") {
      if (typeof msg.isPinned !== "boolean") return;
      isPinned = msg.isPinned;
      updateToolbar();
      return;
    }
    if (msg.type === "annotationState") {
      applySessionAnnotationState(msg);
      return;
    }
    if (msg.type === "resumePresentationInvalidated") {
      applyResumePresentationInvalidationSafely(msg);
      return;
    }
    if (msg.type === "resumePresentation") {
      applyResumeSnapshotSafely(msg.snapshot, { sessionDataComplete: msg.sessionDataComplete === true });
      return;
    }
    if (msg.type === "branchNavigationDisabled") {
      const timelineChanged = branchGroupByAnchor.size > 0;
      const generation = Number(msg.generation);
      if (Number.isSafeInteger(generation) && generation >= 0) {
        if (generation < branchNavigationGeneration) return;
        branchNavigationGeneration = generation;
      } else {
        branchNavigationGeneration += 1;
      }
      branchFeatureEnabled = false;
      branchNavigation = null;
      branchGroupByAnchor = new Map();
      branchNavigationPending = false;
      branchSwitchPending = false;
      branchSwitchPendingRequestId = 0;
      branchOverlayPagePending = false;
      closeBranchOverlay({ restoreFocus: false, restorePageSearch: false });
      updateToolbar();
      if (timelineChanged) renderBranchTimelinePreservingViewState();
      else updateBranchControlDisabledState();
      return;
    }
    if (msg.type === "branchNavigationPending") {
      const generation = Number(msg.generation);
      if (!Number.isSafeInteger(generation) || generation < branchNavigationGeneration) return;
      branchNavigationGeneration = generation;
      branchFeatureEnabled = true;
      branchNavigationPending = true;
      closeBranchOccurrenceMenu();
      updateToolbar();
      updateBranchControlDisabledState();
      return;
    }
    if (msg.type === "branchNavigation") {
      const normalized = normalizeBranchNavigation(msg.navigation);
      if (!normalized || normalized.generation < branchNavigationGeneration) return;
      const nextBranchGroupByAnchor = new Map(
        normalized.groups.map((group) => [group.anchorChatMessageIndex, group]),
      );
      const timelineChanged = !areSameBranchTimelineGroupMaps(branchGroupByAnchor, nextBranchGroupByAnchor);
      const previousCurrentRouteId = getBranchCurrentRouteId(branchNavigation);
      const nextCurrentRouteId = getBranchCurrentRouteId(normalized);
      branchNavigationGeneration = normalized.generation;
      if (msg.i18n && typeof msg.i18n === "object") i18n = msg.i18n;
      if (!branchNavigation || previousCurrentRouteId !== nextCurrentRouteId) {
        branchTreeNeedsInitialFit = true;
      }
      branchNavigation = normalized;
      branchFeatureEnabled = true;
      branchGroupByAnchor = nextBranchGroupByAnchor;
      branchNavigationPending = msg.checkingLatest === true;
      branchOverlayPagePending = false;
      if (normalized.groupCount < 1 && branchOverlayOpen) {
        closeBranchOverlay({ restoreFocus: false });
        showToast(getSafeUiText(i18n.branchNone, localization.defaults.branchNone));
      }
      updateToolbar();
      if (timelineChanged) renderBranchTimelinePreservingViewState();
      else updateBranchControlDisabledState();
      if (branchOverlayOpen) renderBranchOverlay();
      return;
    }
    if (msg.type === "branchTreePage") {
      if (
        !branchNavigation ||
        Number(msg.generation) !== branchNavigation.generation ||
        Number(msg.generation) !== branchNavigationGeneration
      ) return;
      const overlay = normalizeBranchOverlayPage(msg.overlay);
      if (!overlay) return;
      branchOverlayPagePending = false;
      if (overlay.currentGroupId !== branchNavigation.overlay.currentGroupId) branchTreeNeedsInitialFit = true;
      branchNavigation.overlay = mergeBranchTreePage(branchNavigation.overlay, overlay);
      const focusGroup = branchNavigation.overlay.groups.find((group) => group.id === overlay.currentGroupId);
      const focusChoice = focusGroup?.choices.find((choice) => choice.choiceIndex === focusGroup.currentChoiceIndex) || focusGroup?.choices[0];
      if (focusGroup && focusChoice) branchTreeFocusNodeId = "branch-start:" + focusGroup.id + ":" + focusChoice.id;
      persistBranchOverlayState();
      if (branchOverlayOpen) renderBranchOverlay();
      return;
    }
    if (msg.type === "branchTreeChoicePage") {
      if (
        !branchNavigation ||
        Number(msg.generation) !== branchNavigation.generation ||
        Number(msg.generation) !== branchNavigationGeneration
      ) return;
      const group = normalizeBranchOverlayGroup(msg.group);
      if (!group) return;
      branchNavigation.overlay.groups = branchNavigation.overlay.groups.map((candidate) =>
        candidate.id === group.id ? mergeBranchTreeChoicePage(candidate, group) : candidate);
      branchOverlayPagePending = false;
      if (branchOverlayOpen) renderBranchOverlay();
      return;
    }
    if (msg.type === "branchTreePageError") {
      if (
        !branchNavigation ||
        Number(msg.generation) !== branchNavigation.generation ||
        Number(msg.generation) !== branchNavigationGeneration
      ) return;
      branchOverlayPagePending = false;
      updateBranchControlDisabledState();
      showToast(getSafeUiText(i18n.branchLoadFailed, localization.defaults.branchLoadFailed));
      return;
    }
    if (msg.type === "branchNavigationError") {
      const timelineChanged = branchGroupByAnchor.size > 0;
      const generation = Number(msg.generation);
      if (!Number.isSafeInteger(generation) || generation < branchNavigationGeneration) return;
      branchNavigationGeneration = generation;
      branchNavigation = null;
      branchGroupByAnchor = new Map();
      branchNavigationPending = false;
      branchSwitchPending = false;
      branchSwitchPendingRequestId = 0;
      branchOverlayPagePending = false;
      if (branchOverlayOpen) closeBranchOverlay({ restoreFocus: false });
      updateToolbar();
      if (timelineChanged) renderBranchTimelinePreservingViewState();
      else updateBranchControlDisabledState();
      showToast(
        getSafeUiText(
          typeof msg.message === "string" ? msg.message : i18n.branchLoadFailed,
          localization.defaults.branchLoadFailed,
        ),
      );
      return;
    }
    if (msg.type === "codexRolloutNotice" || msg.type === "codexRolloutSwitchFailed") {
      if (!sessionInfoSnapshot || msg.sessionInfoRevision !== sessionInfoSnapshot.revision) return;
      if (msg.type === "codexRolloutNotice") {
        applyRolloutNotice(msg.notice);
      } else {
        rolloutSwitchPending = false;
        if (btnSwitchRollout) btnSwitchRollout.disabled = false;
        updateResumeToolbarSafely();
        showToast(i18n.rolloutSwitchFailed || localization.defaults.rolloutSwitchFailed);
      }
      return;
    }
    if (msg.type === "branchSwitchPending") {
      if (Number(msg.requestId) !== branchSwitchPendingRequestId) return;
      branchSwitchPending = true;
      updateBranchControlDisabledState();
      return;
    }
    if (msg.type === "branchSwitchFailed") {
      const requestId = Number(msg.requestId) || 0;
      if (requestId !== branchSwitchPendingRequestId) return;
      branchSwitchPending = false;
      branchSwitchPendingRequestId = 0;
      updateBranchControlDisabledState();
      showToast(getSafeUiText(msg.message, getSafeUiText(i18n.branchSwitchFailed, localization.defaults.branchSwitchFailed)));
      return;
    }
    if (msg.type === "branchSwitchCancelled") {
      if (Number(msg.requestId) !== branchSwitchPendingRequestId) return;
      branchSwitchPending = false;
      branchSwitchPendingRequestId = 0;
      updateBranchControlDisabledState();
      return;
    }
    if (msg.type === "branchSwitchSucceeded") {
      if (Number(msg.requestId) !== branchSwitchPendingRequestId) return;
      branchSwitchPending = false;
      branchSwitchPendingRequestId = 0;
      const messageIndex = Number(msg.messageIndex);
      closeBranchOverlay({ restoreFocus: false, restorePageSearch: false });
      if (Number.isSafeInteger(messageIndex) && messageIndex > 0) revealMessage(messageIndex);
      updateBranchControlDisabledState();
      return;
    }
    if (msg.type === "sessionData") {
      const incomingSessionInfo = normalizeSessionInfoSnapshot(msg.sessionInfo);
      if (incomingSessionInfo && incomingSessionInfo.revision < lastQuestionRevision) return;
      if (incomingSessionInfo) lastQuestionRevision = incomingSessionInfo.revision;
      document.getElementById("nativeSourceUnavailable")?.remove();
      const incomingModelFingerprint = normalizeChatRenderFingerprint(msg.modelFingerprint);
      const reusesCurrentModel = msg.reuseCurrentModel === true;
      const currentModelUnavailable =
        reusesCurrentModel &&
        (!model ||
          !incomingModelFingerprint ||
          incomingModelFingerprint !== currentModelRenderFingerprint);
      if (currentModelUnavailable) {
        invalidateQuestion();
        requestReload();
        return;
      }
      cancelRenderAfterCurrent();
      const restoreScrollY = typeof msg.restoreScrollY === "number" ? msg.restoreScrollY : undefined;
      const restoreSelectedMessageIndex =
        typeof msg.restoreSelectedMessageIndex === "number" ? msg.restoreSelectedMessageIndex : undefined;
      const preserveUiState = msg.preserveUiState === true;
      const autoScrollToBottom = msg.autoScrollToBottom === true;
      const savedOpenMessageIndex =
        typeof msg.savedOpenMessageIndex === "number" && Number.isFinite(msg.savedOpenMessageIndex)
          ? Math.max(0, Math.floor(msg.savedOpenMessageIndex))
          : null;
      const revealTarget = normalizeRevealTarget(msg.revealTarget);
      const pageSearchSeed = normalizePageSearchSeed(msg.pageSearchSeed);
      const transitionDirection = normalizeBranchTransitionDirection(msg.transitionDirection);
      pageSearchHistoryCandidates = normalizeSearchHistoryCandidates(msg.searchHistoryCandidates);
      debugLoggingEnabled = msg.debugLoggingEnabled === true;
      const isRestore = typeof restoreScrollY === "number" || typeof restoreSelectedMessageIndex === "number";
      let shouldPreserveUiState = preserveUiState || isRestore;

      const prevShowDetails = showDetails;
      const prevExpandedNote = expandedNote;
      const prevSelectedMessageIndex = selectedMessageIndex;
      const prevExpandedMessageIndexes = new Set(expandedMessageIndexes);
      const prevExpandedStickyUserKeys = new Set(expandedStickyUserKeys);
      const prevCollapsedTurnIds = new Set(collapsedTurnIds);
      const prevExpandedPatchEntries = new Set(expandedPatchEntries);
      const prevExpandedPatchGroupFileLists = new Set(expandedPatchGroupFileLists);
      const prevAllDiffPatchGroupKeys = new Set(allDiffPatchGroupKeys);
      const prevAllDiffPatchGroupPreviouslyWideKeys = new Set(allDiffPatchGroupPreviouslyWideKeys);
      const prevExpandedAttachmentDetails = new Set(expandedAttachmentDetails);
      const prevExpandedProtocolContextKeys = new Set(expandedProtocolContextKeys);
      const prevExpandedUsageCardKeys = new Set(expandedUsageCardKeys);
      const prevWideTimelineCardKeys = new Set(wideTimelineCardKeys);
      const previousSessionInfoSnapshot = sessionInfoSnapshot;
      const previousResumeToolbarPresentationKey = buildResumeToolbarPresentationKey();
      const previousIsPinned = isPinned;
      const previousAutoRefreshAvailable = autoRefreshAvailable;
      const previousAutoRefreshMode = autoRefreshMode;
      const previousPathModeEnabled = pathModeEnabled;
      const previousModelPath = model && typeof model.fsPath === "string" ? model.fsPath : "";
      const previousModelIdentity = getChatModelSessionIdentity(model);
      persistCurrentChatOpenPosition({ immediate: true });

      const incomingModel = reusesCurrentModel ? model : msg.model || null;
      const nextModelPath = incomingModel && typeof incomingModel.fsPath === "string" ? incomingModel.fsPath : "";
      const nextModelIdentity = getChatModelSessionIdentity(incomingModel);
      const sessionChanged = Boolean(
        (previousModelPath && nextModelPath && previousModelPath !== nextModelPath) ||
        (previousModelIdentity && nextModelIdentity && previousModelIdentity !== nextModelIdentity)
      );
      const sameSession = !sessionChanged && previousModelIdentity !== "" && previousModelIdentity === nextModelIdentity;
      const messageSearchSeed = typeof msg.revealMessageIndex === "number" &&
        pageSearchSeed?.preferredMessageIndex === msg.revealMessageIndex ? pageSearchSeed : null;
      const restoresReplacedRollout = Boolean(
        msg.rolloutReplaced === true && sessionChanged &&
        previousModelIdentity.startsWith("id:codex:") && previousModelIdentity === nextModelIdentity
      );
      if (sessionChanged) {
        if (agentRunsOverlayOpen) closeAgentRunsOverlay({ restoreFocus: false });
        if (isMermaidPaneOpen()) closeMermaidPane({ restoreFocus: false });
        const agentRunsGenerationBoundary = Number(msg.codexAgentRunsGenerationBoundary);
        if (Number.isSafeInteger(agentRunsGenerationBoundary) && agentRunsGenerationBoundary >= 0) {
          agentRunsGeneration = Math.max(agentRunsGeneration + 1, agentRunsGenerationBoundary);
        } else {
          agentRunsGeneration += 1;
        }
        agentRunsState = "disabled";
        agentRunsModel = null;
        resetAgentRunsPaging();
        agentRunsPendingPins = new Map();
        agentRunsPinRevision = 0;
        resetSessionScopedUiState();
        expandedBranchPreviewKeys = new Set();
        branchTreeScale = 1;
        branchTreeScrollLeft = 0;
        branchTreeScrollTop = 0;
        branchTreeNeedsInitialFit = true;
        branchTreeFocusNodeId = "";
        branchNavigationGeneration += 1;
        branchNavigation = null;
        branchGroupByAnchor = new Map();
        branchNavigationPending = true;
        branchSwitchPending = false;
        branchSwitchPendingRequestId = 0;
        if (branchOverlayOpen) {
          closeBranchOverlay({ restoreFocus: false, restorePageSearch: false });
        }
        pendingDetailScrollAnchor = null;
        shouldPreserveUiState = false;
      }
      if (!shouldPreserveUiState) resetStickyUserSuppression();
      applyMermaidPreferences(msg.mermaidPreferences, { rerender: false });
      const previousPageSearchContentRevision = pageSearchContentRevision;
      model = incomingModel;
      currentModelRenderFingerprint = incomingModelFingerprint;
      i18n = msg.i18n || {};
      sessionInfoSnapshot = incomingSessionInfo;
      rolloutSwitchPending = false;
      applyRolloutNotice(msg.rolloutNotice);
      const previousQuestion = pendingQuestion;
      pendingQuestion = normalizePendingQuestion(msg.pendingQuestion);
      scheduleQuestionExpiry();
      applyResumeSnapshotSafely(msg.cliResume, { fromSessionData: true, update: false });
      dateTime = msg.dateTime || {};
      isClaudeAgent = msg.claudeAgent === true;
      if (msg.tabState) applyTabModeState(msg.tabState, true);
      else if (tabModeRevision < 0) {
        panelKind = normalizePanelKind(msg.panelKind, msg.isPreview);
        tabMode = panelKind === "reusable" ? "temporary" : "dedicated";
      }
      chatOpenPosition = normalizeChatOpenPosition(msg.chatOpenPosition);
      autoRefreshAvailable = msg.autoRefreshAvailable === true;
      autoRefreshMode = normalizeAutoRefreshMode(msg.autoRefreshMode);
      pathModeEnabled = msg.pathModeEnabled === true;
      pathMode = pathModeEnabled ? normalizePathMode(msg.pathMode) : "recorded";
      timeGuideEnabled = msg.timeGuideEnabled === true;
      stickyUserPromptEnabled = msg.stickyUserPrompt !== false;
      turnTimelineMode = normalizeTurnTimelineMode(msg.turnTimelineMode);
      turnQuotaWindows = normalizeTurnQuotaWindows(msg.turnQuotaWindows);
      if (turnQuotaWindows.length === 0) hideTurnQuotaTooltip();
      syncTurnTimelineModeClass();
      configuredPerformanceMode = normalizePerformanceMode(msg.chatPerformanceMode);
      performanceStats = normalizePerformanceStats(msg.performanceStats);
      toolDisplayMode = msg.toolDisplayMode === "compactCards" ? "compactCards" : "detailsOnly";
      userLongMessageFolding = normalizeLongMessageFoldingMode(
        typeof msg.userLongMessageFolding === "string" ? msg.userLongMessageFolding : msg.longMessageFolding,
      );
      assistantLongMessageFolding = normalizeLongMessageFoldingMode(
        typeof msg.assistantLongMessageFolding === "string"
          ? msg.assistantLongMessageFolding
          : msg.longMessageFolding,
      );
      imageSettings = normalizeImageSettings(msg.imageSettings);
      isPinned = !!msg.isPinned;
      bookmarkedKeys = normalizeBookmarkKeys(msg.bookmarks);
      nativeBookmarkedKeys = normalizeBookmarkKeys(msg.nativeBookmarks);
      nativeBookmarkToken = Number.isSafeInteger(msg.nativeBookmarkToken) ? msg.nativeBookmarkToken : 0;
      detailsLoaded = msg.detailsLoaded === true || msg.detailMode === "full";
      detailReloadPending = false;
      updateEffectivePerformanceMode({ showAutoToast: true });
      showDetails = shouldPreserveUiState ? prevShowDetails : false;
      const reusedSessionDataRender = canReuseCurrentSessionDataRender({
        allowUnchangedRenderReuse: msg.allowUnchangedRenderReuse === true,
        preserveUiState: shouldPreserveUiState,
        sessionChanged,
        transitionDirection,
      });
      applyChatDisplayOptions(msg.displayOptions, reusedSessionDataRender);
      debugChatOpenPosition("sessionData", {
        session: getDebugSessionName(nextModelPath),
        mode: chatOpenPosition,
        panelKind,
        changed: sessionChanged,
        hostIndex: savedOpenMessageIndex,
        restore: isRestore,
        preserveUiState: shouldPreserveUiState,
        autoScrollToBottom,
        renderReused: reusedSessionDataRender,
        reveal: typeof msg.revealMessageIndex === "number" || !!revealTarget,
      });
      expandedNote = shouldPreserveUiState ? prevExpandedNote : false;
      selectedMessageIndex = shouldPreserveUiState
        ? typeof restoreSelectedMessageIndex === "number"
          ? restoreSelectedMessageIndex
          : prevSelectedMessageIndex
        : typeof msg.revealMessageIndex === "number"
          ? msg.revealMessageIndex
          : revealTarget && typeof revealTarget.messageIndex === "number"
            ? revealTarget.messageIndex
          : null;
      expandedMessageIndexes = shouldPreserveUiState ? prevExpandedMessageIndexes : new Set();
      // These choices belong to the session even when a settings change resets other view state.
      if (!sameSession) {
        manuallyCollapsedMessageIndexes.clear();
        patchHunkWrapOverrides.clear();
      }
      const validProgressIds = new Set(model.items.filter((item) => item.type === "claudeProgress").map((item) => item.progressId));
      expandedClaudeProgressIds = new Set([...expandedClaudeProgressIds].filter((id) => validProgressIds.has(id)));
      const voiceSessionKey = model?.meta?.historySource === "claude" ? String(model.identityKey || model.fsPath || "").slice(0, 32768) : "";
      if (voiceSessionKey !== claudeVoiceCallSessionKey) expandedClaudeVoiceCallIds = new Set();
      claudeVoiceCallSessionKey = voiceSessionKey;
      if (isRestore && voiceSessionKey && webviewState.claudeVoiceCallSessionKey === voiceSessionKey && Array.isArray(webviewState.claudeVoiceCallExpanded)) {
        expandedClaudeVoiceCallIds = new Set(webviewState.claudeVoiceCallExpanded.filter(id => normalizeClaudeVoiceCallId(id)).slice(0, 1000));
      }
      const voiceIds = new Set(model.items.filter(item => item.type === "claudeVoiceCall").map(item => item.voiceCallId));
      expandedClaudeVoiceCallIds = new Set([...expandedClaudeVoiceCallIds].filter(id => voiceIds.has(id)));
      const nativeSessionKey = model?.meta?.historySource === "antigravity" ? String(model.identityKey || model.fsPath || "").slice(0, 32768) : "";
      if (nativeSessionKey !== antigravityProgressSessionKey) {
        expandedAntigravityProgressIds = new Set();
        expandedAntigravityEditRecords = new Set();
        expandedAntigravityTurnFiles = new Set();
        expandedAntigravityDiffs = new Set();
      }
      if (isRestore && nativeSessionKey && webviewState.antigravityProgressSessionKey === nativeSessionKey && Array.isArray(webviewState.antigravityEditRecordsExpanded)) {
        expandedAntigravityEditRecords = new Set(webviewState.antigravityEditRecordsExpanded.filter(id => typeof id === "string" && /^ag-turn-[a-f0-9]{32}$/.test(id)).slice(0, 1000));
      }
      antigravityProgressSessionKey = nativeSessionKey;
      if (isRestore && nativeSessionKey && webviewState.antigravityProgressSessionKey === nativeSessionKey && Array.isArray(webviewState.antigravityProgressExpanded)) {
        expandedAntigravityProgressIds = new Set(webviewState.antigravityProgressExpanded.filter(id => normalizeAntigravityProgressId(id)).slice(0, 1000));
      }
      const nativeProgressIds = new Set(model.items.filter(item => item.type === "antigravityProgress").map(item => item.progressId));
      expandedAntigravityProgressIds = new Set([...expandedAntigravityProgressIds].filter(id => nativeProgressIds.has(id)));
      expandedStickyUserKeys = shouldPreserveUiState ? prevExpandedStickyUserKeys : new Set();
      collapsedTurnIds = shouldPreserveUiState && isTurnTimelineEnabled() ? prevCollapsedTurnIds : new Set();
      if (!reusedSessionDataRender) {
        bumpPageSearchContentRevision();
        clearAllPageSearchTemporaryExpansions();
        pendingPageSearchRefreshOptions = null;
        queuePageSearchContentMutationRefresh(previousPageSearchContentRevision);
      }
      expandedPatchEntries = shouldPreserveUiState ? prevExpandedPatchEntries : new Set();
      expandedPatchGroupFileLists = shouldPreserveUiState ? prevExpandedPatchGroupFileLists : new Set();
      allDiffPatchGroupKeys = shouldPreserveUiState ? prevAllDiffPatchGroupKeys : new Set();
      allDiffPatchGroupPreviouslyWideKeys = shouldPreserveUiState
        ? prevAllDiffPatchGroupPreviouslyWideKeys
        : new Set();
      expandedAttachmentDetails = shouldPreserveUiState ? prevExpandedAttachmentDetails : new Set();
      expandedProtocolContextKeys = shouldPreserveUiState ? prevExpandedProtocolContextKeys : new Set();
      expandedUsageCardKeys = shouldPreserveUiState ? prevExpandedUsageCardKeys : new Set();
      wideTimelineCardKeys = shouldPreserveUiState ? prevWideTimelineCardKeys : new Set();
      if (!shouldPreserveUiState && typeof msg.revealMessageIndex === "number" && !messageSearchSeed) {
        expandedMessageIndexes.add(msg.revealMessageIndex);
      }
      if (!shouldPreserveUiState && revealTarget) {
        if (typeof revealTarget.messageIndex === "number") expandedMessageIndexes.add(revealTarget.messageIndex);
        if (typeof revealTarget.entryId === "string" && revealTarget.entryId) {
          expandedPatchEntries.add(revealTarget.entryId);
        }
      }
      if (!reusedSessionDataRender && !isTurnTimelineEnabled()) {
        collapsedTurnIds = new Set();
        clearAllPageSearchTemporaryExpansions();
      }

      // Preserve details visibility only for reload-like updates; fresh opens start with details hidden.
      if (!reusedSessionDataRender) syncPageSearchRoleFilters({ reset: !shouldPreserveUiState });
      const nextResumeToolbarPresentationKey = buildResumeToolbarPresentationKey();
      const canReuseToolbarPresentation = Boolean(
        reusedSessionDataRender &&
        previousResumeToolbarPresentationKey &&
        previousResumeToolbarPresentationKey === nextResumeToolbarPresentationKey &&
        previousIsPinned === isPinned &&
        previousAutoRefreshAvailable === autoRefreshAvailable &&
        previousAutoRefreshMode === autoRefreshMode &&
        previousPathModeEnabled === pathModeEnabled
      );
      if (!canReuseToolbarPresentation) updateToolbar();
      if (reusedSessionDataRender) {
        if (JSON.stringify(previousQuestion) !== JSON.stringify(pendingQuestion)) renderQuestionPresentation();
        if (!hasSameSessionInfoPresentation(previousSessionInfoSnapshot, sessionInfoSnapshot)) {
          renderCurrentSessionMetadata();
        }
        reconcileCommittedPageSearchHistory();
        if (pageSearchShowingSuggestions) updatePageSearchSuggestionsAfterInput();
      } else {
        render();
        runBranchTransition(transitionDirection);
        if (branchOverlayOpen) renderBranchOverlay();
      }
      let pendingRestoreCompletions = 0;
      let restoreStatePersisted = false;
      let pageSearchSeedApplied = false;
      const applyPendingPageSearchSeed = () => {
        if (pageSearchSeedApplied || !pageSearchSeed) return;
        pageSearchSeedApplied = true;
        if (pageSearchSeed.preferredProgressId) revealSourceProgress(pageSearchSeed.preferredProgressId);
        if (pageSearchSeed.preferredInputId) revealClaudeQueuedInput(pageSearchSeed.preferredInputId);
        if (pageSearchSeed.autoOpen === false && !isPageSearchOpen()) {
          pendingPageSearchSeed = pageSearchSeed;
          return;
        }
        applyPageSearchSeed(pageSearchSeed);
      };
      const persistAfterRestore = () => {
        if (restoreStatePersisted) return;
        restoreStatePersisted = true;
        persistRestoreState({
          revealTarget,
          revealMessageIndex: typeof selectedMessageIndex === "number" ? selectedMessageIndex : undefined,
        });
        applyPendingPageSearchSeed();
      };
      const createRestoreCompletion = () => {
        pendingRestoreCompletions += 1;
        let active = true;
        return {
          callback: () => {
            if (!active) return;
            active = false;
            pendingRestoreCompletions = Math.max(0, pendingRestoreCompletions - 1);
            if (pendingRestoreCompletions === 0) persistAfterRestore();
          },
          cancel: () => {
            if (!active) return;
            active = false;
            pendingRestoreCompletions = Math.max(0, pendingRestoreCompletions - 1);
          },
        };
      };
      const detailRestoreCompletion = createRestoreCompletion();
      const restoredDetailAnchor = autoScrollToBottom
        ? clearPendingDetailScrollAnchor()
        : restorePendingDetailScrollAnchorAfterRender({ clear: true, onRestored: detailRestoreCompletion.callback });
      if (!restoredDetailAnchor) detailRestoreCompletion.cancel();
      if (isImagePreviewOpen()) syncImagePreviewControls();

      if (shouldPreserveUiState) {
        if (typeof selectedMessageIndex === "number") restoreHighlight(selectedMessageIndex);
        if (autoScrollToBottom) {
          restoreScrollToBottom(createRestoreCompletion().callback);
        } else if (!restoredDetailAnchor) {
          if (typeof restoreScrollY === "number") restoreScroll(restoreScrollY, createRestoreCompletion().callback);
        }
      } else if (restoresReplacedRollout && (autoScrollToBottom || typeof restoreScrollY === "number")) {
        // Restore the viewport without reusing selections for edited message numbers.
        if (autoScrollToBottom) restoreScrollToBottom(createRestoreCompletion().callback);
        else restoreScroll(restoreScrollY, createRestoreCompletion().callback);
      } else if (revealTarget) {
        revealPatchTarget(revealTarget, createRestoreCompletion().callback);
      } else if (typeof msg.revealMessageIndex === "number") {
        revealMessage(msg.revealMessageIndex, createRestoreCompletion().callback, messageSearchSeed);
      } else if (chatOpenPosition === "top") {
        debugChatOpenPosition("restoreTop", { reason: "mode", session: getDebugSessionName(nextModelPath) });
        restoreScroll(0, createRestoreCompletion().callback);
      } else if (chatOpenPosition === "latest") {
        debugChatOpenPosition("restoreLatest", { reason: "mode", session: getDebugSessionName(nextModelPath) });
        restoreScrollToLatestBoundary(createRestoreCompletion().callback);
      } else {
        const restoredIndex = restoreSavedChatOpenPosition(
          nextModelPath,
          savedOpenMessageIndex,
          createRestoreCompletion().callback,
        );
        if (typeof restoredIndex === "number") {
          selectedMessageIndex = restoredIndex;
        }
      }
      if (pendingRestoreCompletions === 0) persistAfterRestore();
      return;
    }
    if (msg.type === "searchHistoryCandidates") {
      pageSearchHistoryCandidates = normalizeSearchHistoryCandidates(msg.candidates);
      reconcileCommittedPageSearchHistory();
      if (pageSearchShowingSuggestions) updatePageSearchSuggestionsAfterInput();
      return;
    }
    if (msg.type === "i18n") {
      const restoreFocus = localization.captureFocus();
      i18n = msg.i18n || {};
      const nativeNotice = document.getElementById("nativeSourceUnavailable");
      if (nativeNotice) {
        const label = nativeNotice.querySelector("p"), retry = nativeNotice.querySelector("button");
        if (label) label.textContent = i18n.nativeSourceUnavailable || localization.defaults.nativeSourceUnavailable;
        if (retry) retry.textContent = i18n.reload || localization.defaults.reload;
      }
      dateTime = msg.dateTime || dateTime || {};
      debugLoggingEnabled = msg.debugLoggingEnabled === true;
      chatOpenPosition = normalizeChatOpenPosition(msg.chatOpenPosition);
      autoRefreshAvailable = msg.autoRefreshAvailable === true;
      timeGuideEnabled = msg.timeGuideEnabled === true;
      stickyUserPromptEnabled = msg.stickyUserPrompt !== false;
      turnTimelineMode = normalizeTurnTimelineMode(msg.turnTimelineMode);
      turnQuotaWindows = normalizeTurnQuotaWindows(msg.turnQuotaWindows);
      if (turnQuotaWindows.length === 0) hideTurnQuotaTooltip();
      syncTurnTimelineModeClass();
      configuredPerformanceMode = normalizePerformanceMode(msg.chatPerformanceMode);
      if (!isTurnTimelineEnabled()) clearTurnTimelineInteractiveState();
      updateEffectivePerformanceMode({ showAutoToast: true });
      const previousToolDisplayMode = toolDisplayMode;
      const previousUserLongMessageFolding = userLongMessageFolding;
      const previousAssistantLongMessageFolding = assistantLongMessageFolding;
      if (msg.toolDisplayMode === "compactCards" || msg.toolDisplayMode === "detailsOnly") {
        toolDisplayMode = msg.toolDisplayMode;
      }
      userLongMessageFolding = normalizeLongMessageFoldingMode(
        typeof msg.userLongMessageFolding === "string" ? msg.userLongMessageFolding : msg.longMessageFolding,
      );
      assistantLongMessageFolding = normalizeLongMessageFoldingMode(
        typeof msg.assistantLongMessageFolding === "string"
          ? msg.assistantLongMessageFolding
          : msg.longMessageFolding,
      );
      if (
        previousToolDisplayMode !== toolDisplayMode ||
        previousUserLongMessageFolding !== userLongMessageFolding ||
        previousAssistantLongMessageFolding !== assistantLongMessageFolding
      ) {
        bumpPageSearchContentRevisionAndQueueRefresh();
      }
      imageSettings = normalizeImageSettings(msg.imageSettings);
      updateToolbar();
      bumpPageSearchContentRevisionAndQueueRefresh();
      renderBranchTimelinePreservingViewState();
      // The branch dialog restores its stable focus key after rebuilding its nodes.
      if (branchOverlayOpen) renderBranchOverlay();
      else requestAnimationFrame(() => requestAnimationFrame(restoreFocus));
      if (isImagePreviewOpen()) syncImagePreviewControls();
      if (agentRunsOverlayOpen) renderAgentRunsOverlay();
      return;
    }
    if (msg.type === "bookmarkState") {
      bookmarkedKeys = normalizeBookmarkKeys(msg.keys);
      applyBookmarkStateToDom();
      updateTimeGuide({ afterPaint: true, rebuildItems: true });
      return;
    }
    if (msg.type === "nativeBookmarkState") {
      if (nativeBookmarkToken <= 0 || msg.token !== nativeBookmarkToken) return;
      nativeBookmarkedKeys = normalizeBookmarkKeys(msg.keys);
      applyBookmarkStateToDom();
      updateTimeGuide({ afterPaint: true, rebuildItems: true });
      return;
    }
    if (msg.type === "requestReload") {
      requestReload({
        followLatest: msg.mode === "follow",
        allowUnchangedRenderReuse: true,
      });
      return;
    }
    if (msg.type === "patchEntryDetails") {
      handlePatchEntryDetailsMessage(msg);
      return;
    }
    if (msg.type === "patchEntryDetailsFailed") {
      handlePatchEntryDetailsFailedMessage(msg);
      return;
    }
    if (msg.type === "copied") {
      showToast(i18n.copied || localization.defaults.copied, { key: "copied" });
      return;
    }
    if (msg.type === "copyFailed") {
      showToast(i18n.copyFailed || localization.defaults.copyFailed, { key: "copyFailed" });
      return;
    }
    if (msg.type === "sessionInfoActionResult") {
      const revision = Number(msg.revision);
      if (
        !sessionInfoSnapshot ||
        !Number.isSafeInteger(revision) ||
        revision !== sessionInfoSnapshot.revision
      ) {
        return;
      }
      const action = typeof msg.action === "string" ? msg.action : "";
      if (
        action !== "copySessionId" &&
        action !== "copySessionFilePath" &&
        action !== "revealSessionFile"
      ) {
        return;
      }
      const message = typeof msg.message === "string" ? msg.message.trim() : "";
      if (message) {
        showToast(message, {
          key: `sessionInfo:${action}`,
        });
      }
      return;
    }
    if (msg.type === "imageData") {
      handleImageDataMessage(msg);
      return;
    }
    if (msg.type === "imageDataFailed") {
      handleImageDataFailedMessage(msg);
      return;
    }
  });

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest(".bookmarkBtn[data-bookmark-key]");
      if (!(button instanceof HTMLButtonElement)) return;
      const key = button.dataset.bookmarkKey || "";
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      toggleBookmarkKeyLocally(key);
      debugWebview("bookmark", "toggleClick", { key });
      vscode.postMessage({ type: "toggleBookmark", key });
    },
    true,
  );

  vscode.postMessage({
    type: "ready",
    capabilities: { sessionModelReuse: 1, stableViewLayout: 1, agentRunsPaging: true },
    detailMode:
      webviewState && webviewState.restore && webviewState.restore.detailMode === "full" ? "full" : "summary",
  });
  scheduleVisibleLayoutResume();

  function getSafeUiText(value, fallback) {
    const text = typeof value === "string" ? value.trim() : "";
    if (text) return text;
    return fallback;
  }

  function getRequiredResumeUiText(value) {
    const text = typeof value === "string" ? value.trim() : "";
    if (text) return text;
    throw new Error();
  }

  function normalizeTurnTimelineMode(value) {
    const normalized = String(value || "").trim().toLowerCase();
    return normalized === "basic" || normalized === "live" ? normalized : "off";
  }

  function isTurnTimelineEnabled() {
    return turnTimelineMode === "basic" || turnTimelineMode === "live";
  }

  function normalizeTurnQuotaWindows(value) {
    if (!Array.isArray(value) || value.length > 3) return [];
    const selected = new Set();
    for (const window of value) {
      if ((window !== "weekly" && window !== "fiveHour" && window !== "credits") || selected.has(window)) return [];
      selected.add(window);
    }
    return ["weekly", "fiveHour", "credits"].filter((window) => selected.has(window));
  }

  function isTurnTimelineLive() {
    return turnTimelineMode === "live";
  }

  function syncTurnTimelineModeClass() {
    if (!(document.body instanceof HTMLElement)) return;
    document.body.classList.toggle("turnTimelineEnabled", isTurnTimelineEnabled());
  }

  function prefersReducedMotion() {
    return !!(
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function clearTurnTimelineInteractiveState() {
    collapsedTurnIds = new Set();
    // Turn grouping must not reset independent, manually closed search disclosures.
    pageSearchTemporaryTurnExpansionActive = false;
    pendingPageSearchRefreshOptions = null;
    runningTurnActivitySignatures = new Map();
    resetRunningTurnIndicators({ keepFallback: false });
  }

  function getChatModelSessionIdentity(value) {
    if (!value || typeof value !== "object") return "";
    const fsPath = typeof value.fsPath === "string" ? value.fsPath.slice(0, 4096) : "";
    const meta = value.meta && typeof value.meta === "object" ? value.meta : null;
    const historySource = meta && (meta.historySource === "codex" || meta.historySource === "claude" || meta.historySource === "antigravity")
      ? meta.historySource
      : "";
    const rawId = meta && typeof meta.id === "string" ? meta.id.trim() : "";
    const id = rawId.slice(0, 512);
    if (historySource === "claude" && fsPath) return "path:claude:" + fsPath;
    if (historySource === "antigravity" && fsPath) return "path:antigravity:" + fsPath;
    if (historySource && id) return "id:" + historySource + ":" + id;
    if (historySource && fsPath) return "path:" + historySource + ":" + fsPath;
    return fsPath ? "path:" + fsPath : "";
  }

  function normalizeChatRenderFingerprint(value) {
    return typeof value === "string" && CHAT_RENDER_FINGERPRINT_RE.test(value) ? value : "";
  }

  function buildCurrentSessionDataRenderKey() {
    const modelFingerprint = normalizeChatRenderFingerprint(currentModelRenderFingerprint);
    if (!modelFingerprint) return "";
    try {
      return JSON.stringify({
        version: 1,
        modelFingerprint,
        i18n,
        dateTime,
        toolDisplayMode,
        userLongMessageFolding,
        assistantLongMessageFolding,
        stickyUserPromptEnabled,
        turnTimelineMode,
        turnQuotaWindows,
        timeGuideEnabled,
        imageSettings,
        effectivePerformanceMode,
        pathMode: getEffectivePathMode(),
        mermaidThemePreference,
        showDetails,
      });
    } catch (_error) {
      // Invalid render inputs must fall back to a full render.
      return "";
    }
  }

  function canReuseCurrentSessionDataRender(options) {
    if (
      options?.allowUnchangedRenderReuse !== true ||
      options?.preserveUiState !== true ||
      options?.sessionChanged === true ||
      options?.transitionDirection
    ) {
      return false;
    }
    const nextKey = buildCurrentSessionDataRenderKey();
    return !!nextKey && nextKey === lastRenderedSessionDataKey;
  }

  function commitCurrentSessionDataRenderKey() {
    lastRenderedSessionDataKey = buildCurrentSessionDataRenderKey();
  }

  function isArchivedCodexSession() {
    return !!(
      model &&
      model.meta &&
      model.meta.historySource === "codex" &&
      model.sessionLocation &&
      model.sessionLocation.archiveState === "archived"
    );
  }

  function normalizeResumeActionSnapshot(value) {
    if (!value || typeof value !== "object") return null;
    const reasons = new Set([
      "available",
      "wrongSource",
      "archived",
      "invalidSessionId",
      "workspaceUntrusted",
      "rootUnverified",
      "unknown",
    ]);
    if (typeof value.available !== "boolean" || !reasons.has(value.reason)) return null;
    if (value.available !== (value.reason === "available")) return null;
    return {
      available: value.available,
      reason: value.reason,
    };
  }

  function normalizeResumeTargetSnapshot(value) {
    if (!value || typeof value !== "object") return null;
    const configuredMethod =
      value.configuredMethod === "extension" || value.configuredMethod === "cli" || value.configuredMethod === "both"
        ? value.configuredMethod
        : null;
    const primaryMethod =
      value.primaryMethod === "extension" || value.primaryMethod === "cli"
        ? value.primaryMethod
        : null;
    const extension = normalizeResumeActionSnapshot(value.extension);
    const cli = normalizeResumeActionSnapshot(value.cli);
    if (!configuredMethod || !primaryMethod || !extension || !cli) return null;
    return {
      configuredMethod,
      primaryMethod,
      extension,
      cli,
    };
  }

  function normalizeResumeSnapshot(value) {
    if (!value || typeof value !== "object") return null;
    const revision = Number(value.revision);
    const codex = normalizeResumeTargetSnapshot(value.codex);
    const claude = normalizeResumeTargetSnapshot(value.claude);
    const antigravity = value.antigravity === undefined ? undefined : normalizeResumeTargetSnapshot(value.antigravity);
    if (!Number.isSafeInteger(revision) || revision <= 0 || !codex || !claude || antigravity === null) return null;
    return {
      revision,
      codex,
      claude,
      antigravity,
    };
  }

  function applyResumePresentationInvalidation(message) {
    const revision = Number(message?.revision);
    if (!Number.isSafeInteger(revision) || revision <= resumeRevision) return;
    resumeRevision = revision;
    const preserveSnapshot = message?.preserveSnapshot === true && resumeSnapshot !== null;
    resumePresentationPending = !preserveSnapshot;
    resumeSessionDataPending = resumeSessionDataPending || message?.sessionDataPending === true;
    if (preserveSnapshot) {
      resumeSnapshot = { ...resumeSnapshot, revision };
    } else if (resumeSessionDataPending) {
      resumeSnapshot = null;
    }
    closeResumeMethodMenu();
    // A preserved snapshot only advances the request revision and does not change presentation.
    if (!preserveSnapshot) updateResumeToolbarSafely();
  }

  function applyResumePresentationInvalidationSafely(message) {
    try {
      applyResumePresentationInvalidation(message);
    } catch {
      resumeSnapshot = null;
      resumePresentationPending = true;
      resumeSessionDataPending = true;
      try {
        closeResumeMethodMenu();
      } catch {
        // Resume menu cleanup is best-effort and must not block the session view.
      }
      try {
        setResumeActionHidden(true);
      } catch {
        // Resume presentation is optional and fails closed.
      }
      scheduleResumeToolbarCompactModeSafely();
    }
  }

  function applyResumeSnapshot(value, options = {}) {
    const normalized = normalizeResumeSnapshot(value);
    if (!normalized) {
      if (
        (options.fromSessionData === true || options.sessionDataComplete === true) &&
        (resumeSessionDataPending || resumeRevision === 0)
      ) {
        resumeSnapshot = null;
        resumePresentationPending = false;
        resumeSessionDataPending = false;
        closeResumeMethodMenu();
      }
      if (options.update !== false) updateResumeToolbarSafely();
      return false;
    }
    if (normalized.revision < resumeRevision) {
      if (options.fromSessionData === true || options.sessionDataComplete === true) {
        resumeSessionDataPending = false;
        resumePresentationPending = false;
        closeResumeMethodMenu();
      }
      if (options.update !== false) updateResumeToolbarSafely();
      return false;
    }
    resumeRevision = normalized.revision;
    resumeSnapshot = normalized;
    resumePresentationPending = false;
    if (options.fromSessionData === true || options.sessionDataComplete === true) {
      resumeSessionDataPending = false;
    }
    closeResumeMethodMenu();
    if (options.update !== false) updateResumeToolbarSafely();
    return true;
  }

  function applyResumeSnapshotSafely(value, options = {}) {
    try {
      return applyResumeSnapshot(value, options);
    } catch {
      resumeSnapshot = null;
      resumePresentationPending = false;
      if (options.fromSessionData === true || options.sessionDataComplete === true) {
        resumeSessionDataPending = false;
      }
      try {
        closeResumeMethodMenu();
      } catch {
        // Resume menu cleanup is best-effort and must not block the session view.
      }
      try {
        setResumeActionHidden(true);
      } catch {
        // Resume presentation is optional and fails closed.
      }
      scheduleResumeToolbarCompactModeSafely();
      return false;
    }
  }

  function getCurrentResumeSource() {
    const source = model?.meta?.historySource;
    return source === "codex" || source === "claude" || source === "antigravity" ? source : null;
  }

  function buildResumeToolbarPresentationKey() {
    try {
      return JSON.stringify({
        version: 1,
        source: getCurrentResumeSource(),
        archived: isArchivedCodexSession(),
        mainline: Boolean(rolloutNoticeToken),
        presentationPending: resumePresentationPending,
        hiddenPendingSessionData: resumeSessionDataPending && !resumeSnapshot,
        snapshot: resumeSnapshot
          ? {
              codex: resumeSnapshot.codex,
              claude: resumeSnapshot.claude,
              antigravity: resumeSnapshot.antigravity,
            }
          : null,
      });
    } catch (_error) {
      // An invalid presentation key safely falls back to the regular toolbar update.
      return "";
    }
  }

  function getResumeMethodPresentation(source, method) {
    const extension = method === "extension";
    if (source === "antigravity") return extension
      ? { label: getRequiredResumeUiText(i18n.resumeInAntigravity), tooltip: getRequiredResumeUiText(i18n.resumeInAntigravityTooltip), icon: RESUME_ICON_SVG }
      : { label: getRequiredResumeUiText(i18n.prepareAntigravityCliResume), tooltip: getRequiredResumeUiText(i18n.prepareAntigravityCliResumeTooltip), icon: TERMINAL_ICON_SVG };
    if (source === "claude") {
      return extension
        ? {
            label: getRequiredResumeUiText(i18n.resumeInClaude),
            tooltip: getRequiredResumeUiText(i18n.resumeInClaudeTooltip),
            icon: RESUME_ICON_SVG,
          }
        : {
            label: getRequiredResumeUiText(i18n.prepareClaudeCliResume),
            tooltip: getRequiredResumeUiText(i18n.prepareClaudeCliResumeTooltip),
            icon: TERMINAL_ICON_SVG,
          };
    }
    return extension
      ? {
          label: getRequiredResumeUiText(i18n.resumeInCodex),
          tooltip: getRequiredResumeUiText(i18n.resumeInCodexTooltip),
          icon: RESUME_ICON_SVG,
        }
      : {
          label: getRequiredResumeUiText(i18n.prepareCodexCliResume),
          tooltip: getRequiredResumeUiText(i18n.prepareCodexCliResumeTooltip),
          icon: TERMINAL_ICON_SVG,
        };
  }

  function getResumeUnavailableTooltip(action, source, method) {
    if (resumePresentationPending) {
      return getRequiredResumeUiText(i18n.resumeUnavailableForSessionTooltip);
    }
    if (action?.reason === "workspaceUntrusted" && method === "cli") {
      return getRequiredResumeUiText(i18n.cliWorkspaceUntrustedTooltip);
    }
    if (source === "antigravity" && action?.reason === "rootUnverified") return getRequiredResumeUiText(method === "cli" ? i18n.antigravityCliNamespaceTooltip : i18n.antigravityExtensionNamespaceTooltip);
    if (action?.reason === "invalidSessionId") {
      if (method === "cli") {
        return getRequiredResumeUiText(i18n.cliInvalidSessionTooltip);
      }
      if (source === "antigravity") return getRequiredResumeUiText(i18n.resumeUnavailableForSessionTooltip);
      return source === "claude"
        ? getRequiredResumeUiText(i18n.claudeExtensionInvalidSessionTooltip)
        : getRequiredResumeUiText(i18n.codexExtensionInvalidSessionTooltip);
    }
    return getRequiredResumeUiText(i18n.resumeUnavailableForSessionTooltip);
  }

  function setResumeActionHidden(hidden) {
    if (resumeActionEl instanceof HTMLElement) resumeActionEl.hidden = hidden;
    if (!(resumeActionEl instanceof HTMLElement) && btnResumeInCodex instanceof HTMLElement) {
      btnResumeInCodex.hidden = hidden;
    }
    if (hidden && btnResumeMenu instanceof HTMLElement) btnResumeMenu.hidden = true;
  }

  function scheduleResumeToolbarCompactModeSafely() {
    try {
      scheduleToolbarCompactMode();
    } catch {
      // Compact layout refresh is best-effort and must not block the session view.
    }
  }

  function updateResumeToolbarSafely() {
    try {
      updateResumeToolbar();
    } catch {
      try {
        closeResumeMethodMenu();
      } catch {
        // Resume menu cleanup is best-effort and must not block the session view.
      }
      try {
        setResumeActionHidden(true);
      } catch {
        // Resume presentation is optional and fails closed.
      }
    }
    scheduleResumeToolbarCompactModeSafely();
  }

  function updateResumeToolbar() {
    const source = getCurrentResumeSource();
    const archivedCodexSession = isArchivedCodexSession();
    if (source === "codex" && rolloutNoticeToken) {
      const available = !rolloutSwitchPending && Boolean(sessionInfoSnapshot) && !resumeSessionDataPending;
      setResumeActionHidden(false);
      if (resumeActionEl instanceof HTMLElement) {
        resumeActionEl.dataset.split = "false";
        resumeActionEl.setAttribute("aria-label", getRequiredResumeUiText(i18n.rolloutSwitch));
      }
      if (btnResumeInCodex instanceof HTMLButtonElement) {
        btnResumeInCodex.hidden = false;
        btnResumeInCodex.disabled = !available;
        btnResumeInCodex.setAttribute("aria-disabled", available ? "false" : "true");
        btnResumeInCodex.dataset.resumeMethod = "mainline";
        setToolbarButtonWithIcon(btnResumeInCodex, getRequiredResumeUiText(i18n.rolloutSwitch), RESUME_ICON_SVG);
        btnResumeInCodex.title = getRequiredResumeUiText(i18n.rolloutSwitchTooltip);
        btnResumeInCodex.setAttribute("aria-label", btnResumeInCodex.title);
      }
      if (btnResumeMenu instanceof HTMLButtonElement) {
        btnResumeMenu.hidden = true;
        btnResumeMenu.setAttribute("aria-expanded", "false");
      }
      closeResumeMethodMenu();
      return;
    }
    if (!source || (resumeSessionDataPending && !resumeSnapshot)) {
      setResumeActionHidden(true);
      return;
    }

    if (archivedCodexSession) {
      const label = getRequiredResumeUiText(i18n.restoreArchived);
      const restoreAvailable = !resumePresentationPending;
      const tooltip = restoreAvailable
        ? getRequiredResumeUiText(i18n.restoreArchivedTooltip)
        : getRequiredResumeUiText(i18n.resumeUnavailableForSessionTooltip);
      setResumeActionHidden(false);
      if (resumeActionEl instanceof HTMLElement) {
        resumeActionEl.dataset.split = "false";
        resumeActionEl.setAttribute("aria-label", getRequiredResumeUiText(i18n.resumeActionsAriaLabel));
      }
      if (btnResumeInCodex instanceof HTMLButtonElement) {
        btnResumeInCodex.hidden = false;
        btnResumeInCodex.disabled = !restoreAvailable;
        btnResumeInCodex.setAttribute("aria-disabled", restoreAvailable ? "false" : "true");
        btnResumeInCodex.dataset.resumeMethod = "restore";
        setToolbarButtonWithIcon(btnResumeInCodex, label, CARD_RESTORE_ICON_SVG);
        btnResumeInCodex.title = tooltip;
        btnResumeInCodex.setAttribute("aria-label", tooltip);
      }
      if (btnResumeMenu instanceof HTMLButtonElement) {
        btnResumeMenu.hidden = true;
        btnResumeMenu.setAttribute("aria-expanded", "false");
      }
      closeResumeMethodMenu();
      return;
    }

    const target = resumeSnapshot?.[source];
    if (
      !target ||
      resumeRevision <= 0 ||
      (
        target.extension.reason === target.cli.reason &&
        (target.extension.reason === "wrongSource" || target.extension.reason === "unknown")
      )
    ) {
      setResumeActionHidden(true);
      return;
    }

    const configuredMethod = target.configuredMethod;
    const split = configuredMethod === "both";
    const primaryMethod = split ? target.primaryMethod : configuredMethod;
    const primaryAction = target[primaryMethod];
    const primaryPresentation = getResumeMethodPresentation(source, primaryMethod);
    const primaryAvailable = primaryAction.available && !resumePresentationPending;
    const primaryTooltip = primaryAvailable
      ? primaryPresentation.tooltip
      : getResumeUnavailableTooltip(primaryAction, source, primaryMethod);
    if (split) {
      for (const method of ["extension", "cli"]) {
        getResumeMethodPresentation(source, method);
        if (!target[method].available || resumePresentationPending) {
          getResumeUnavailableTooltip(target[method], source, method);
        }
      }
    }

    setResumeActionHidden(false);
    if (resumeActionEl instanceof HTMLElement) {
      resumeActionEl.dataset.split = split ? "true" : "false";
      resumeActionEl.setAttribute("aria-label", getRequiredResumeUiText(i18n.resumeActionsAriaLabel));
    }
    if (btnResumeInCodex instanceof HTMLButtonElement) {
      btnResumeInCodex.hidden = false;
      btnResumeInCodex.disabled = !primaryAvailable;
      btnResumeInCodex.setAttribute("aria-disabled", primaryAvailable ? "false" : "true");
      btnResumeInCodex.dataset.resumeMethod = primaryMethod;
      setToolbarButtonWithIcon(
        btnResumeInCodex,
        primaryPresentation.label,
        primaryPresentation.icon,
      );
      btnResumeInCodex.title = primaryTooltip;
      btnResumeInCodex.setAttribute("aria-label", primaryTooltip);
    }

    if (btnResumeMenu instanceof HTMLButtonElement) {
      btnResumeMenu.hidden = !split;
      btnResumeMenu.disabled = resumePresentationPending;
      if (split) {
        const menuLabel = getRequiredResumeUiText(i18n.resumeOtherMethodAriaLabel);
        getRequiredResumeUiText(i18n.resumeMethodMenuAriaLabel);
        setToolbarIconButton(btnResumeMenu, NAV_DOWN_ICON_SVG, menuLabel);
        btnResumeMenu.setAttribute("aria-haspopup", "menu");
        btnResumeMenu.setAttribute(
          "aria-expanded",
          branchChoiceMenuEl?.dataset.menuKind === "resume" ? "true" : "false",
        );
      } else {
        btnResumeMenu.setAttribute("aria-expanded", "false");
        closeResumeMethodMenu();
      }
    }
  }

  function handleResumePrimaryClick() {
    if (getCurrentResumeSource() === "codex" && rolloutNoticeToken) {
      requestSwitchCodexRollout();
      return;
    }
    if (resumePresentationPending) return;
    if (isArchivedCodexSession()) {
      persistCurrentChatOpenPosition({ immediate: true });
      const revealMessageIndex = chatOpenPosition === "lastMessage" ? findTopVisibleMessageIndex() : null;
      vscode.postMessage({
        type: "restoreArchivedSession",
        revealMessageIndex: typeof revealMessageIndex === "number" ? revealMessageIndex : undefined,
      });
      return;
    }
    const source = getCurrentResumeSource();
    const target = source ? resumeSnapshot?.[source] : null;
    if (!source || !target || resumePresentationPending) return;
    const method = target.configuredMethod === "both" ? target.primaryMethod : target.configuredMethod;
    invokeResumeMethod(source, target, method);
  }

  function invokeResumeMethod(source, target, method) {
    if (
      (source !== "codex" && source !== "claude" && source !== "antigravity") ||
      !target ||
      (method !== "extension" && method !== "cli") ||
      (source === "codex" && Boolean(rolloutNoticeToken)) ||
      resumePresentationPending ||
      resumeSnapshot?.revision !== resumeRevision ||
      resumeSnapshot?.[source] !== target ||
      !target[method]?.available
    ) {
      return;
    }
    const split = target.configuredMethod === "both";
    if (!split && target.configuredMethod !== method) return;
    vscode.postMessage({
      type: method === "extension" ? "resumeInSource" : "resumeInCli",
      resumeRevision,
      ...(split ? { origin: "split" } : {}),
    });
  }

  function toggleResumeMethodMenu() {
    if (branchChoiceMenuEl?.dataset.menuKind === "resume") {
      closeBranchOccurrenceMenu();
      return;
    }
    showResumeMethodMenu();
  }

  function showResumeMethodMenu() {
    const source = getCurrentResumeSource();
    if (source === "codex" && rolloutNoticeToken) return;
    const target = source ? resumeSnapshot?.[source] : null;
    if (
      !source ||
      !target ||
      target.configuredMethod !== "both" ||
      resumePresentationPending ||
      !(btnResumeMenu instanceof HTMLButtonElement)
    ) {
      return;
    }

    closeBranchOccurrenceMenu();
    const menu = el("div", {
      id: "resumeMethodMenu",
      className: "branchChoiceMenu branchChoiceMenu-portal resumeMethodMenu",
    });
    menu.dataset.menuKind = "resume";
    menu.setAttribute("role", "menu");
    menu.setAttribute(
      "aria-label",
      getRequiredResumeUiText(i18n.resumeMethodMenuAriaLabel),
    );

    const options = [];
    for (const method of ["extension", "cli"]) {
      const action = target[method];
      const presentation = getResumeMethodPresentation(source, method);
      const available = action.available;
      const tooltip = available
        ? presentation.tooltip
        : getResumeUnavailableTooltip(action, source, method);
      const option = el("button", {
        className: "branchChoiceOption resumeMethodMenuItem",
        type: "button",
        tabIndex: -1,
      });
      option.dataset.interactive = available ? "true" : "false";
      option.dataset.menuNavigable = "true";
      option.setAttribute("role", "menuitem");
      option.setAttribute("aria-disabled", available ? "false" : "true");
      option.setAttribute("aria-label", available ? presentation.label : `${presentation.label}: ${tooltip}`);
      option.title = tooltip;
      const icon = el("span", { className: "resumeMethodMenuIcon" });
      icon.innerHTML = presentation.icon;
      const label = el("span", { className: "resumeMethodMenuLabel" });
      label.textContent = presentation.label;
      option.append(icon, label);
      option.addEventListener("click", () => {
        if (!available) return;
        closeBranchOccurrenceMenuAndRestoreFocus();
        invokeResumeMethod(source, target, method);
      });
      menu.appendChild(option);
      options.push(option);
    }
    document.body.appendChild(menu);
    branchChoiceMenuEl = menu;
    branchChoiceMenuReturnFocus = btnResumeMenu;
    btnResumeMenu.setAttribute("aria-expanded", "true");
    addBranchChoiceViewportListeners();
    menu.addEventListener("keydown", handleBranchChoiceMenuKeydown);
    requestAnimationFrame(() => {
      if (branchChoiceMenuEl !== menu) return;
      positionBranchChoicePortal(menu, btnResumeMenu);
      options[0]?.focus();
    });
    setTimeout(() => {
      if (branchChoiceMenuEl === menu) document.addEventListener("pointerdown", handleBranchChoiceOutside);
    }, 0);
  }

  function closeResumeMethodMenu() {
    if (branchChoiceMenuEl?.dataset.menuKind === "resume") closeBranchOccurrenceMenu();
  }

  function applyTabModeState(state, fromModel = false) {
    if (!state || (state.mode !== "temporary" && state.mode !== "dedicated") ||
        !Number.isSafeInteger(state.revision) || state.revision < tabModeRevision ||
        (!fromModel && model?.fsPath && state.fsPath !== model.fsPath)) return;
    tabMode = state.mode;
    tabModeRevision = state.revision;
    panelKind = normalizePanelKind(state.kind, tabMode === "temporary");
    // Persist only retention here; selection, scroll, and open overlays are untouched.
    if (webviewState?.restore?.fsPath === state.fsPath) {
      webviewState = { ...webviewState, restore: { ...webviewState.restore, kind: panelKind, tabMode } };
      vscode.setState(webviewState);
    }
    updateTabModeButton();
  }

  function updateTabModeButton() {
    if (!(btnTabMode instanceof HTMLButtonElement)) return;
    const dedicated = tabMode === "dedicated";
    // Describe the current state in the tooltip while keeping the accessible action label.
    setToolbarIconButton(btnTabMode, '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.5" fill="none" stroke="currentColor"/><path d="M2 6h12M5 4.2h3" fill="none" stroke="currentColor"/></svg>', dedicated ? i18n.dedicatedTabState : i18n.temporaryTabState, dedicated ? i18n.useTemporaryTab : i18n.useDedicatedTab);
    btnTabMode.setAttribute("aria-pressed", String(dedicated));
    btnTabMode.classList.toggle("isActive", dedicated);
    btnTabMode.disabled = !model?.fsPath || tabModeRevision < 0;
  }

  function updateToolbar() {
    updateTabModeButton();
    applyRolloutNotice({ token: rolloutNoticeToken });
    const isClaudeSession = !!(model && model.meta && model.meta.historySource === "claude");
    const isCodexSession = !!(model && model.meta && model.meta.historySource === "codex");
    updateResumeToolbarSafely();

    const pinLabel = isPinned ? i18n.unpin || localization.defaults.unpin : i18n.pin || localization.defaults.pin;
    const pinTooltip = isPinned
      ? i18n.unpinTooltip || pinLabel
      : i18n.pinTooltip || pinLabel;
    setToolbarIconButton(btnPinToggle, PIN_ICON_SVG, pinTooltip);
    btnPinToggle.setAttribute("aria-pressed", isPinned ? "true" : "false");

    if (btnCustomTitle instanceof HTMLElement) {
      const customTitleLabel = getSafeUiText(i18n.customTitle, localization.defaults.customTitle);
      const customTitleTooltip = getSafeUiText(i18n.customTitleTooltip, customTitleLabel);
      setToolbarIconButton(btnCustomTitle, CUSTOM_TITLE_ICON_SVG, customTitleTooltip);
    }

    const pageSearchLabel = getSafeUiText(i18n.pageSearch, localization.defaults.pageSearch);
    const pageSearchTooltip = getSafeUiText(i18n.pageSearchTooltip, localization.defaults.pageSearchTooltip);
    setToolbarIconButton(btnPageSearch, SEARCH_ICON_SVG, pageSearchTooltip);
    updatePerformanceToolbarButton();
    if (btnAutoRefresh instanceof HTMLElement) {
      const autoRefreshTooltip = getAutoRefreshTooltip(autoRefreshMode);
      btnAutoRefresh.hidden = !autoRefreshAvailable;
      setToolbarIconButton(btnAutoRefresh, AUTO_REFRESH_ICON_SVG, autoRefreshTooltip);
      btnAutoRefresh.dataset.mode = autoRefreshMode;
      btnAutoRefresh.setAttribute("aria-pressed", autoRefreshMode === "off" ? "false" : "true");
    }
    if (btnBranchMap instanceof HTMLButtonElement) {
      const groupCount = branchNavigation && Number.isFinite(branchNavigation.groupCount)
        ? branchNavigation.groupCount
        : 0;
      const noBranches = Boolean(branchNavigation) && !branchNavigationPending && groupCount < 1;
      const branchMapTooltip = noBranches
        ? getSafeUiText(i18n.branchNone, localization.defaults.branchNone)
        : formatTemplate(
            getSafeUiText(i18n.branchMapTooltip, localization.defaults.branchMapTooltip),
            groupCount,
          );
      setToolbarIconButton(btnBranchMap, BRANCH_MAP_ICON_SVG, branchMapTooltip);
      setToolbarCountBadge(
        btnBranchMap,
        groupCount,
        Boolean(branchNavigation) && !branchNavigationPending && groupCount > 0,
      );
      btnBranchMap.hidden = isClaudeAgent || !(isClaudeSession || isCodexSession) || !branchFeatureEnabled;
      btnBranchMap.disabled = branchSwitchPending || branchNavigationPending || !branchNavigation;
      btnBranchMap.setAttribute("aria-disabled", noBranches ? "true" : "false");
      btnBranchMap.setAttribute(
        "aria-expanded",
        branchOverlayOpen ? "true" : "false",
      );
      btnBranchMap.dataset.pending = branchNavigationPending ? "true" : "false";
      btnBranchMap.dataset.unavailable = noBranches ? "true" : "false";
    }
    if (btnClaudeOwner instanceof HTMLButtonElement) {
      btnClaudeOwner.hidden = !isClaudeAgent;
      btnClaudeOwner.textContent = i18n.claudeAgentOwner;
    }
    if (btnAgentRuns instanceof HTMLButtonElement) {
      const ready = agentRunsState === "ready" && agentRunsModel;
      const agentCount = ready ? agentRunsModel.agentCount : 0;
      const label = agentRunsState === "loading"
        ? getSafeUiText(i18n.agentRunsLoading, localization.defaults.agentRunsLoading)
        : agentRunsState === "empty"
          ? getSafeUiText(i18n.agentRunsNone, localization.defaults.agentRunsNone)
        : formatTemplate(
            getSafeUiText(i18n.agentRunsRelatedCount, localization.defaults.agentRunsRelatedCount),
            agentCount,
          );
      setToolbarIconButton(btnAgentRuns, AGENT_RUNS_ICON_SVG, label);
      setToolbarCountBadge(btnAgentRuns, agentCount, Boolean(ready) && agentCount > 0);
      btnAgentRuns.hidden = !(isCodexSession || isClaudeSession) || agentRunsState === "disabled";
      btnAgentRuns.disabled = agentRunsState === "loading";
      btnAgentRuns.setAttribute("aria-disabled", agentRunsState === "empty" ? "true" : "false");
      btnAgentRuns.setAttribute("aria-expanded", agentRunsOverlayOpen ? "true" : "false");
      btnAgentRuns.dataset.pending = agentRunsState === "loading" ? "true" : "false";
      btnAgentRuns.dataset.unavailable = agentRunsState === "empty" ? "true" : "false";
    }

    const markdownLabel = i18n.markdown || localization.defaults.markdown;
    const markdownTooltip = i18n.markdownTooltip || markdownLabel;
    setToolbarIconButton(btnMarkdown, MARKDOWN_ICON_SVG, markdownTooltip);
    const copyResumeLabel = i18n.copyResume || localization.defaults.copyResume;
    // Show a descriptive tooltip so the button intent is clear.
    const copyResumeTooltip = i18n.copyResumeTooltip || copyResumeLabel;
    setToolbarIconButton(btnCopyResume, COPY_ICON_SVG, copyResumeTooltip);
    const scrollTopLabel = i18n.scrollTop || localization.defaults.scrollTop;
    const scrollTopTooltip = i18n.scrollTopTooltip || scrollTopLabel;
    setToolbarIconButton(btnScrollTop, SCROLL_TOP_ICON_SVG, scrollTopTooltip);
    const scrollBottomLabel = i18n.scrollBottom || localization.defaults.scrollBottom;
    const scrollBottomTooltip = i18n.scrollBottomTooltip || scrollBottomLabel;
    setToolbarIconButton(btnScrollBottom, SCROLL_BOTTOM_ICON_SVG, scrollBottomTooltip);
    const reloadLabel = i18n.reload || localization.defaults.reload;
    const reloadTooltip = i18n.reloadTooltip || reloadLabel;
    setToolbarIconButton(btnReload, RELOAD_ICON_SVG, reloadTooltip);
    const detailsLabel = showDetails
      ? i18n.detailsOn || localization.defaults.detailsOn
      : i18n.detailsOff || localization.defaults.detailsOff;
    const detailsTooltip = showDetails
      ? i18n.detailsOnTooltip || detailsLabel
      : i18n.detailsOffTooltip || detailsLabel;
    const detailsIcon = showDetails ? DETAILS_ON_ICON_SVG : DETAILS_OFF_ICON_SVG;
    setToolbarIconButton(btnToggleDetails, detailsIcon, detailsTooltip);
    btnToggleDetails.setAttribute("aria-pressed", showDetails ? "true" : "false");
    updatePathModeToolbarButton();
    if (pageSearchInputEl instanceof HTMLInputElement) {
      const searchPlaceholder = getSafeUiText(i18n.pageSearchPlaceholder, localization.defaults.pageSearchPlaceholder);
      pageSearchInputEl.placeholder = searchPlaceholder;
      pageSearchInputEl.setAttribute("aria-label", searchPlaceholder);
    }
    if (pageSearchTitleEl instanceof HTMLElement) {
      if (pageSearchTitleEl.textContent !== pageSearchLabel) pageSearchTitleEl.textContent = pageSearchLabel;
    }
    renderPageSearchRoleFilters();
    const prevTooltip = getSafeUiText(i18n.pageSearchPrevTooltip, localization.defaults.pageSearchPrevTooltip);
    const nextTooltip = getSafeUiText(i18n.pageSearchNextTooltip, localization.defaults.pageSearchNextTooltip);
    const closeTooltip = getSafeUiText(i18n.pageSearchCloseTooltip, localization.defaults.pageSearchCloseTooltip);
    setToolbarIconButton(btnPageSearchPrev, NAV_UP_ICON_SVG, prevTooltip);
    setToolbarIconButton(btnPageSearchNext, NAV_DOWN_ICON_SVG, nextTooltip);
    setToolbarIconButton(btnPageSearchClose, CLOSE_ICON_SVG, closeTooltip);
    updatePageSearchStatus();
    scheduleToolbarCompactMode();
  }

  function setToolbarButtonWithIcon(button, label, iconSvg) {
    if (!(button instanceof HTMLElement)) return;
    const contentKey = `label:${String(label)}\u0000${String(iconSvg)}`;
    if (toolbarContentKeyByElement.get(button) === contentKey) return;

    const icon = document.createElement("span");
    icon.className = "toolbarBtnIcon";
    icon.innerHTML = iconSvg;

    const text = document.createElement("span");
    text.className = "toolbarBtnLabel";
    text.textContent = label;

    button.replaceChildren(icon, text);
    toolbarContentKeyByElement.set(button, contentKey);
  }

  function setToolbarIconButton(button, iconSvg, tooltip, accessibleLabel = tooltip) {
    if (!(button instanceof HTMLElement)) return;
    const safeTooltip = typeof tooltip === "string" && tooltip.trim() ? tooltip.trim() : "";
    const safeAccessibleLabel = typeof accessibleLabel === "string" && accessibleLabel.trim() ? accessibleLabel.trim() : safeTooltip;
    const contentKey = `icon:${String(iconSvg)}`;
    if (toolbarContentKeyByElement.get(button) !== contentKey) {
      button.innerHTML = iconSvg;
      toolbarContentKeyByElement.set(button, contentKey);
    }
    if (safeTooltip) {
      if (button.title !== safeTooltip) button.title = safeTooltip;
    }
    if (safeAccessibleLabel && button.getAttribute("aria-label") !== safeAccessibleLabel) {
      button.setAttribute("aria-label", safeAccessibleLabel);
    }
  }

  function setToolbarCountBadge(button, count, visible) {
    if (!(button instanceof HTMLElement)) return;
    const existingBadge = Array.from(button.children).find(
      (child) => child instanceof HTMLElement && child.classList.contains("toolbarRelationCountBadge"),
    );
    const safeCount = Number(count);
    if (visible !== true || !Number.isSafeInteger(safeCount) || safeCount < 1) {
      if (existingBadge instanceof HTMLElement) existingBadge.remove();
      return;
    }
    const badge = existingBadge instanceof HTMLElement ? existingBadge : document.createElement("span");
    const label = safeCount > 99 ? "99+" : String(safeCount);
    if (badge.textContent !== label) badge.textContent = label;
    if (!existingBadge) {
      badge.className = "toolbarRelationCountBadge";
      badge.setAttribute("aria-hidden", "true");
      button.appendChild(badge);
    }
  }

  function createBranchControl(group) {
    const control = el("div", {
      className: "branchActionRail",
      role: "group",
      ariaLabel: formatTemplate(
        getSafeUiText(i18n.branchControlLabel, localization.defaults.branchControlLabel),
        group.anchorChatMessageIndex,
      ),
    });
    const previousIndex = (group.currentChoiceIndex - 1 + group.choiceCount) % group.choiceCount;
    const nextIndex = (group.currentChoiceIndex + 1) % group.choiceCount;
    const previous = createBranchIconButton(
      NAV_LEFT_ICON_SVG,
      getSafeUiText(i18n.branchPrevious, localization.defaults.branchPrevious),
      () => requestBranchChoice(group, previousIndex, "previous", previous),
    );
    const positionText = formatTemplate(
      getSafeUiText(i18n.branchPosition, localization.defaults.branchPosition),
      group.currentChoiceIndex + 1,
      group.choiceCount,
    );
    const chooseHistoryLabel = getSafeUiText(i18n.branchChooseHistory, localization.defaults.branchChooseHistory);
    const position = el("button", {
      type: "button",
      className: "branchControlPosition branchControlPositionButton",
      ariaLabel: chooseHistoryLabel + " ・ " + positionText,
      title: chooseHistoryLabel,
    });
    position.textContent = positionText;
    position.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!branchNavigationPending && !branchSwitchPending) showBranchChoiceList(group, position);
    });
    const next = createBranchIconButton(
      NAV_RIGHT_ICON_SVG,
      getSafeUiText(i18n.branchNext, localization.defaults.branchNext),
      () => requestBranchChoice(group, nextIndex, "next", next),
    );
    const list = createBranchIconButton(
      BRANCH_MAP_ICON_SVG,
      getSafeUiText(i18n.branchMap, localization.defaults.branchMap),
      () => openBranchOverlay(list, group.id),
    );
    control.append(previous, position, next, list);
    attachBranchChoicePreview(previous, group, previousIndex, "previous");
    attachBranchChoicePreview(next, group, nextIndex, "next");
    control.dataset.branchGroupId = group.id;
    control.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      if (event.key === "ArrowLeft") requestBranchChoice(group, previousIndex, "previous", previous);
      else requestBranchChoice(group, nextIndex, "next", next);
    });
    attachBranchSwipe(control, group, previousIndex, nextIndex, previous, next);
    for (const button of control.querySelectorAll("button")) {
      button.disabled = branchNavigationPending || branchSwitchPending;
    }
    return control;
  }

  // Compare the normalized data rendered by inline rails; overlay-only changes do not rebuild the timeline.
  function areSameBranchTimelineGroupMaps(left, right) {
    if (!(left instanceof Map) || !(right instanceof Map) || left.size !== right.size) return false;
    for (const [anchor, rightGroup] of right) {
      const leftGroup = left.get(anchor);
      if (!areSameBranchTimelineGroups(leftGroup, rightGroup)) return false;
    }
    return true;
  }

  function areSameBranchTimelineGroups(left, right) {
    if (!left || !right) return left === right;
    return (
      left.id === right.id &&
      left.anchorChatMessageIndex === right.anchorChatMessageIndex &&
      left.currentChoiceIndex === right.currentChoiceIndex &&
      left.choiceCount === right.choiceCount &&
      areSameBranchTimelineChoices(left.choices, right.choices)
    );
  }

  function areSameBranchTimelineChoices(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < right.length; index += 1) {
      const leftChoice = left[index];
      const rightChoice = right[index];
      if (
        !leftChoice ||
        !rightChoice ||
        leftChoice.id !== rightChoice.id ||
        leftChoice.choiceIndex !== rightChoice.choiceIndex ||
        leftChoice.preview !== rightChoice.preview ||
        leftChoice.occurrenceCount !== rightChoice.occurrenceCount ||
        !areSameBranchTimelineOccurrences(leftChoice.occurrences, rightChoice.occurrences)
      ) {
        return false;
      }
    }
    return true;
  }

  function areSameBranchTimelineOccurrences(left, right) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < right.length; index += 1) {
      const leftOccurrence = left[index];
      const rightOccurrence = right[index];
      if (
        !leftOccurrence ||
        !rightOccurrence ||
        leftOccurrence.id !== rightOccurrence.id ||
        leftOccurrence.sessionLabel !== rightOccurrence.sessionLabel ||
        leftOccurrence.isCurrent !== rightOccurrence.isCurrent ||
        leftOccurrence.isBookmarked !== rightOccurrence.isBookmarked ||
        leftOccurrence.hasTags !== rightOccurrence.hasTags ||
        leftOccurrence.hasNote !== rightOccurrence.hasNote ||
        !areSameBranchTimelineAnchors(leftOccurrence.historyFirst, rightOccurrence.historyFirst) ||
        !areSameBranchTimelineAnchors(leftOccurrence.preBranch, rightOccurrence.preBranch) ||
        !areSameBranchTimelineAnchors(leftOccurrence.branchStart, rightOccurrence.branchStart) ||
        !areSameBranchTimelineAnchors(leftOccurrence.historyEnd, rightOccurrence.historyEnd)
      ) {
        return false;
      }
    }
    return true;
  }

  function areSameBranchTimelineAnchors(left, right) {
    if (!left || !right) return left === right;
    return (
      left.role === right.role &&
      left.chatMessageIndex === right.chatMessageIndex &&
      left.timestampIso === right.timestampIso &&
      left.preview === right.preview
    );
  }

  function renderBranchTimelinePreservingViewState() {
    const scrollAnchor = captureTimelineScrollAnchor();
    queuePageSearchContentMutationRefresh(
      pageSearchContentRevision,
      buildActivePageSearchRefreshOptions({
        preserveIndex: true,
        reveal: false,
        fallbackToNearest: true,
      }),
    );
    render();
    restoreBranchTimelineScrollAnchorAfterRender(scrollAnchor);
  }

  function restoreBranchTimelineScrollAnchorAfterRender(scrollAnchor) {
    if (!scrollAnchor) return;
    const restore = () => restoreTimelineScrollAnchorAfterLayout(scrollAnchor);
    if (renderAfterCurrentFrame) {
      // Run after page-search expansion callbacks so the original visual anchor wins.
      renderAfterCurrentCallbacks.push(restore);
      return;
    }
    restore();
  }

  function createBranchIconButton(iconSvg, label, onClick, className = "branchIconButton") {
    const button = el("button", { type: "button", className, ariaLabel: label, title: label });
    button.innerHTML = iconSvg;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  function requestBranchChoice(group, choiceOrIndex, direction, anchor, targetKind = "branchStart") {
    if (branchNavigationPending || branchSwitchPending || !group || !Array.isArray(group.choices)) return;
    const choice = findBranchChoice(group, choiceOrIndex);
    if (!choice || !Array.isArray(choice.occurrences) || choice.occurrences.length === 0) return;
    if (choice.occurrences.length === 1 && choice.occurrenceCount <= 1) {
      postBranchSwitch(group, choice, choice.occurrences[0], direction, targetKind);
      return;
    }
    showBranchOccurrenceMenu(group, choice, direction, anchor, targetKind);
  }

  function findBranchChoice(group, choiceOrIndex) {
    if (!group || !Array.isArray(group.choices)) return null;
    return typeof choiceOrIndex === "number"
      ? group.choices.find((candidate) => candidate.choiceIndex === choiceOrIndex) || null
      : choiceOrIndex || null;
  }

  function postBranchSwitch(group, choice, occurrence, direction, targetKind = "branchStart") {
    if (branchNavigationPending || branchSwitchPending) return;
    closeBranchOccurrenceMenu();
    branchSwitchRequestId += 1;
    branchSwitchPendingRequestId = branchSwitchRequestId;
    branchSwitchPending = true;
    updateBranchControlDisabledState();
    vscode.postMessage({
      type: "switchClaudeBranch",
      requestId: branchSwitchPendingRequestId,
      generation: branchNavigation?.generation,
      groupId: group.id,
      choiceId: choice.id,
      occurrenceId: occurrence.id,
      direction,
      targetKind,
    });
  }

  function showBranchOccurrenceMenu(group, choice, direction, anchor, targetKind = "branchStart") {
    if (branchNavigationPending || branchSwitchPending) return;
    closeBranchOccurrenceMenu();
    const menu = el("div", {
      className: "branchChoiceMenu",
      role: "menu",
      ariaLabel: getSafeUiText(i18n.branchChooseSession, localization.defaults.branchChooseSession),
    });
    menu.dataset.menuKind = "branch";
    const firstOccurrence = choice.occurrences[0];
    if (firstOccurrence?.branchStart) {
      const choicePosition = formatTemplate(
        getSafeUiText(i18n.branchPosition, localization.defaults.branchPosition),
        choice.choiceIndex + 1,
        group.choiceCount,
      );
      menu.appendChild(createBranchChoiceContext(choice, firstOccurrence, choicePosition));
    }
    const optionList = el("div", { className: "branchChoiceOptions" });
    for (const [occurrenceIndex, occurrence] of choice.occurrences.entries()) {
      optionList.appendChild(createBranchOccurrenceOption({
        choice,
        occurrence,
        occurrenceIndex,
        interactive: true,
        menuItem: true,
        onSelect: () => postBranchSwitch(group, choice, occurrence, direction, targetKind),
      }));
    }
    if (choice.occurrenceCount > choice.occurrences.length) {
      optionList.appendChild(createBranchChoicePartial());
    }
    menu.appendChild(optionList);
    const host = anchor instanceof HTMLElement ? anchor.closest(".branchActionRail, .branchTreeNode") : null;
    const treeHost = host instanceof HTMLElement && host.classList.contains("branchTreeNode");
    if (treeHost && branchOverlayRootEl instanceof HTMLElement) {
      menu.classList.add("branchChoiceMenu-portal");
      branchOverlayRootEl.appendChild(menu);
    } else {
      (host instanceof HTMLElement ? host : document.body).appendChild(menu);
    }
    branchChoiceMenuEl = menu;
    branchChoiceMenuReturnFocus = anchor instanceof HTMLElement ? anchor : null;
    addBranchChoiceViewportListeners();
    menu.addEventListener("keydown", handleBranchChoiceMenuKeydown);
    requestAnimationFrame(() => {
      if (treeHost && anchor instanceof HTMLElement) positionBranchChoicePortal(menu, anchor);
      menu.querySelector('[role="menuitem"][data-interactive="true"]')?.focus();
    });
    setTimeout(() => {
      if (branchChoiceMenuEl === menu) document.addEventListener("pointerdown", handleBranchChoiceOutside);
    }, 0);
  }

  function createBranchChoiceStatus(iconSvg, label) {
    const status = el("span", { className: "branchChoiceStatus", title: label });
    status.setAttribute("aria-hidden", "true");
    status.innerHTML = iconSvg;
    return status;
  }

  function showBranchChoiceList(group, anchor) {
    if (branchNavigationPending || branchSwitchPending || !group || !Array.isArray(group.choices)) return;
    closeBranchOccurrenceMenu();
    const menu = el("div", {
      className: "branchChoiceMenu branchChoiceMenu-portal branchChoiceList",
      role: "menu",
      ariaLabel: getSafeUiText(i18n.branchChooseHistory, localization.defaults.branchChooseHistory),
    });
    menu.dataset.menuKind = "branch";
    const orderedChoices = group.choices.slice().sort((left, right) => left.choiceIndex - right.choiceIndex);
    for (const choice of orderedChoices) {
      if (!Array.isArray(choice.occurrences) || choice.occurrences.length === 0) continue;
      const choicePosition = formatTemplate(
        getSafeUiText(i18n.branchPosition, localization.defaults.branchPosition),
        choice.choiceIndex + 1,
        group.choiceCount,
      );
      const section = el("div", { className: "branchChoiceGroup", role: "group", ariaLabel: choicePosition });
      section.appendChild(createBranchChoiceContext(choice, choice.occurrences[0], choicePosition));
      const optionList = el("div", { className: "branchChoiceOptions" });
      for (const [occurrenceIndex, occurrence] of choice.occurrences.entries()) {
        optionList.appendChild(createBranchOccurrenceOption({
          choice,
          occurrence,
          occurrenceIndex,
          interactive: !occurrence.isCurrent,
          menuItem: true,
          onSelect: () => postBranchSwitch(group, choice, occurrence, "direct", "branchStart"),
        }));
      }
      if (choice.occurrenceCount > choice.occurrences.length) optionList.appendChild(createBranchChoicePartial());
      section.appendChild(optionList);
      menu.appendChild(section);
    }
    if (group.choiceCount > orderedChoices.length) menu.appendChild(createBranchChoicePartial());
    document.body.appendChild(menu);
    branchChoiceMenuEl = menu;
    branchChoiceMenuReturnFocus = anchor instanceof HTMLElement ? anchor : null;
    addBranchChoiceViewportListeners();
    menu.addEventListener("keydown", handleBranchChoiceMenuKeydown);
    requestAnimationFrame(() => {
      if (anchor instanceof HTMLElement) positionBranchChoicePortal(menu, anchor);
      menu.querySelector('[role="menuitem"][data-interactive="true"]')?.focus();
    });
    setTimeout(() => {
      if (branchChoiceMenuEl === menu) document.addEventListener("pointerdown", handleBranchChoiceOutside);
    }, 0);
  }

  function createBranchChoiceContext(choice, occurrence, positionText = "") {
    const context = el("div", { className: "branchChoiceContext" });
    const heading = el("span", { className: "branchChoiceContextHeading" });
    const position = el("span", { className: "branchChoiceNumber" });
    position.textContent = positionText;
    const contextPreview = el("span", { className: "branchChoiceContextPreview" });
    contextPreview.textContent = choice?.preview || occurrence?.branchStart?.preview || "";
    contextPreview.title = contextPreview.textContent;
    heading.append(position, contextPreview);
    const contextMeta = el("span", { className: "branchChoiceContextMeta" });
    contextMeta.textContent = occurrence?.branchStart
      ? getSafeUiText(i18n.branchDestination, localization.defaults.branchDestination) + " ・ " + formatBranchAnchor(occurrence.branchStart)
      : "";
    contextMeta.title = contextMeta.textContent;
    context.append(heading, contextMeta);
    return context;
  }

  function createBranchOccurrenceOption({
    choice,
    occurrence,
    occurrenceIndex,
    interactive,
    menuItem,
    onSelect,
  }) {
    const staticClassName = menuItem
      ? "branchChoiceOption branchChoiceOption-static"
      : "branchChoiceOption branchChoiceOption-preview";
    const option = interactive
      ? el("button", { type: "button", className: "branchChoiceOption" })
      : el("div", { className: staticClassName });
    option.dataset.interactive = interactive ? "true" : "false";
    if (menuItem) option.setAttribute("role", "menuitem");
    if (!interactive && menuItem) {
      option.setAttribute("aria-disabled", "true");
      option.setAttribute("tabindex", "-1");
    }
    if (occurrence.isCurrent) {
      option.dataset.current = "true";
      if (interactive || menuItem) option.setAttribute("aria-current", "true");
    }
    const content = el("span", { className: "branchChoiceOptionContent" });
    const accessibleLabels = [];
    accessibleLabels.push(
      occurrence.branchStart
        ? getSafeUiText(i18n.branchDestination, localization.defaults.branchDestination) + " ・ " + formatBranchAnchor(occurrence.branchStart)
        : "",
      choice.preview || occurrence.branchStart?.preview || "",
    );
    const heading = el("span", { className: "branchChoiceOptionHeading" });
    if (occurrence.isCurrent) {
      const currentLabel = getSafeUiText(i18n.branchCurrent, localization.defaults.branchCurrent);
      const current = el("span", { className: "branchChoiceCurrent" });
      current.textContent = currentLabel;
      heading.appendChild(current);
      accessibleLabels.push(currentLabel);
    }
    if (choice.occurrenceCount > 1) {
      const ordinal = el("span", { className: "branchChoiceOrdinal" });
      ordinal.textContent = formatTemplate(
        getSafeUiText(i18n.branchOccurrencePosition, localization.defaults.branchOccurrencePosition),
        occurrenceIndex + 1,
        choice.occurrenceCount,
      );
      heading.appendChild(ordinal);
      accessibleLabels.push(ordinal.textContent);
    }
    const historyKindLabel = occurrence.historyKind === "beforeEdit" ? i18n.branchBeforeEdit
      : occurrence.historyKind === "afterEdit" ? i18n.branchAfterEdit
        : occurrence.historyKind === "fork" ? i18n.branchFork : "";
    if (typeof historyKindLabel === "string" && historyKindLabel) {
      const kindLabel = el("span", { className: "branchChoiceOrdinal" });
      kindLabel.textContent = historyKindLabel;
      heading.appendChild(kindLabel);
      accessibleLabels.push(historyKindLabel);
    }
    if (heading.childElementCount > 0) content.appendChild(heading);
    const historyEnd = occurrence.historyEnd;
    const title = el("span", { className: "branchChoiceTitle" });
    title.textContent = historyEnd?.preview
      || occurrence.sessionLabel
      || occurrence.branchStart?.preview
      || getSafeUiText(i18n.branchUnknownSession, localization.defaults.branchUnknownSession);
    title.title = title.textContent;
    const footer = el("span", { className: "branchChoiceFooter" });
    const meta = el("span", { className: "branchChoiceMeta" });
    const displayAnchor = historyEnd || occurrence.branchStart;
    const displayLabel = historyEnd
      ? getSafeUiText(i18n.branchEnd, localization.defaults.branchEnd)
      : getSafeUiText(i18n.branchDestination, localization.defaults.branchDestination);
    meta.textContent = displayAnchor ? displayLabel + " ・ " + formatBranchAnchor(displayAnchor) : "";
    meta.title = meta.textContent;
    const statuses = el("span", { className: "branchChoiceStatuses" });
    const statusLabels = [];
    if (occurrence.isBookmarked) {
      const label = getSafeUiText(i18n.branchBookmark, localization.defaults.branchBookmark);
      statuses.appendChild(createBranchChoiceStatus(BOOKMARK_ICON_SVG, label));
      statusLabels.push(label);
    }
    if (occurrence.hasTags) {
      const label = getSafeUiText(i18n.branchTags, localization.defaults.branchTags);
      statuses.appendChild(createBranchChoiceStatus(TAG_ICON_SVG, label));
      statusLabels.push(label);
    }
    if (occurrence.hasNote) {
      const label = getSafeUiText(i18n.branchNote, localization.defaults.branchNote);
      statuses.appendChild(createBranchChoiceStatus(NOTE_ICON_SVG, label));
      statusLabels.push(label);
    }
    footer.append(meta, statuses);
    content.append(title, footer);
    option.appendChild(content);
    accessibleLabels.push(title.textContent, meta.textContent, ...statusLabels);
    if (interactive) {
      const actionLabel = getSafeUiText(i18n.branchOpenInChat, localization.defaults.branchOpenInChat);
      const action = el("span", { className: "branchChoiceAction", title: actionLabel });
      action.setAttribute("aria-hidden", "true");
      action.innerHTML = PATCH_JUMP_ICON_SVG;
      option.appendChild(action);
      accessibleLabels.push(actionLabel);
      option.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelect?.();
      });
    }
    if (interactive || menuItem) {
      option.setAttribute("aria-label", accessibleLabels.filter(Boolean).join(" ・ "));
    }
    return option;
  }

  function createBranchChoicePartial() {
    const partial = el("p", { className: "branchChoicePartial" });
    partial.textContent = getSafeUiText(i18n.branchOccurrencePartial, localization.defaults.branchOccurrencePartial);
    return partial;
  }

  function handleBranchChoiceMenuKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeBranchOccurrenceMenuAndRestoreFocus();
      return;
    }
    const menuKind = branchChoiceMenuEl?.dataset.menuKind;
    const compactActionMenu = menuKind === "resume" || menuKind === "mermaidSave";
    if (compactActionMenu && event.key === "Tab") {
      event.preventDefault();
      const anchor = branchChoiceMenuReturnFocus;
      const backwards = event.shiftKey;
      closeBranchOccurrenceMenu();
      if (menuKind === "resume") focusAdjacentToolbarControl(anchor, backwards);
      else focusAdjacentMermaidControl(anchor, backwards);
      return;
    }
    if (
      compactActionMenu &&
      (event.key === "Enter" || event.key === " ") &&
      document.activeElement?.getAttribute?.("aria-disabled") === "true"
    ) {
      event.preventDefault();
      return;
    }
    const navigationKeys = compactActionMenu
      ? new Set(["ArrowDown", "ArrowUp", "Home", "End"])
      : new Set(["ArrowDown", "ArrowUp"]);
    if (!navigationKeys.has(event.key)) return;
    const menuItems = Array.from(
      branchChoiceMenuEl?.querySelectorAll(
        compactActionMenu
          ? '[role^="menuitem"][data-menu-navigable="true"]'
          : '[role="menuitem"][data-interactive="true"]',
      ) || [],
    );
    if (menuItems.length === 0) return;
    event.preventDefault();
    const currentIndex = menuItems.indexOf(document.activeElement);
    if (event.key === "Home") {
      menuItems[0]?.focus();
      return;
    }
    if (event.key === "End") {
      menuItems[menuItems.length - 1]?.focus();
      return;
    }
    const offset = event.key === "ArrowDown" ? 1 : -1;
    menuItems[(currentIndex + offset + menuItems.length) % menuItems.length]?.focus();
  }

  function focusAdjacentToolbarControl(anchor, backwards) {
    if (!(toolbarEl instanceof HTMLElement)) {
      if (anchor instanceof HTMLElement && anchor.isConnected) anchor.focus();
      return;
    }
    const controls = Array.from(toolbarEl.querySelectorAll("button")).filter((button) => {
      if (!(button instanceof HTMLButtonElement) || button.hidden || button.disabled) return false;
      return button.getClientRects().length > 0;
    });
    const anchorIndex = controls.indexOf(anchor);
    const targetIndex = anchorIndex + (backwards ? -1 : 1);
    const target = controls[targetIndex];
    if (target instanceof HTMLElement) {
      target.focus();
    } else if (anchor instanceof HTMLElement && anchor.isConnected) {
      anchor.focus();
    }
  }

  function focusAdjacentMermaidControl(anchor, backwards) {
    if (!(anchor instanceof HTMLElement) || !anchor.isConnected) return;
    const group = anchor.closest(".mermaidActions, .mermaidPaneControls");
    if (!(group instanceof HTMLElement)) {
      anchor.focus();
      return;
    }
    const controls = Array.from(group.querySelectorAll("button, select")).filter((control) => {
      if (!(control instanceof HTMLElement)) return false;
      if ("disabled" in control && control.disabled) return false;
      return control.getClientRects().length > 0;
    });
    const anchorIndex = controls.indexOf(anchor);
    const target = controls[anchorIndex + (backwards ? -1 : 1)];
    if (target instanceof HTMLElement) target.focus();
    else anchor.focus();
  }

  function attachBranchChoicePreview(button, group, choiceIndex, direction) {
    const choice = findBranchChoice(group, choiceIndex);
    if (!(button instanceof HTMLElement)
      || !choice
      || !Array.isArray(choice.occurrences)
      || choice.occurrences.length === 0) return;
    button.removeAttribute("title");
    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch") return;
      cancelBranchChoicePreviewClose();
      scheduleBranchChoicePreview(group, choice, direction, button);
    });
    button.addEventListener("pointerleave", scheduleBranchChoicePreviewClose);
    button.addEventListener("focus", () => showBranchChoicePreview(group, choice, direction, button));
    button.addEventListener("blur", scheduleBranchChoicePreviewClose);
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeBranchChoicePreview();
    });
  }

  function scheduleBranchChoicePreview(group, choice, direction, anchor) {
    if (branchChoicePreviewEl instanceof HTMLElement && branchChoicePreviewAnchor === anchor) return;
    closeBranchChoicePreview();
    branchChoicePreviewTimer = window.setTimeout(() => {
      branchChoicePreviewTimer = 0;
      showBranchChoicePreview(group, choice, direction, anchor);
    }, BRANCH_CHOICE_PREVIEW_DELAY_MS);
  }

  function showBranchChoicePreview(group, choice, direction, anchor) {
    if (
      branchNavigationPending ||
      branchSwitchPending ||
      branchChoiceMenuEl instanceof HTMLElement ||
      !(anchor instanceof HTMLElement)
    ) {
      return;
    }
    const occurrences = Array.isArray(choice?.occurrences) ? choice.occurrences : [];
    if (occurrences.length === 0) return;
    hideTurnQuotaTooltip();
    closeBranchChoicePreview();
    const hasMultipleOccurrences = choice.occurrenceCount > 1 || occurrences.length > 1;
    const actionLabel = hasMultipleOccurrences
      ? getSafeUiText(i18n.branchChooseSession, localization.defaults.branchChooseSession)
      : getSafeUiText(i18n.branchOpenInChat, localization.defaults.branchOpenInChat);
    const choicePosition = formatTemplate(
      getSafeUiText(i18n.branchPosition, localization.defaults.branchPosition),
      choice.choiceIndex + 1,
      group.choiceCount,
    );
    const preview = el("div", {
      id: "branchChoicePreview",
      className: "branchChoiceMenu branchChoiceMenu-portal branchChoicePreview",
      role: "group",
      ariaLabel: actionLabel + " ・ " + choicePosition,
    });
    const optionList = el("div", { className: "branchChoiceOptions" });
    for (const [occurrenceIndex, occurrence] of occurrences.entries()) {
      const option = createBranchOccurrenceOption({
        choice,
        occurrence,
        occurrenceIndex,
        interactive: true,
        menuItem: false,
        onSelect: () => postBranchSwitch(group, choice, occurrence, direction),
      });
      option.tabIndex = -1;
      optionList.appendChild(option);
    }
    if (choice.occurrenceCount > occurrences.length) optionList.appendChild(createBranchChoicePartial());
    preview.append(createBranchChoiceContext(choice, occurrences[0], choicePosition), optionList);
    preview.addEventListener("pointerenter", cancelBranchChoicePreviewClose);
    preview.addEventListener("pointerleave", scheduleBranchChoicePreviewClose);
    document.body.appendChild(preview);
    branchChoicePreviewEl = preview;
    branchChoicePreviewAnchor = anchor;
    addBranchChoiceViewportListeners();
    document.addEventListener("keydown", handleBranchChoicePreviewKeydown);
    anchor.setAttribute("aria-describedby", preview.id);
    requestAnimationFrame(() => {
      if (branchChoicePreviewEl === preview) positionBranchChoicePortal(preview, anchor);
    });
  }

  function closeBranchChoicePreview() {
    if (branchChoicePreviewTimer) window.clearTimeout(branchChoicePreviewTimer);
    branchChoicePreviewTimer = 0;
    cancelBranchChoicePreviewClose();
    if (branchChoicePreviewAnchor instanceof HTMLElement
      && branchChoicePreviewAnchor.getAttribute("aria-describedby") === "branchChoicePreview") {
      branchChoicePreviewAnchor.removeAttribute("aria-describedby");
    }
    branchChoicePreviewAnchor = null;
    if (branchChoicePreviewEl instanceof HTMLElement) branchChoicePreviewEl.remove();
    branchChoicePreviewEl = null;
    document.removeEventListener("keydown", handleBranchChoicePreviewKeydown);
    if (!(branchChoiceMenuEl instanceof HTMLElement)) removeBranchChoiceViewportListeners();
  }

  function handleBranchChoicePreviewKeydown(event) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeBranchChoicePreview();
  }

  function scheduleBranchChoicePreviewClose() {
    if (branchChoicePreviewTimer) window.clearTimeout(branchChoicePreviewTimer);
    branchChoicePreviewTimer = 0;
    cancelBranchChoicePreviewClose();
    branchChoicePreviewCloseTimer = window.setTimeout(() => {
      branchChoicePreviewCloseTimer = 0;
      closeBranchChoicePreview();
    }, BRANCH_CHOICE_PREVIEW_CLOSE_DELAY_MS);
  }

  function cancelBranchChoicePreviewClose() {
    if (branchChoicePreviewCloseTimer) window.clearTimeout(branchChoicePreviewCloseTimer);
    branchChoicePreviewCloseTimer = 0;
  }

  function addBranchChoiceViewportListeners() {
    window.addEventListener("resize", closeBranchOccurrenceMenu);
    document.addEventListener("scroll", handleBranchChoiceViewportScroll, true);
  }

  function removeBranchChoiceViewportListeners() {
    window.removeEventListener("resize", closeBranchOccurrenceMenu);
    document.removeEventListener("scroll", handleBranchChoiceViewportScroll, true);
  }

  function handleBranchChoiceViewportScroll(event) {
    if ((branchChoiceMenuEl instanceof HTMLElement && branchChoiceMenuEl.contains(event.target))
      || (branchChoicePreviewEl instanceof HTMLElement && branchChoicePreviewEl.contains(event.target))) return;
    closeBranchOccurrenceMenu();
  }

  function resolveBranchOccurrenceAnchor(occurrence, targetKind) {
    if (!occurrence) return null;
    if (targetKind === "historyFirst") return occurrence.historyFirst || null;
    if (targetKind === "preBranch") return occurrence.preBranch || null;
    if (targetKind === "historyEnd") return occurrence.historyEnd || null;
    return occurrence.branchStart || null;
  }

  function positionBranchChoicePortal(menu, anchor) {
    if (!(menu instanceof HTMLElement) || !(anchor instanceof HTMLElement)) return;
    const rect = anchor.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(
      Math.max(margin, rect.right - menu.offsetWidth),
      Math.max(margin, window.innerWidth - menu.offsetWidth - margin),
    );
    const below = rect.bottom + 5;
    const top = below + menu.offsetHeight <= window.innerHeight - margin
      ? below
      : Math.max(margin, rect.top - menu.offsetHeight - 5);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
  }

  function handleBranchChoiceOutside(event) {
    const compactActionMenu =
      branchChoiceMenuEl?.dataset.menuKind === "resume" ||
      branchChoiceMenuEl?.dataset.menuKind === "mermaidSave";
    if (
      compactActionMenu &&
      branchChoiceMenuReturnFocus instanceof HTMLElement &&
      branchChoiceMenuReturnFocus.contains(event.target)
    ) {
      return;
    }
    if (branchChoiceMenuEl instanceof HTMLElement && !branchChoiceMenuEl.contains(event.target)) {
      closeBranchOccurrenceMenu();
    }
  }

  function closeBranchOccurrenceMenuAndRestoreFocus() {
    const returnFocus = branchChoiceMenuReturnFocus;
    closeBranchOccurrenceMenu();
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus();
  }

  function closeBranchOccurrenceMenu() {
    const compactActionMenu =
      branchChoiceMenuEl?.dataset.menuKind === "resume" ||
      branchChoiceMenuEl?.dataset.menuKind === "mermaidSave";
    const returnFocus = branchChoiceMenuReturnFocus;
    closeBranchChoicePreview();
    document.removeEventListener("pointerdown", handleBranchChoiceOutside);
    removeBranchChoiceViewportListeners();
    if (branchChoiceMenuEl instanceof HTMLElement) branchChoiceMenuEl.remove();
    branchChoiceMenuEl = null;
    branchChoiceMenuReturnFocus = null;
    if (compactActionMenu && returnFocus instanceof HTMLElement) {
      returnFocus.setAttribute("aria-expanded", "false");
    }
  }

  function updateBranchControlDisabledState() {
    const pending = branchNavigationPending || branchSwitchPending || branchOverlayPagePending;
    for (const button of document.querySelectorAll(
      ".branchActionRail button, .branchTreeNavigateButton, .branchTreeNode-collapsed .branchTreeNodePrimary, .branchOverlayPageButton",
    )) {
      if (!(button instanceof HTMLButtonElement)) continue;
      const requiresCursor = button.matches(".branchTreeNode-collapsed .branchTreeNodePrimary");
      button.disabled = pending || (requiresCursor && button.dataset.branchTreeCursorAvailable !== "true");
    }
    if (btnBranchMap instanceof HTMLButtonElement) {
      const groupCount = Number(branchNavigation?.groupCount) || 0;
      const noBranches = Boolean(branchNavigation) && !branchNavigationPending && groupCount < 1;
      btnBranchMap.disabled = branchSwitchPending || branchNavigationPending || !branchNavigation;
      btnBranchMap.setAttribute("aria-disabled", noBranches ? "true" : "false");
      btnBranchMap.dataset.unavailable = noBranches ? "true" : "false";
    }
  }

  function isAgentRunsRevision(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }

  function strictAgentRunsToken(value) {
    return typeof value === "string" && normalizeAgentRunToken(value) === value ? value : "";
  }

  function normalizeAgentRunsV2Nodes(rawNodes) {
    if (!Array.isArray(rawNodes) || rawNodes.length > MAX_AGENT_RUN_NODES) return null;
    const nodes = [];
    const stringFields = { title: 320, taskLabel: 160, agentRole: 120, started: 80, lastActivity: 80 };
    const booleanFields = ["titleIsCustom", "isCurrent", "isSubagent", "unavailableParent", "isPinned", "isBookmarked", "hasTags", "hasNote"];
    for (const raw of rawNodes) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const id = strictAgentRunsToken(raw.id);
      if (!id || !isAgentRunsRevision(raw.orderIndex) || !isAgentRunsRevision(raw.directChildCount)) return null;
      const node = { id, orderIndex: raw.orderIndex, directChildCount: raw.directChildCount };
      for (const field of ["parentId", "navigationTarget", "actionTarget"]) {
        if (raw[field] !== undefined && raw[field] !== "" && !strictAgentRunsToken(raw[field])) return null;
        node[field] = raw[field] || "";
      }
      for (const [field, max] of Object.entries(stringFields)) {
        const value = raw[field];
        if (typeof value !== "string" || value.length > max || /[\u0000-\u001f\u007f]/u.test(value)) return null;
        node[field] = value;
      }
      for (const field of booleanFields) {
        if (typeof raw[field] !== "boolean") return null;
        node[field] = raw[field];
      }
      if ((node.isCurrent || node.unavailableParent) && node.navigationTarget) return null;
      if (node.unavailableParent && (node.actionTarget || node.isCurrent)) return null;
      nodes.push(node);
    }
    return nodes;
  }

  // Validate the complete union before committing a page, including formerly pending edges.
  function validateAgentRunsV2Union(nodes, totalNodeCount, omittedCount) {
    if (!isAgentRunsRevision(totalNodeCount) || !isAgentRunsRevision(omittedCount) ||
      totalNodeCount < nodes.length || omittedCount !== totalNodeCount - nodes.length) return false;
    const byId = new Map();
    const orders = new Set();
    const targets = new Set();
    let currentCount = 0;
    for (const node of nodes) {
      if (byId.has(node.id) || orders.has(node.orderIndex) || node.orderIndex >= totalNodeCount) return false;
      byId.set(node.id, node);
      orders.add(node.orderIndex);
      if (node.isCurrent) currentCount += 1;
      for (const target of [node.navigationTarget, node.actionTarget]) {
        if (!target) continue;
        if (targets.has(target)) return false;
        targets.add(target);
      }
    }
    if (currentCount !== 1) return false;
    const color = new Map();
    for (const node of nodes) {
      if (color.get(node.id) === 2) continue;
      const path = [];
      let cursor = node;
      while (cursor && !color.has(cursor.id)) {
        color.set(cursor.id, 1);
        path.push(cursor.id);
        if (cursor.parentId && !byId.has(cursor.parentId) && omittedCount === 0) return false;
        cursor = byId.get(cursor.parentId);
      }
      if (cursor && color.get(cursor.id) === 1) return false;
      for (const id of path) color.set(id, 2);
    }
    return true;
  }

  function normalizeAgentRunsV2Model(raw) {
    if (!raw || typeof raw !== "object" || raw.pageRevision !== 0 ||
      !isAgentRunsRevision(raw.sessionCount) || !isAgentRunsRevision(raw.agentCount) ||
      !isAgentRunsRevision(raw.pinRevision) || !isAgentRunsRevision(raw.presentationRevision)) return null;
    const nodes = normalizeAgentRunsV2Nodes(raw.nodes);
    if (!nodes || !hasAgentRunsPageChildBounds(nodes) || !validateAgentRunsV2Union(nodes, raw.totalNodeCount, raw.omittedCount) ||
      raw.agentCount > raw.sessionCount || raw.sessionCount > raw.totalNodeCount) return null;
    const continuationToken = raw.omittedCount > 0 ? strictAgentRunsToken(raw.continuationToken) : "";
    if ((raw.omittedCount > 0 && !continuationToken) || (raw.omittedCount === 0 && raw.continuationToken)) return null;
    return { protocolVersion: 2, nodes, totalNodeCount: raw.totalNodeCount, sessionCount: raw.sessionCount,
      agentCount: raw.agentCount, omittedCount: raw.omittedCount, relationPartial: raw.relationPartial === true,
      pageRevision: 0, continuationToken, pinRevision: raw.pinRevision, presentationRevision: raw.presentationRevision };
  }

  function hasAgentRunsPageChildBounds(nodes) {
    const perParent = new Map();
    for (const node of nodes) {
      if (!node.parentId) continue;
      const count = (perParent.get(node.parentId) || 0) + 1;
      if (count > MAX_AGENT_RUN_CHILDREN) return false;
      perParent.set(node.parentId, count);
    }
    return true;
  }

  function stopAgentRunsPageRequest() {
    if (agentRunsPageTimeout) clearTimeout(agentRunsPageTimeout);
    agentRunsPageTimeout = 0;
    agentRunsPagePending = null;
  }

  function resetAgentRunsPaging() {
    stopAgentRunsPageRequest();
    agentRunsBufferedPageRevision = -1;
    agentRunsResumePageOnOpen = false;
    agentRunsPinRevisions = new Map();
    agentRunsPresentationRevisions = new Map();
    agentRunsBufferedPins = new Map();
    agentRunsBufferedPresentations = new Map();
    agentRunsRestoreAnchor = null;
    agentRunsNextPageFocusId = "";
  }

  function handleAgentRunsV2StateMessage(msg) {
    if (!isAgentRunsRevision(msg.generation) || msg.generation < agentRunsGeneration) return;
    if (msg.state !== "ready") {
      resetAgentRunsPaging();
      handleCodexAgentRunsStateMessage({ ...msg, version: 1 });
      return;
    }
    const next = normalizeAgentRunsV2Model(msg.model);
    if (!next) return;
    const sameGeneration = msg.generation === agentRunsGeneration && agentRunsModel?.protocolVersion === 2;
    if (sameGeneration && agentRunsModel.pageRevision > 0) return;
    if (sameGeneration) {
      if (next.totalNodeCount !== agentRunsModel.totalNodeCount || next.nodes.length !== agentRunsModel.nodes.length) return;
      const previousById = new Map(agentRunsModel.nodes.map((node) => [node.id, node]));
      for (const node of next.nodes) {
        const previous = previousById.get(node.id);
        if (!previous || ["parentId", "orderIndex", "navigationTarget", "actionTarget", "isCurrent", "isSubagent", "unavailableParent"]
          .some((field) => node[field] !== previous[field])) return;
        if (agentRunsPinRevisions.get(node.actionTarget) === next.pinRevision && previous.isPinned !== node.isPinned) return;
        if (agentRunsPresentationRevisions.get(node.id) === next.presentationRevision &&
          JSON.stringify(readAgentRunsPresentation(previous)) !== JSON.stringify(readAgentRunsPresentation(node))) return;
      }
    }
    if (!sameGeneration) {
      resetAgentRunsPaging();
      agentRunsPendingPins = new Map();
    }
    for (const node of next.nodes) {
      const previous = sameGeneration ? agentRunsModel.nodes.find((entry) => entry.id === node.id) : null;
      if (previous && (agentRunsPinRevisions.get(node.actionTarget) ?? -1) > next.pinRevision) node.isPinned = previous.isPinned;
      else if (node.actionTarget) agentRunsPinRevisions.set(node.actionTarget, next.pinRevision);
      if (previous && (agentRunsPresentationRevisions.get(node.id) ?? -1) > next.presentationRevision) {
        Object.assign(node, readAgentRunsPresentation(previous));
      } else agentRunsPresentationRevisions.set(node.id, next.presentationRevision);
    }
    agentRunsGeneration = msg.generation;
    agentRunsState = "ready";
    agentRunsModel = next;
    agentRunsPinRevision = next.pinRevision;
    for (const revision of agentRunsPinRevisions.values()) agentRunsPinRevision = Math.max(agentRunsPinRevision, revision);
    if (msg.i18n && typeof msg.i18n === "object") i18n = msg.i18n;
    updateToolbar();
    if (agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function requestAgentRunsMore() {
    if (agentRunsModel?.protocolVersion !== 2 || agentRunsPagePending || !agentRunsModel.continuationToken) return;
    agentRunsResumePageOnOpen = false;
    const pending = { generation: agentRunsGeneration, pageRevision: agentRunsModel.pageRevision,
      continuationToken: agentRunsModel.continuationToken, requestId: ++agentRunsPageRequestId };
    agentRunsPagePending = pending;
    agentRunsBufferedPageRevision = pending.pageRevision + 1;
    agentRunsPageTimeout = setTimeout(() => {
      if (agentRunsPagePending !== pending) return;
      stopAgentRunsPageRequest();
      if (agentRunsOverlayOpen) renderAgentRunsOverlay();
      showToast(getSafeUiText(i18n.agentRunsReadMoreFailed, localization.defaults.agentRunsReadMoreFailed));
    }, 15000);
    vscode.postMessage({ type: "requestAgentRunsMore", version: 2, ...pending });
    if (agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function captureAgentRunsViewportAnchor() {
    const viewport = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeViewport");
    if (!(viewport instanceof HTMLElement)) return null;
    const top = viewport.getBoundingClientRect().top;
    for (const card of viewport.querySelectorAll(".agentRunsTreeNode:not(.omitted)")) {
      const rect = card.getBoundingClientRect();
      if (rect.bottom > top) return { id: card.dataset.agentRunsNodeId, offset: rect.top - top };
    }
    return null;
  }

  function handleAgentRunsPageMessage(msg) {
    const pending = agentRunsPagePending;
    const current = agentRunsModel;
    if (msg.version !== 2 || !pending || current?.protocolVersion !== 2 ||
      msg.generation !== agentRunsGeneration || msg.generation !== pending.generation ||
      msg.requestId !== pending.requestId || msg.basePageRevision !== pending.pageRevision ||
      current.pageRevision !== pending.pageRevision) return;
    if (msg.ok === false) {
      stopAgentRunsPageRequest();
      if (agentRunsOverlayOpen) renderAgentRunsOverlay();
      showToast(getSafeUiText(i18n.agentRunsReadMoreFailed, localization.defaults.agentRunsReadMoreFailed));
      return;
    }
    const nodes = normalizeAgentRunsV2Nodes(msg.nodes);
    const union = nodes ? [...current.nodes, ...nodes] : [];
    const nextToken = msg.omittedCount > 0 ? strictAgentRunsToken(msg.continuationToken) : "";
    if (!nodes || nodes.length === 0 || msg.pageRevision !== current.pageRevision + 1 ||
      !isAgentRunsRevision(msg.pinRevision) || !isAgentRunsRevision(msg.presentationRevision) ||
      !hasAgentRunsPageChildBounds(nodes) ||
      !validateAgentRunsV2Union(union, current.totalNodeCount, msg.omittedCount) ||
      (msg.omittedCount > 0 && !nextToken) || (msg.omittedCount === 0 && msg.continuationToken)) return;
    const pinRevisions = new Map(agentRunsPinRevisions);
    const presentationRevisions = new Map(agentRunsPresentationRevisions);
    for (const node of nodes) {
      const pin = agentRunsBufferedPins.get(node.actionTarget);
      if (pin && pin.revision === msg.pinRevision && pin.isPinned !== node.isPinned) return;
      if (pin && pin.revision > msg.pinRevision) node.isPinned = pin.isPinned;
      if (node.actionTarget) pinRevisions.set(node.actionTarget, Math.max(msg.pinRevision, pin?.revision ?? 0));
      const presentation = agentRunsBufferedPresentations.get(node.id);
      if (presentation && presentation.revision === msg.presentationRevision &&
        JSON.stringify(presentation.fields) !== JSON.stringify(readAgentRunsPresentation(node))) return;
      if (presentation && presentation.revision > msg.presentationRevision) Object.assign(node, presentation.fields);
      presentationRevisions.set(node.id, Math.max(msg.presentationRevision, presentation?.revision ?? 0));
    }
    agentRunsRestoreAnchor = captureAgentRunsViewportAnchor();
    if (agentRunsOverlayOpen && getSessionOverlayFocusKey(agentRunsOverlayRootEl) === "agent:more") {
      agentRunsNextPageFocusId = nodes.slice().sort((a, b) => a.orderIndex - b.orderIndex)[0].id;
    }
    agentRunsModel = { ...current, nodes: union, pageRevision: msg.pageRevision,
      omittedCount: msg.omittedCount, continuationToken: nextToken,
      pinRevision: Math.max(current.pinRevision, msg.pinRevision),
      presentationRevision: Math.max(current.presentationRevision, msg.presentationRevision) };
    agentRunsPinRevisions = pinRevisions;
    agentRunsPresentationRevisions = presentationRevisions;
    agentRunsPinRevision = Math.max(agentRunsPinRevision, msg.pinRevision);
    agentRunsBufferedPins.clear();
    agentRunsBufferedPresentations.clear();
    agentRunsBufferedPageRevision = -1;
    stopAgentRunsPageRequest();
    if (agentRunsOverlayOpen) renderAgentRunsOverlay();
    showToast(formatTemplate(getSafeUiText(i18n.agentRunsAdded, localization.defaults.agentRunsAdded), nodes.length));
  }

  function isAgentRunsV2Patch(msg, revision) {
    return msg.version === 2 && msg.generation === agentRunsGeneration && agentRunsModel?.protocolVersion === 2 &&
      isAgentRunsRevision(revision) && isAgentRunsRevision(msg.requiredPageRevision) &&
      Array.isArray(msg.states) && msg.states.length <= MAX_AGENT_RUN_NODES;
  }

  function handleAgentRunsV2PinMessage(msg) {
    if (!isAgentRunsV2Patch(msg, msg.pinRevision)) return;
    const future = msg.requiredPageRevision > agentRunsModel.pageRevision;
    if (future && msg.requiredPageRevision !== agentRunsBufferedPageRevision) return;
    const byTarget = new Map(agentRunsModel.nodes.filter((node) => node.actionTarget).map((node) => [node.actionTarget, node]));
    const updates = new Map();
    for (const raw of msg.states) {
      const target = strictAgentRunsToken(raw?.target);
      if (!target || updates.has(target) || typeof raw.isPinned !== "boolean") return;
      const node = byTarget.get(target);
      if (future ? !!node : !node) return;
      const previous = future ? agentRunsBufferedPins.get(target) : { revision: agentRunsPinRevisions.get(target) ?? -1, isPinned: node.isPinned };
      if (previous && previous.revision === msg.pinRevision && previous.isPinned !== raw.isPinned) return;
      updates.set(target, { revision: msg.pinRevision, isPinned: raw.isPinned });
    }
    if (future && new Set([...agentRunsBufferedPins.keys(), ...updates.keys()]).size > MAX_AGENT_RUN_NODES) return;
    let changed = false;
    for (const [target, update] of updates) {
      const previousRevision = future ? agentRunsBufferedPins.get(target)?.revision ?? -1 : agentRunsPinRevisions.get(target) ?? -1;
      if (update.revision <= previousRevision) continue;
      if (future) agentRunsBufferedPins.set(target, update);
      else {
        byTarget.get(target).isPinned = update.isPinned;
        agentRunsPinRevisions.set(target, update.revision);
        const pending = agentRunsPendingPins.get(target);
        if (pending?.generation === agentRunsGeneration && pending.desiredPinned === update.isPinned) agentRunsPendingPins.delete(target);
        changed = true;
      }
    }
    agentRunsPinRevision = Math.max(agentRunsPinRevision, msg.pinRevision);
    if (changed && agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function readAgentRunsPresentation(node) {
    return { title: node.title, titleIsCustom: node.titleIsCustom, taskLabel: node.taskLabel, agentRole: node.agentRole,
      started: node.started, lastActivity: node.lastActivity, directChildCount: node.directChildCount,
      isBookmarked: node.isBookmarked, hasTags: node.hasTags, hasNote: node.hasNote };
  }

  function normalizeAgentRunsPresentation(raw) {
    if (!raw || typeof raw !== "object" || !isAgentRunsRevision(raw.directChildCount)) return null;
    const fields = readAgentRunsPresentation(raw);
    for (const [field, max] of Object.entries({ title: 320, taskLabel: 160, agentRole: 120, started: 80, lastActivity: 80 })) {
      if (typeof fields[field] !== "string" || fields[field].length > max || /[\u0000-\u001f\u007f]/u.test(fields[field])) return null;
    }
    for (const field of ["titleIsCustom", "isBookmarked", "hasTags", "hasNote"]) {
      if (typeof fields[field] !== "boolean") return null;
    }
    return fields;
  }

  function handleAgentRunsPresentationMessage(msg) {
    if (!isAgentRunsV2Patch(msg, msg.presentationRevision)) return;
    const future = msg.requiredPageRevision > agentRunsModel.pageRevision;
    if (future && msg.requiredPageRevision !== agentRunsBufferedPageRevision) return;
    const byId = new Map(agentRunsModel.nodes.map((node) => [node.id, node]));
    const updates = new Map();
    for (const raw of msg.states) {
      const id = strictAgentRunsToken(raw?.id);
      const fields = normalizeAgentRunsPresentation(raw);
      if (!id || !fields || updates.has(id) || (future ? byId.has(id) : !byId.has(id))) return;
      const previous = future ? agentRunsBufferedPresentations.get(id) : {
        revision: agentRunsPresentationRevisions.get(id) ?? -1, fields: readAgentRunsPresentation(byId.get(id)) };
      if (previous && previous.revision === msg.presentationRevision && JSON.stringify(previous.fields) !== JSON.stringify(fields)) return;
      updates.set(id, { revision: msg.presentationRevision, fields });
    }
    if (future && new Set([...agentRunsBufferedPresentations.keys(), ...updates.keys()]).size > MAX_AGENT_RUN_NODES) return;
    let changed = false;
    for (const [id, update] of updates) {
      const previousRevision = future ? agentRunsBufferedPresentations.get(id)?.revision ?? -1 : agentRunsPresentationRevisions.get(id) ?? -1;
      if (update.revision <= previousRevision) continue;
      if (future) agentRunsBufferedPresentations.set(id, update);
      else {
        Object.assign(byId.get(id), update.fields);
        agentRunsPresentationRevisions.set(id, update.revision);
        changed = true;
      }
    }
    agentRunsModel.presentationRevision = Math.max(agentRunsModel.presentationRevision, msg.presentationRevision);
    if (changed && agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function handleCodexAgentRunsStateMessage(msg) {
    if (msg.version === 2) {
      handleAgentRunsV2StateMessage(msg);
      return;
    }
    if (Number(msg.version) !== 1) return;
    const generation = Number(msg.generation);
    if (!Number.isSafeInteger(generation) || generation < agentRunsGeneration) return;
    const state = msg.state === "ready" || msg.state === "loading" || msg.state === "empty"
      ? msg.state
      : "disabled";
    const nextModel = state === "ready" ? normalizeAgentRunsModel(msg.model) : null;
    const sameGeneration = generation === agentRunsGeneration;
    if (sameGeneration && agentRunsModel?.protocolVersion === 2 && state === "ready") return;
    if (!sameGeneration || state !== "ready") resetAgentRunsPaging();
    if (nextModel && sameGeneration && agentRunsModel && agentRunsPinRevision > nextModel.pinRevision) {
      const currentPinState = new Map(
        agentRunsModel.nodes
          .filter((node) => node.actionTarget)
          .map((node) => [node.actionTarget, node.isPinned]),
      );
      for (const node of nextModel.nodes) {
        if (!node.actionTarget || !currentPinState.has(node.actionTarget)) continue;
        node.isPinned = currentPinState.get(node.actionTarget) === true;
      }
      nextModel.pinRevision = agentRunsPinRevision;
    }
    if (!sameGeneration || !nextModel) {
      agentRunsPendingPins = new Map();
    }
    agentRunsGeneration = generation;
    agentRunsState = nextModel ? "ready" : state === "ready" ? "empty" : state;
    agentRunsModel = nextModel;
    agentRunsPinRevision = nextModel ? Math.max(agentRunsPinRevision, nextModel.pinRevision) : 0;
    if (!sameGeneration && nextModel) agentRunsPinRevision = nextModel.pinRevision;
    if (msg.i18n && typeof msg.i18n === "object") i18n = msg.i18n;
    if (agentRunsState !== "ready") {
      closeAgentRunsOverlay({ restoreFocus: false });
    }
    updateToolbar();
    if (agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function handleCodexAgentRunPinStateMessage(msg) {
    if (msg.version === 2) {
      handleAgentRunsV2PinMessage(msg);
      return;
    }
    if (agentRunsModel?.protocolVersion === 2) return;
    if (
      Number(msg.version) !== 1 ||
      Number(msg.generation) !== agentRunsGeneration ||
      agentRunsState !== "ready" ||
      !agentRunsModel ||
      !Array.isArray(msg.states) ||
      msg.states.length > MAX_AGENT_RUN_NODES
    ) {
      return;
    }
    const pinRevision = Number(msg.pinRevision);
    if (!Number.isSafeInteger(pinRevision) || pinRevision <= agentRunsPinRevision) return;
    const states = new Map();
    for (const raw of msg.states) {
      if (!raw || typeof raw !== "object" || typeof raw.isPinned !== "boolean") continue;
      const target = normalizeAgentRunToken(raw.target);
      if (target) states.set(target, raw.isPinned);
    }
    for (const node of agentRunsModel.nodes) {
      if (!node.actionTarget || !states.has(node.actionTarget)) continue;
      node.isPinned = states.get(node.actionTarget) === true;
      const pending = agentRunsPendingPins.get(node.actionTarget);
      if (pending && pending.generation === agentRunsGeneration && pending.desiredPinned === node.isPinned) {
        agentRunsPendingPins.delete(node.actionTarget);
      }
    }
    agentRunsPinRevision = pinRevision;
    agentRunsModel.pinRevision = pinRevision;
    if (agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function handleCodexAgentRunPinResultMessage(msg) {
    if ((msg.version === 2) !== (agentRunsModel?.protocolVersion === 2)) return;
    if (
      (Number(msg.version) !== 1 && msg.version !== 2) ||
      Number(msg.generation) !== agentRunsGeneration ||
      agentRunsState !== "ready" ||
      !agentRunsModel
    ) {
      return;
    }
    const target = normalizeAgentRunToken(msg.target);
    const requestId = Number(msg.requestId);
    const pending = target ? agentRunsPendingPins.get(target) : undefined;
    if (
      !pending ||
      !Number.isSafeInteger(requestId) ||
      requestId !== pending.requestId ||
      pending.generation !== agentRunsGeneration
    ) {
      return;
    }
    agentRunsPendingPins.delete(target);
    if (msg.version === 2) {
      if (typeof msg.isPinned === "boolean") {
        handleAgentRunsV2PinMessage({ ...msg, states: [{ target, isPinned: msg.isPinned }] });
      }
      if (agentRunsOverlayOpen) renderAgentRunsOverlay();
      return;
    }
    if (typeof msg.isPinned === "boolean") {
      const node = agentRunsModel.nodes.find((candidate) => candidate.actionTarget === target);
      if (node) node.isPinned = msg.isPinned;
    }
    if (agentRunsOverlayOpen) renderAgentRunsOverlay();
  }

  function normalizeAgentRunsModel(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.nodes)) return null;
    const rawNodes = value.nodes.slice(0, MAX_AGENT_RUN_NODES);
    const ids = new Set();
    const nodes = [];
    let boundsApplied = value.nodes.length > MAX_AGENT_RUN_NODES;
    for (const raw of rawNodes) {
      if (!raw || typeof raw !== "object") continue;
      const id = normalizeAgentRunToken(raw.id);
      if (!id || ids.has(id)) continue;
      ids.add(id);
      nodes.push({
        id,
        parentId: normalizeAgentRunToken(raw.parentId),
        navigationTarget: normalizeAgentRunToken(raw.navigationTarget),
        actionTarget: normalizeAgentRunToken(raw.actionTarget),
        title: normalizeAgentRunText(raw.title, 320),
        titleIsCustom: raw.titleIsCustom === true,
        taskLabel: normalizeAgentRunText(raw.taskLabel, 160),
        agentRole: normalizeAgentRunText(raw.agentRole, 120),
        started: normalizeAgentRunText(raw.started, 80),
        lastActivity: normalizeAgentRunText(raw.lastActivity, 80),
        directChildCount: normalizeAgentRunCount(raw.directChildCount, 1000000),
        isCurrent: raw.isCurrent === true,
        isSubagent: raw.isSubagent === true,
        unavailableParent: raw.unavailableParent === true,
        isPinned: raw.isPinned === true,
        isBookmarked: raw.isBookmarked === true,
        hasTags: raw.hasTags === true,
        hasNote: raw.hasNote === true,
      });
    }
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const childCounts = new Map();
    const accepted = [];
    for (const node of nodes) {
      if (node.parentId === node.id || (node.parentId && !byId.has(node.parentId))) node.parentId = "";
      let depth = 0;
      let cursor = node;
      const seen = new Set();
      while (cursor.parentId) {
        if (seen.has(cursor.id) || depth >= MAX_AGENT_RUN_DEPTH) {
          node.parentId = "";
          boundsApplied = true;
          break;
        }
        seen.add(cursor.id);
        const parent = byId.get(cursor.parentId);
        if (!parent) break;
        cursor = parent;
        depth += 1;
      }
      if (node.parentId) {
        const count = childCounts.get(node.parentId) || 0;
        if (count >= MAX_AGENT_RUN_CHILDREN) {
          boundsApplied = true;
          continue;
        }
        childCounts.set(node.parentId, count + 1);
      }
      accepted.push(node);
    }
    if (accepted.filter((node) => node.isCurrent).length !== 1) return null;
    if (accepted.length < 2 && !accepted.some((node) => node.unavailableParent)) return null;
    return {
      sessionCount: normalizeAgentRunCount(value.sessionCount, 1000000),
      agentCount: normalizeAgentRunCount(value.agentCount, 1000000),
      relationPartial: value.relationPartial === true || boundsApplied,
      omittedCount: normalizeAgentRunCount(value.omittedCount, 1000000),
      pinRevision: normalizeAgentRunCount(value.pinRevision, Number.MAX_SAFE_INTEGER),
      nodes: accepted,
    };
  }

  function normalizeAgentRunToken(value) {
    const text = typeof value === "string" ? value.trim() : "";
    return text && text.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(text) ? text : "";
  }

  function normalizeAgentRunText(value, maxLength) {
    const text = typeof value === "string" ? value.trim() : "";
    return text && text.length <= maxLength && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)
      ? text
      : "";
  }

  function normalizeAgentRunCount(value, max) {
    const count = Number(value);
    return Number.isSafeInteger(count) ? Math.max(0, Math.min(max, count)) : 0;
  }

  function setSessionOverlayFocusKey(element, key) {
    if (element instanceof HTMLElement && key) element.dataset.sessionOverlayFocusKey = key;
    return element;
  }

  function getSessionOverlayFocusKey(root, target = document.activeElement) {
    if (!(root instanceof HTMLElement) || !(target instanceof Element)) return "";
    const control = target.closest("[data-session-overlay-focus-key]");
    if (!(control instanceof HTMLElement) || !root.contains(control)) return "";
    return control.dataset.sessionOverlayFocusKey || "";
  }

  function isSessionOverlayFocusTarget(element) {
    if (!(element instanceof HTMLElement) || !element.isConnected || element.closest("[hidden]")) return false;
    return !(element instanceof HTMLButtonElement && element.disabled);
  }

  function findSessionOverlayFocusTarget(root, key) {
    if (!(root instanceof HTMLElement) || !key) return null;
    for (const candidate of root.querySelectorAll("[data-session-overlay-focus-key]")) {
      if (
        candidate instanceof HTMLElement &&
        candidate.dataset.sessionOverlayFocusKey === key &&
        isSessionOverlayFocusTarget(candidate)
      ) {
        return candidate;
      }
    }
    return null;
  }

  function restoreSessionOverlayFocus(root, key, getFallback) {
    if (!(root instanceof HTMLElement) || root.hidden || !root.isConnected) return false;
    const keyedTarget = findSessionOverlayFocusTarget(root, key);
    const fallbackTarget = keyedTarget || (typeof getFallback === "function" ? getFallback() : null);
    if (!isSessionOverlayFocusTarget(fallbackTarget) || !root.contains(fallbackTarget)) return false;
    fallbackTarget.focus({ preventScroll: true });
    return true;
  }

  function hasSessionOverlayPopupFocus() {
    const active = document.activeElement;
    return isImagePreviewOpen() ||
      (branchChoiceMenuEl instanceof HTMLElement && branchChoiceMenuEl.contains(active)) ||
      (branchChoicePreviewEl instanceof HTMLElement && branchChoicePreviewEl.contains(active));
  }

  function cancelSessionOverlayBackdropFocus() {
    if (sessionOverlayBackdropFocusFrame) cancelAnimationFrame(sessionOverlayBackdropFocusFrame);
    sessionOverlayBackdropFocusFrame = 0;
  }

  function handleSessionOverlayBackdropPointerdown(event, root, focusKey, isActive, getFallback) {
    if (!(root instanceof HTMLElement) || event.target !== root || !isActive()) return;
    event.preventDefault();
    if (root.contains(document.activeElement)) return;
    cancelSessionOverlayBackdropFocus();
    sessionOverlayBackdropFocusFrame = requestAnimationFrame(() => {
      sessionOverlayBackdropFocusFrame = 0;
      if (!isActive() || hasSessionOverlayPopupFocus()) return;
      restoreSessionOverlayFocus(root, focusKey, getFallback);
    });
  }

  function syncSessionOverlayDocumentKeydown() {
    const shouldAttach = agentRunsOverlayOpen || branchOverlayOpen;
    if (sessionOverlayDocumentKeydownAttached === shouldAttach) return;
    if (shouldAttach) {
      sessionOverlayDocumentKeydownAttached = true;
      document.addEventListener("keydown", handleSessionOverlayDocumentKeydown, true);
    } else {
      detachSessionOverlayDocumentKeydown();
    }
  }

  function detachSessionOverlayDocumentKeydown() {
    if (!sessionOverlayDocumentKeydownAttached) return;
    sessionOverlayDocumentKeydownAttached = false;
    document.removeEventListener("keydown", handleSessionOverlayDocumentKeydown, true);
  }

  function handleSessionOverlayDocumentKeydown(event) {
    if (!agentRunsOverlayOpen && !branchOverlayOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (isImagePreviewOpen()) {
        closeImagePreview();
        return;
      }
      if (branchChoiceMenuEl instanceof HTMLElement) {
        closeBranchOccurrenceMenuAndRestoreFocus();
        return;
      }
      if (branchChoicePreviewEl instanceof HTMLElement) {
        closeBranchChoicePreview();
        return;
      }
      if (agentRunsOverlayOpen) {
        closeAgentRunsOverlay();
        return;
      }
      closeBranchOverlay();
      return;
    }
    if (event.key !== "Tab") return;
    const root = agentRunsOverlayOpen ? agentRunsOverlayRootEl : branchOverlayRootEl;
    if (!(root instanceof HTMLElement) || root.contains(document.activeElement)) return;
    if (branchChoiceMenuEl instanceof HTMLElement && branchChoiceMenuEl.contains(document.activeElement)) return;
    const focusable = Array.from(
      root.querySelectorAll("button:not(:disabled), [tabindex]:not([tabindex='-1'])"),
    ).filter((element) => element instanceof HTMLElement && element.getClientRects().length > 0);
    if (focusable.length === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const target = event.shiftKey ? focusable[focusable.length - 1] : focusable[0];
    if (target instanceof HTMLElement) target.focus();
  }

  function openAgentRunsOverlay(returnFocus) {
    if (agentRunsState === "empty") {
      showToast(getSafeUiText(i18n.agentRunsNone, localization.defaults.agentRunsNone));
      return;
    }
    if (agentRunsState !== "ready" || !agentRunsModel || !(agentRunsOverlayRootEl instanceof HTMLElement)) return;
    hideTurnQuotaTooltip();
    if (isMermaidPaneOpen()) closeMermaidPane({ restoreFocus: false });
    closeBranchOverlay({ restoreFocus: false, restorePageSearch: false });
    if (isPageSearchOpen()) closePageSearch();
    const shouldAnimate = !agentRunsOverlayOpen;
    agentRunsOverlayOpen = true;
    if (shouldAnimate) {
      agentRunsOverlayFocusKey = "";
      agentRunsOverlayRootEl.dataset.agentRunsOverlayEnter = "true";
    }
    agentRunsOverlayReturnFocus = returnFocus instanceof HTMLElement ? returnFocus : document.activeElement;
    agentRunsTreeNeedsInitialReveal = true;
    agentRunsTreeFocusNodeId = agentRunsModel.nodes.find((node) => node.isCurrent)?.id || "";
    syncSessionOverlayDocumentKeydown();
    renderAgentRunsOverlay();
    const resumePage = agentRunsResumePageOnOpen;
    agentRunsResumePageOnOpen = false;
    if (resumePage && agentRunsModel.protocolVersion === 2 && agentRunsBufferedPageRevision === agentRunsModel.pageRevision + 1 && !agentRunsPagePending) {
      requestAgentRunsMore();
    }
  }

  function closeAgentRunsOverlay(options = {}) {
    if (!(agentRunsOverlayRootEl instanceof HTMLElement)) return;
    // Preserve only an interrupted request as the intent to resume on the next open.
    if (agentRunsOverlayOpen) agentRunsResumePageOnOpen = Boolean(agentRunsPagePending);
    cancelSessionOverlayBackdropFocus();
    rememberAgentRunsTreeViewport();
    cancelAgentRunsOverlayResize(false);
    agentRunsOverlayOpen = false;
    stopAgentRunsPageRequest();
    syncSessionOverlayDocumentKeydown();
    if (agentRunsTreeRenderFrame) cancelAnimationFrame(agentRunsTreeRenderFrame);
    agentRunsTreeRenderFrame = 0;
    agentRunsOverlayRootEl.hidden = true;
    agentRunsOverlayRootEl.replaceChildren();
    delete agentRunsOverlayRootEl.dataset.agentRunsOverlayEnter;
    agentRunsOverlayRootEl.onkeydown = null;
    agentRunsOverlayRootEl.onpointerdown = null;
    agentRunsOverlayRootEl.onfocusin = null;
    document.body.classList.remove("agentRunsOverlayOpen");
    if (!branchOverlayOpen) {
      if (scrollRootEl instanceof HTMLElement) scrollRootEl.inert = false;
      if (toolbarEl instanceof HTMLElement) toolbarEl.inert = false;
    }
    if (options.restoreFocus !== false && agentRunsOverlayReturnFocus instanceof HTMLElement) {
      agentRunsOverlayReturnFocus.focus();
    }
    agentRunsOverlayReturnFocus = null;
    agentRunsOverlayFocusKey = "";
    persistAgentRunsOverlayState();
    updateToolbar();
  }

  function handleAgentRunsOverlayFocusIn(event) {
    if (!agentRunsOverlayOpen || !(agentRunsOverlayRootEl instanceof HTMLElement)) return;
    const key = getSessionOverlayFocusKey(agentRunsOverlayRootEl, event.target);
    if (key) agentRunsOverlayFocusKey = key;
  }

  function handleAgentRunsOverlayBackdropPointerdown(event) {
    handleSessionOverlayBackdropPointerdown(
      event,
      agentRunsOverlayRootEl,
      agentRunsOverlayFocusKey,
      () => agentRunsOverlayOpen,
      findAgentRunsOverlayFallbackFocus,
    );
  }

  function findAgentRunsOverlayFallbackFocus() {
    if (!(agentRunsOverlayRootEl instanceof HTMLElement)) return null;
    const stage = agentRunsOverlayRootEl.querySelector(".agentRunsTreeStage");
    const node = findAgentRunsTreeFocusElement(stage);
    if (isSessionOverlayFocusTarget(node)) return node;
    return findSessionOverlayFocusTarget(agentRunsOverlayRootEl, "agent:header:close");
  }

  function renderAgentRunsOverlay() {
    if (!agentRunsOverlayOpen || !agentRunsModel || !(agentRunsOverlayRootEl instanceof HTMLElement)) return;
    cancelSessionOverlayBackdropFocus();
    rememberAgentRunsTreeViewport();
    cancelAgentRunsOverlayResize(true);
    const restoreScrollTop = agentRunsTreeScrollTop;
    agentRunsOverlayFocusKey =
      getSessionOverlayFocusKey(agentRunsOverlayRootEl) || agentRunsOverlayFocusKey;
    const restoreFocusKey = agentRunsOverlayFocusKey;
    const animateEntry = agentRunsOverlayRootEl.dataset.agentRunsOverlayEnter === "true";
    delete agentRunsOverlayRootEl.dataset.agentRunsOverlayEnter;
    const graph = buildAgentRunsGraph(agentRunsModel);
    const featureTitle = getSafeUiText(i18n.agentRunsTitle, localization.defaults.agentRunsTitle);
    const panelTitle = getAgentRunsPanelTitle(graph, featureTitle);
    const relationSummary = formatAgentRunsTreeSummary();
    const panelSummary = panelTitle === featureTitle
      ? relationSummary
      : featureTitle + " · " + relationSummary;
    const accessibleTitle = [panelTitle, panelTitle === featureTitle ? "" : featureTitle, relationSummary]
      .filter(Boolean)
      .join(" - ");

    agentRunsOverlayRootEl.hidden = false;
    agentRunsOverlayRootEl.replaceChildren();
    agentRunsOverlayRootEl.setAttribute("role", "dialog");
    agentRunsOverlayRootEl.setAttribute("aria-modal", "true");
    agentRunsOverlayRootEl.setAttribute("aria-label", accessibleTitle);
    agentRunsOverlayRootEl.onkeydown = handleAgentRunsOverlayKeydown;
    agentRunsOverlayRootEl.onpointerdown = handleAgentRunsOverlayBackdropPointerdown;
    agentRunsOverlayRootEl.onfocusin = handleAgentRunsOverlayFocusIn;
    document.body.classList.add("agentRunsOverlayOpen");
    if (scrollRootEl instanceof HTMLElement) scrollRootEl.inert = true;
    if (toolbarEl instanceof HTMLElement) toolbarEl.inert = true;

    const surface = el("section", {
      className: animateEntry ? "agentRunsOverlaySurface entering" : "agentRunsOverlaySurface",
    });
    applyAgentRunsOverlayWidth(surface);
    const resizeHandle = el("div", { className: "agentRunsOverlayResizeHandle" });
    resizeHandle.setAttribute("aria-hidden", "true");
    attachAgentRunsOverlayResize(resizeHandle, surface);
    surface.appendChild(resizeHandle);

    const header = el("header", { className: "agentRunsOverlayHeader" });
    const heading = el("div", { className: "agentRunsOverlayHeading" });
    const title = el("h2", {});
    title.textContent = panelTitle;
    title.title = panelTitle;
    const summary = el("span", { className: "agentRunsOverlaySummary" });
    summary.dataset.agentRunsTreeSummary = "true";
    summary.textContent = panelSummary;
    summary.title = panelSummary;
    heading.append(title, summary);
    if (agentRunsModel.relationPartial) {
      const warning = el("span", { className: "agentRunsOverlayWarning", role: "status" });
      warning.textContent = getSafeUiText(
        i18n.agentRunsPartialWarning,
        localization.defaults.agentRunsPartialWarning,
      );
      warning.title = warning.textContent;
      heading.appendChild(warning);
    }
    const actions = el("div", { className: "agentRunsOverlayActions" });
    const first = createAgentRunsIconButton(
      SCROLL_TOP_ICON_SVG,
      getSafeUiText(i18n.agentRunsShowFirst, localization.defaults.agentRunsShowFirst),
      () => scrollAgentRunsTreeBoundary("first"),
    );
    const last = createAgentRunsIconButton(
      SCROLL_BOTTOM_ICON_SVG,
      getSafeUiText(i18n.agentRunsShowLast, localization.defaults.agentRunsShowLast),
      () => scrollAgentRunsTreeBoundary("last"),
    );
    const current = createAgentRunsIconButton(
      BRANCH_CENTER_ICON_SVG,
      getSafeUiText(i18n.agentRunsShowCurrent, localization.defaults.agentRunsShowCurrent),
      () => centerCurrentAgentRunsTreeNode(true),
    );
    const close = createAgentRunsIconButton(
      CLOSE_ICON_SVG,
      getSafeUiText(i18n.agentRunsClose, localization.defaults.agentRunsClose),
      () => closeAgentRunsOverlay(),
    );
    setSessionOverlayFocusKey(first, "agent:header:first");
    setSessionOverlayFocusKey(last, "agent:header:last");
    setSessionOverlayFocusKey(current, "agent:header:current");
    setSessionOverlayFocusKey(close, "agent:header:close");
    actions.append(first, last, current, close);
    header.append(heading, actions);
    surface.appendChild(header);

    const viewport = el("div", {
      className: "agentRunsTreeViewport",
      tabIndex: 0,
      role: "group",
      ariaLabel: accessibleTitle,
    });
    setSessionOverlayFocusKey(viewport, "agent:viewport");
    const stage = el("div", { className: "agentRunsTreeStage" });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("agentRunsTreeConnectors");
    svg.setAttribute("aria-hidden", "true");
    const nodeLayer = el("div", { className: "agentRunsTreeNodeLayer", role: "tree", ariaLabel: accessibleTitle });
    stage.append(svg, nodeLayer);
    for (const node of graph.orderedNodes) {
      const card = renderAgentRunsTreeNode(node, graph);
      // Keep auxiliary paging controls in the shared scroll region, outside the history tree.
      const isLoadControl = node.omitted && agentRunsModel.protocolVersion === 2 && agentRunsModel.continuationToken;
      (isLoadControl ? stage : nodeLayer).appendChild(card);
    }
    viewport.appendChild(stage);
    viewport.addEventListener("scroll", () => {
      agentRunsTreeScrollTop = viewport.scrollTop;
    }, { passive: true });
    surface.appendChild(viewport);
    agentRunsOverlayRootEl.appendChild(surface);
    if (!agentRunsTreeNeedsInitialReveal) {
      viewport.scrollTop = restoreScrollTop;
      agentRunsTreeScrollTop = viewport.scrollTop;
    }
    updateToolbar();

    if (agentRunsTreeRenderFrame) cancelAnimationFrame(agentRunsTreeRenderFrame);
    agentRunsTreeRenderFrame = requestAnimationFrame(() => {
      agentRunsTreeRenderFrame = 0;
      layoutAgentRunsTree(viewport, stage, graph);
      if (agentRunsTreeNeedsInitialReveal) {
        agentRunsTreeNeedsInitialReveal = false;
        centerCurrentAgentRunsTreeNode(false);
      } else {
        viewport.scrollTop = restoreScrollTop;
        agentRunsTreeScrollTop = viewport.scrollTop;
      }
      if (agentRunsRestoreAnchor) {
        const anchor = agentRunsRestoreAnchor;
        agentRunsRestoreAnchor = null;
        const card = Array.from(stage.querySelectorAll(".agentRunsTreeNode")).find((entry) => entry.dataset.agentRunsNodeId === anchor.id);
        if (card instanceof HTMLElement) {
          viewport.scrollTop += card.getBoundingClientRect().top - viewport.getBoundingClientRect().top - anchor.offset;
          agentRunsTreeScrollTop = viewport.scrollTop;
        }
      }
      if (agentRunsNextPageFocusId) {
        const id = agentRunsNextPageFocusId;
        agentRunsNextPageFocusId = "";
        const control = Array.from(stage.querySelectorAll("[role='treeitem']")).find((entry) => entry.dataset.agentRunsNodeId === id);
        if (control instanceof HTMLElement) {
          control.focus({ preventScroll: true });
          return;
        }
      }
      restoreSessionOverlayFocus(
        agentRunsOverlayRootEl,
        restoreFocusKey,
        findAgentRunsOverlayFallbackFocus,
      );
    });
  }

  function buildAgentRunsGraph(model) {
    const nodes = model.nodes.map((node) => ({ ...node, currentPath: false }));
    if (model.protocolVersion === 2) nodes.sort((a, b) => a.orderIndex - b.orderIndex);
    if (model.omittedCount > 0) {
      let omittedId = "__agent-runs-omitted__";
      while (nodes.some((node) => node.id === omittedId)) omittedId += "_";
      nodes.push({
        id: omittedId,
        parentId: "",
        navigationTarget: "",
        actionTarget: "",
        title: formatTemplate(
          getSafeUiText(i18n.agentRunsOmitted, localization.defaults.agentRunsOmitted),
          model.omittedCount,
        ),
        titleIsCustom: false,
        taskLabel: "",
        agentRole: "",
        started: "",
        lastActivity: "",
        directChildCount: 0,
        isCurrent: false,
        isSubagent: false,
        unavailableParent: false,
        isPinned: false,
        isBookmarked: false,
        hasTags: false,
        hasNote: false,
        currentPath: false,
        omitted: true,
      });
    }
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const childrenByParent = new Map();
    for (const node of nodes) {
      node.parentId = node.parentId && nodeById.has(node.parentId) ? node.parentId : "";
      const children = childrenByParent.get(node.parentId) || [];
      children.push(node.id);
      childrenByParent.set(node.parentId, children);
    }
    const current = nodes.find((node) => node.isCurrent);
    const currentPath = new Set();
    let cursor = current;
    while (cursor && !currentPath.has(cursor.id)) {
      currentPath.add(cursor.id);
      cursor = cursor.parentId ? nodeById.get(cursor.parentId) : undefined;
    }
    for (const node of nodes) node.currentPath = currentPath.has(node.id);

    const depthById = new Map();
    for (const node of nodes) {
      if (depthById.has(node.id)) continue;
      const path = [];
      const seen = new Set();
      let cursor = node;
      while (cursor && !depthById.has(cursor.id) && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        path.push(cursor);
        cursor = nodeById.get(cursor.parentId);
      }
      let depth = cursor && depthById.has(cursor.id) ? depthById.get(cursor.id) + 1 : 0;
      for (let index = path.length - 1; index >= 0; index -= 1) {
        const value = model.protocolVersion === 2 ? depth : Math.min(MAX_AGENT_RUN_DEPTH, depth);
        depthById.set(path[index].id, value);
        depth += 1;
      }
    }
    const orderedNodes = [];
    const visited = new Set();
    const appendPreOrder = (nodeId) => {
      const stack = [nodeId];
      while (stack.length > 0) {
        const id = stack.pop();
        if (!id || visited.has(id)) continue;
        const node = nodeById.get(id);
        if (!node) continue;
        visited.add(id);
        orderedNodes.push(node);
        const children = childrenByParent.get(id) || [];
        for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]);
      }
    };
    for (const rootId of childrenByParent.get("") || []) appendPreOrder(rootId);
    for (const node of nodes) appendPreOrder(node.id);
    return { nodes, orderedNodes, nodeById, childrenByParent, depthById, currentNodeId: current?.id || "" };
  }

  function getAgentRunsPanelTitle(graph, fallback) {
    let root = graph.nodeById.get(graph.currentNodeId);
    const visited = new Set();
    while (root?.parentId && !visited.has(root.id)) {
      visited.add(root.id);
      const parent = graph.nodeById.get(root.parentId);
      if (!parent) break;
      root = parent;
    }
    const title = typeof root?.title === "string" ? root.title.trim() : "";
    if (
      !root ||
      root.unavailableParent ||
      root.omitted ||
      !title ||
      (!root.titleIsCustom && isAgentRunProtocolTitle(title))
    ) {
      return fallback;
    }
    return title;
  }

  function renderAgentRunsTreeNode(node, graph) {
    // Keep the visual wrapper transparent to the inner treeitem semantics.
    const card = el("article", { className: "agentRunsTreeNode", role: "none" });
    card.dataset.agentRunsNodeId = node.id;
    const depth = graph.depthById.get(node.id) || 0;
    card.style.setProperty("--agent-runs-node-indent", Math.min(depth, 8) * 28 + "px");
    if (node.omitted) {
      card.classList.add("omitted");
      if (agentRunsModel?.protocolVersion === 2 && agentRunsModel.continuationToken) {
        card.classList.add("agentRunsLoadControls");
        const more = el("button", { type: "button", className: "agentRunsReadMore", textContent: agentRunsPagePending
          ? getSafeUiText(i18n.agentRunsReadingMore, localization.defaults.agentRunsReadingMore)
          : formatTemplate(getSafeUiText(i18n.agentRunsReadMore, localization.defaults.agentRunsReadMore), agentRunsModel.omittedCount) });
        // Keep keyboard focus while the request guard blocks repeated activation.
        more.setAttribute("aria-disabled", String(!!agentRunsPagePending));
        more.setAttribute("aria-busy", String(!!agentRunsPagePending));
        setSessionOverlayFocusKey(more, "agent:more");
        more.addEventListener("click", requestAgentRunsMore);
        card.appendChild(more);
        return card;
      }
      const omitted = el("div", { className: "agentRunsTreeNodePrimary", tabIndex: 0, role: "treeitem" });
      omitted.dataset.agentRunsNodeId = node.id;
      omitted.dataset.agentRunsParentId = "";
      omitted.setAttribute("aria-level", "1");
      omitted.setAttribute("aria-disabled", "true");
      omitted.setAttribute("aria-label", node.title);
      setSessionOverlayFocusKey(omitted, "agent:node:" + node.id + ":primary");
      const omittedTitle = el("span", { className: "agentRunsTreeNodeTitle" });
      omittedTitle.textContent = node.title;
      omitted.appendChild(omittedTitle);
      omitted.addEventListener("focus", () => { agentRunsTreeFocusNodeId = node.id; });
      card.appendChild(omitted);
      return card;
    }
    if (node.currentPath) card.classList.add("currentPath");
    else card.classList.add("alternatePath");
    if (node.isCurrent) card.classList.add("current");
    if (node.unavailableParent) card.classList.add("unavailable");

    const canNavigate = Boolean(node.navigationTarget && !node.isCurrent && !node.unavailableParent);
    const canPin = Boolean(node.actionTarget && !node.unavailableParent);
    if (canNavigate) card.classList.add("navigable");
    if (canPin) card.classList.add("pinnable");
    const control = document.createElement("div");
    control.tabIndex = 0;
    control.className = "agentRunsTreeNodePrimary";
    control.setAttribute("role", "treeitem");
    control.setAttribute("aria-level", String(depth + 1));
    control.dataset.agentRunsNodeId = node.id;
    control.dataset.agentRunsParentId = node.parentId || "";
    setSessionOverlayFocusKey(control, "agent:node:" + node.id + ":primary");
    if (node.isCurrent) control.setAttribute("aria-current", "true");
    if (!canNavigate && !canPin) control.setAttribute("aria-disabled", "true");

    const fallbackTitle = getSafeUiText(i18n.agentRunsParentUnavailable, localization.defaults.agentRunsParentUnavailable);
    const primaryText = node.isSubagent
      ? node.taskLabel || getSafeUiText(i18n.agentRunsSubagent, localization.defaults.agentRunsSubagent)
      : node.title || fallbackTitle;
    const isClaudeSource = model?.meta?.historySource === "claude";
    const sourceLabel = getSafeUiText(isClaudeSource ? i18n.agentRunsSourceClaude : i18n.agentRunsSourceCodex, "");
    const kindText = node.isSubagent ? getSafeUiText(i18n.agentRunsSubagent, localization.defaults.agentRunsSubagent) : sourceLabel;
    const top = el("span", { className: "agentRunsTreeNodeTop" });
    const marker = el("span", {
      className: node.isSubagent ? "agentRunsTreeNodeMarker subagent" : "agentRunsTreeNodeMarker",
    });
    if (!node.isSubagent && isClaudeSource) marker.classList.add("source-claude");
    // Verified Agent Runs components contain only the displayed session's history source.
    const sourceIcon = isClaudeSource ? CLAUDE_SOURCE_ICON_SVG : CODEX_SOURCE_ICON_SVG;
    marker.innerHTML = node.isSubagent ? AGENT_RUNS_ICON_SVG : sourceIcon;
    marker.setAttribute("aria-hidden", "true");
    if (!node.isSubagent) marker.title = sourceLabel;
    const primaryTitle = el("span", { className: "agentRunsTreeNodeTitle" });
    primaryTitle.textContent = primaryText;
    primaryTitle.title = primaryText;
    top.append(marker, primaryTitle);
    if (node.isSubagent && node.agentRole) {
      const role = el("span", { className: "agentRunsTreeNodeRole" });
      role.textContent = node.agentRole;
      role.title = node.agentRole;
      top.appendChild(role);
    }
    if (node.isCurrent) {
      const currentBadge = el("span", { className: "agentRunsTreeNodeCurrent" });
      currentBadge.textContent = getSafeUiText(i18n.agentRunsCurrent, localization.defaults.agentRunsCurrent);
      top.appendChild(currentBadge);
    }

    const actions = el("span", { className: "agentRunsTreeNodeActions" });
    if (canPin) {
      const pending = agentRunsPendingPins.get(node.actionTarget);
      const pinLabel = node.isPinned
        ? getSafeUiText(i18n.agentRunsUnpinSession, getSafeUiText(i18n.unpin, localization.defaults.unpin))
        : getSafeUiText(i18n.agentRunsPinSession, getSafeUiText(i18n.pin, localization.defaults.pin));
      const pinButton = document.createElement("button");
      pinButton.type = "button";
      pinButton.className = "agentRunsTreeNodePin";
      pinButton.dataset.agentRunsPinTarget = node.actionTarget;
      setSessionOverlayFocusKey(pinButton, "agent:node:" + node.id + ":pin");
      pinButton.title = pinLabel;
      pinButton.setAttribute("aria-label", pinLabel + ": " + primaryText);
      pinButton.setAttribute("aria-pressed", node.isPinned ? "true" : "false");
      pinButton.disabled = Boolean(pending);
      pinButton.dataset.pending = pending ? "true" : "false";
      if (pending) pinButton.setAttribute("aria-busy", "true");
      const pinIcon = el("span", { className: "agentRunsTreeNodeActionIcon" });
      pinIcon.innerHTML = PIN_ICON_SVG;
      pinButton.appendChild(pinIcon);
      pinButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        agentRunsPinRequestId += 1;
        const desiredPinned = !node.isPinned;
        agentRunsPendingPins.set(node.actionTarget, {
          generation: agentRunsGeneration,
          requestId: agentRunsPinRequestId,
          desiredPinned,
        });
        pinButton.disabled = true;
        pinButton.dataset.pending = "true";
        pinButton.setAttribute("aria-busy", "true");
        vscode.postMessage({
          type: "toggleCodexAgentRunPin",
          requestId: agentRunsPinRequestId,
          generation: agentRunsGeneration,
          target: node.actionTarget,
          desiredPinned,
        });
      });
      pinButton.addEventListener("focus", () => { agentRunsTreeFocusNodeId = node.id; });
      actions.appendChild(pinButton);
    }
    if (canNavigate) {
      const openLabel = getSafeUiText(i18n.agentRunsOpenSession, localization.defaults.agentRunsOpenSession);
      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.className = "agentRunsTreeNodeOpen";
      setSessionOverlayFocusKey(openButton, "agent:node:" + node.id + ":open");
      openButton.title = openLabel;
      openButton.setAttribute("aria-label", openLabel + ": " + primaryText);
      const openIcon = el("span", { className: "agentRunsTreeNodeActionIcon" });
      openIcon.innerHTML = NAV_RIGHT_ICON_SVG;
      openButton.appendChild(openIcon);
      openButton.addEventListener("click", () => {
        closeAgentRunsOverlay({ restoreFocus: false });
        agentRunsNavigationRequestId += 1;
        vscode.postMessage({
          type: "openCodexAgentRun",
          requestId: agentRunsNavigationRequestId,
          generation: agentRunsGeneration,
          target: node.navigationTarget,
        });
      });
      openButton.addEventListener("focus", () => { agentRunsTreeFocusNodeId = node.id; });
      actions.appendChild(openButton);
    }
    if (actions.childElementCount > 0) top.appendChild(actions);
    control.appendChild(top);
    const showSessionTitle = shouldShowAgentRunSessionTitle(node, primaryText);
    if (showSessionTitle) {
      const sessionTitle = el("span", { className: "agentRunsTreeNodeSessionTitle" });
      sessionTitle.textContent = node.title;
      sessionTitle.title = node.title;
      control.appendChild(sessionTitle);
    }

    const badges = [];
    if (node.isBookmarked) badges.push(getSafeUiText(i18n.agentRunsBookmark, localization.defaults.agentRunsBookmark));
    if (node.hasTags) badges.push(getSafeUiText(i18n.agentRunsTags, localization.defaults.agentRunsTags));
    if (node.hasNote) badges.push(getSafeUiText(i18n.agentRunsNote, localization.defaults.agentRunsNote));
    if (node.directChildCount > 0) {
      badges.push(`${getSafeUiText(i18n.agentRunsDirectChildren, localization.defaults.agentRunsDirectChildren)}: ${node.directChildCount}`);
    }
    if (badges.length > 0) {
      const badgeRow = el("span", { className: "agentRunsTreeNodeBadges" });
      for (const badgeText of badges) {
        const badge = el("span", { className: "agentRunsTreeNodeBadge" });
        badge.textContent = badgeText;
        badgeRow.appendChild(badge);
      }
      control.appendChild(badgeRow);
    }
    const dates = [];
    if (node.started) dates.push({ label: getSafeUiText(i18n.agentRunsStarted, localization.defaults.agentRunsStarted), value: node.started });
    if (node.lastActivity) {
      dates.push({ label: getSafeUiText(i18n.agentRunsLastActivity, localization.defaults.agentRunsLastActivity), value: node.lastActivity });
    }
    if (dates.length > 0) {
      const meta = el("span", { className: "agentRunsTreeNodeDates" });
      for (const date of dates) {
        const row = el("span", { className: "agentRunsTreeNodeDateRow" });
        const label = el("span", { className: "agentRunsTreeNodeDateLabel" });
        const value = el("span", { className: "agentRunsTreeNodeDateValue" });
        label.textContent = date.label;
        value.textContent = date.value;
        row.append(label, value);
        meta.appendChild(row);
      }
      control.appendChild(meta);
    }
    const accessibleState = [];
    if (node.isCurrent) accessibleState.push(getSafeUiText(i18n.agentRunsCurrent, localization.defaults.agentRunsCurrent));
    else if (!node.currentPath) accessibleState.push(getSafeUiText(i18n.agentRunsOtherRun, localization.defaults.agentRunsOtherRun));
    if (node.unavailableParent) accessibleState.push(getSafeUiText(i18n.agentRunsParentUnavailable, localization.defaults.agentRunsParentUnavailable));
    const accessibleDates = dates.map((date) => `${date.label}: ${date.value}`);
    control.setAttribute(
      "aria-label",
      [
        kindText,
        node.agentRole,
        primaryText,
        showSessionTitle ? node.title : "",
        ...accessibleState,
        ...badges,
        ...accessibleDates,
      ]
        .filter(Boolean)
        .join(", "),
    );
    control.addEventListener("focus", () => { agentRunsTreeFocusNodeId = node.id; });
    card.appendChild(control);
    return card;
  }

  function shouldShowAgentRunSessionTitle(node, primaryText) {
    const title = typeof node?.title === "string" ? node.title.trim() : "";
    if (!node?.isSubagent || !title || title === primaryText) return false;
    return node.titleIsCustom === true || !isAgentRunProtocolTitle(title);
  }

  function isAgentRunProtocolTitle(title) {
    return (
      /^<(?:recommended_plugins|permissions instructions|collaboration_mode|skills_instructions|apps_instructions|plugins_instructions|multi_agent_mode|environment_context|user_instructions|instructions)>/iu.test(title) ||
      /^# AGENTS\.md instructions(?:[^\n]*)?(?:\n|$)/iu.test(title)
    );
  }

  function createAgentRunsIconButton(iconSvg, label, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "agentRunsIconButton";
    setToolbarIconButton(button, iconSvg, label);
    button.addEventListener("click", onClick);
    return button;
  }

  function handleAgentRunsOverlayKeydown(event) {
    if (!agentRunsOverlayOpen || !(agentRunsOverlayRootEl instanceof HTMLElement)) return;
    const controls = Array.from(agentRunsOverlayRootEl.querySelectorAll(".agentRunsTreeNodePrimary"));
    const current = event.target instanceof Element ? event.target.closest(".agentRunsTreeNodePrimary") : null;
    const index = controls.indexOf(current);
    if (current instanceof HTMLElement && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const nodeId = current.dataset.agentRunsNodeId || "";
      const parentId = current.dataset.agentRunsParentId || "";
      let target = null;
      if (event.key === "Home") target = controls[0];
      else if (event.key === "End") target = controls[controls.length - 1];
      else if (event.key === "ArrowUp") target = controls[Math.max(0, index - 1)];
      else if (event.key === "ArrowDown") target = controls[Math.min(controls.length - 1, index + 1)];
      else if (event.key === "ArrowLeft") target = controls.find((candidate) => candidate.dataset.agentRunsNodeId === parentId);
      else target = controls.find((candidate) => candidate.dataset.agentRunsParentId === nodeId);
      if (target instanceof HTMLElement) focusAgentRunsTreeControl(target);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(agentRunsOverlayRootEl.querySelectorAll("button:not(:disabled), [tabindex='0']"));
    if (focusable.length === 0) return;
    const focusIndex = focusable.indexOf(document.activeElement);
    if (!event.shiftKey && focusIndex === focusable.length - 1) {
      event.preventDefault();
      focusable[0].focus();
    } else if (event.shiftKey && focusIndex <= 0) {
      event.preventDefault();
      focusable[focusable.length - 1].focus();
    }
  }

  function focusAgentRunsTreeControl(control) {
    if (!(control instanceof HTMLElement)) return;
    agentRunsTreeFocusNodeId = control.dataset.agentRunsNodeId || agentRunsTreeFocusNodeId;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function layoutAgentRunsTree(viewport, stage, graph) {
    const elements = new Map();
    for (const element of stage.querySelectorAll(".agentRunsTreeNode[data-agent-runs-node-id]")) {
      if (element instanceof HTMLElement) elements.set(element.dataset.agentRunsNodeId || "", element);
    }
    const svg = stage.querySelector(".agentRunsTreeConnectors");
    if (svg instanceof SVGElement) {
      const nodeLayer = stage.querySelector(".agentRunsTreeNodeLayer");
      const stageWidth = Math.max(1, stage.clientWidth);
      const stageHeight = Math.max(
        1,
        stage.clientHeight,
        nodeLayer instanceof HTMLElement ? nodeLayer.offsetTop + nodeLayer.offsetHeight + 28 : 0,
      );
      svg.replaceChildren();
      svg.setAttribute("viewBox", "0 0 " + stageWidth + " " + stageHeight);
      svg.setAttribute("width", String(stageWidth));
      svg.setAttribute("height", String(stageHeight));
      const appendConnector = (pathData, currentPath) => {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", pathData);
        path.classList.add("agentRunsTreeConnector");
        if (currentPath) path.classList.add("currentPath");
        svg.appendChild(path);
      };
      const stageRect = stage.getBoundingClientRect();
      for (const [parentId, childIds] of graph.childrenByParent) {
        if (!parentId || childIds.length === 0) continue;
        const parentElement = elements.get(parentId);
        if (!parentElement) continue;
        const children = childIds
          .map((childId) => {
            const node = graph.nodeById.get(childId);
            const element = elements.get(childId);
            if (!node || !element) return null;
            const rect = element.getBoundingClientRect();
            return {
              node,
              left: rect.left - stageRect.left,
              branchY: rect.top - stageRect.top + Math.min(24, rect.height / 2),
            };
          })
          .filter(Boolean);
        if (children.length === 0) continue;
        const parentRect = parentElement.getBoundingClientRect();
        const parentAnchorX = parentRect.left - stageRect.left + 18;
        const parentY = parentRect.bottom - stageRect.top;
        // Keep extrema aggregation independent of the number of displayed siblings.
        let trunkX = parentAnchorX;
        let shoulderY = parentY + 10;
        let lastBranchY = Number.NEGATIVE_INFINITY;
        for (const child of children) {
          trunkX = Math.min(trunkX, child.left - 10);
          shoulderY = Math.min(shoulderY, child.branchY);
          lastBranchY = Math.max(lastBranchY, child.branchY);
        }
        const currentChild = children.find((child) => child.node.currentPath === true);
        const alternateChildren = children.filter((child) => child.node.currentPath !== true);
        const trunkPath = (endY) =>
          "M " + parentAnchorX + " " + parentY + " V " + shoulderY + " H " + trunkX + " V " + endY;

        if (alternateChildren.length > 0) {
          appendConnector(trunkPath(lastBranchY), false);
          for (const child of alternateChildren) {
            appendConnector("M " + trunkX + " " + child.branchY + " H " + child.left, false);
          }
        }
        if (currentChild) {
          appendConnector(trunkPath(currentChild.branchY), true);
          appendConnector(
            "M " + trunkX + " " + currentChild.branchY + " H " + currentChild.left,
            true,
          );
        }
      }
    }
    if (viewport instanceof HTMLElement) agentRunsTreeScrollTop = viewport.scrollTop;
  }

  function centerCurrentAgentRunsTreeNode(smooth) {
    const viewport = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeViewport");
    const stage = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeStage");
    if (!(viewport instanceof HTMLElement) || !(stage instanceof HTMLElement)) return;
    const current = stage.querySelector(".agentRunsTreeNode.current");
    if (!(current instanceof HTMLElement)) return;
    const behavior = smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
    current.scrollIntoView({ block: "center", inline: "nearest", behavior });
    agentRunsTreeFocusNodeId = current.dataset.agentRunsNodeId || agentRunsTreeFocusNodeId;
    if (smooth) {
      const currentControl = current.querySelector(".agentRunsTreeNodePrimary");
      if (currentControl instanceof HTMLElement) currentControl.focus({ preventScroll: true });
    }
    if (smooth) {
      current.classList.remove("located");
      requestAnimationFrame(() => {
        if (!current.isConnected) return;
        current.classList.add("located");
        setTimeout(() => current.classList.remove("located"), 900);
      });
    }
  }

  function scrollAgentRunsTreeBoundary(boundary) {
    const viewport = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeViewport");
    if (!(viewport instanceof HTMLElement)) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    viewport.scrollTo({
      top: boundary === "last" ? viewport.scrollHeight : 0,
      behavior,
    });
  }

  function findAgentRunsTreeFocusElement(stage) {
    if (!(stage instanceof HTMLElement)) return null;
    if (agentRunsTreeFocusNodeId) {
      const selector = '.agentRunsTreeNodePrimary[data-agent-runs-node-id="' + cssEscape(agentRunsTreeFocusNodeId) + '"]';
      const focused = stage.querySelector(selector);
      if (focused instanceof HTMLElement) return focused;
    }
    const current = stage.querySelector(".agentRunsTreeNode.current .agentRunsTreeNodePrimary");
    return current instanceof HTMLElement ? current : null;
  }

  function formatAgentRunsTreeSummary() {
    return formatTemplate(
      getSafeUiText(i18n.agentRunsRelatedCount, localization.defaults.agentRunsRelatedCount),
      agentRunsModel?.agentCount || 0,
    );
  }

  function scheduleAgentRunsTreeRelayout() {
    if (!agentRunsOverlayOpen || !(agentRunsOverlayRootEl instanceof HTMLElement)) return;
    if (agentRunsTreeRenderFrame) cancelAnimationFrame(agentRunsTreeRenderFrame);
    agentRunsTreeRenderFrame = requestAnimationFrame(() => {
      agentRunsTreeRenderFrame = 0;
      const viewport = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeViewport");
      const stage = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeStage");
      if (!(viewport instanceof HTMLElement) || !(stage instanceof HTMLElement) || !agentRunsModel) return;
      layoutAgentRunsTree(viewport, stage, buildAgentRunsGraph(agentRunsModel));
    });
  }

  function attachAgentRunsOverlayResize(handle, surface) {
    if (!(handle instanceof HTMLElement) || !(surface instanceof HTMLElement)) return;
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || agentRunsOverlayResizeState) return;
      event.preventDefault();
      event.stopPropagation();
      agentRunsOverlayResizeState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: surface.getBoundingClientRect().width,
        handle,
      };
      handle.setPointerCapture(event.pointerId);
      document.body.classList.add("agentRunsOverlayResizing");
    });
    handle.addEventListener("pointermove", (event) => {
      const state = agentRunsOverlayResizeState;
      if (!state || state.pointerId !== event.pointerId || state.handle !== handle) return;
      event.preventDefault();
      agentRunsOverlayWidth = clampAgentRunsOverlayWidth(state.startWidth + (state.startX - event.clientX));
      applyAgentRunsOverlayWidth(surface);
    });
    const finishResize = (event) => {
      const state = agentRunsOverlayResizeState;
      if (!state || state.pointerId !== event.pointerId || state.handle !== handle) return;
      cancelAgentRunsOverlayResize(true);
    };
    handle.addEventListener("pointerup", finishResize);
    handle.addEventListener("pointercancel", finishResize);
    handle.addEventListener("lostpointercapture", finishResize);
    handle.addEventListener("dblclick", (event) => {
      event.preventDefault();
      agentRunsOverlayWidth = null;
      applyAgentRunsOverlayWidth(surface);
      persistAgentRunsOverlayState();
    });
  }

  function cancelAgentRunsOverlayResize(persist) {
    const state = agentRunsOverlayResizeState;
    agentRunsOverlayResizeState = null;
    document.body.classList.remove("agentRunsOverlayResizing");
    if (state?.handle instanceof HTMLElement && state.handle.hasPointerCapture(state.pointerId)) {
      state.handle.releasePointerCapture(state.pointerId);
    }
    if (state && persist) persistAgentRunsOverlayState();
  }

  function applyAgentRunsOverlayWidth(surface = agentRunsOverlayRootEl?.querySelector(".agentRunsOverlaySurface")) {
    if (!(surface instanceof HTMLElement)) return;
    if (agentRunsOverlayWidth == null) {
      surface.style.removeProperty("--chv-agent-runs-overlay-width");
    } else {
      surface.style.setProperty("--chv-agent-runs-overlay-width", agentRunsOverlayWidth + "px");
    }
    scheduleAgentRunsTreeRelayout();
  }

  function normalizeAgentRunsOverlayWidth(value) {
    const width = Number(value);
    if (!Number.isFinite(width) || width <= 0) return null;
    return Math.min(100000, Math.max(MIN_AGENT_RUNS_OVERLAY_WIDTH, Math.round(width)));
  }

  function clampAgentRunsOverlayWidth(value) {
    const availableWidth = Math.max(1, window.innerWidth - AGENT_RUNS_OVERLAY_HORIZONTAL_MARGIN);
    const minimumWidth = Math.min(MIN_AGENT_RUNS_OVERLAY_WIDTH, availableWidth);
    const width = Number(value);
    if (!Number.isFinite(width)) return minimumWidth;
    return Math.max(minimumWidth, Math.min(Math.round(width), availableWidth));
  }

  function rememberAgentRunsTreeViewport() {
    const viewport = agentRunsOverlayRootEl?.querySelector(".agentRunsTreeViewport");
    if (!(viewport instanceof HTMLElement)) return;
    agentRunsTreeScrollTop = viewport.scrollTop;
  }

  function persistAgentRunsOverlayState() {
    if (typeof vscode.setState !== "function") return;
    webviewState = {
      ...(webviewState && typeof webviewState === "object" ? webviewState : {}),
      agentRunsOverlayWidth,
    };
    vscode.setState(webviewState);
  }

  function openBranchOverlay(returnFocus, requestedGroupId = "") {
    if (branchNavigationPending || branchSwitchPending) return;
    closeAgentRunsOverlay({ restoreFocus: false });
    if (!branchNavigation || !(branchOverlayRootEl instanceof HTMLElement)) return;
    if (branchNavigation.groupCount < 1) {
      showToast(getSafeUiText(i18n.branchNone, localization.defaults.branchNone));
      return;
    }
    hideTurnQuotaTooltip();
    if (isMermaidPaneOpen()) closeMermaidPane({ restoreFocus: false });
    branchOverlayRestorePageSearch = isPageSearchOpen();
    if (branchOverlayRestorePageSearch) closePageSearch();
    closeBranchOccurrenceMenu();
    const shouldAnimate = !branchOverlayOpen;
    branchOverlayOpen = true;
    if (shouldAnimate) {
      branchOverlayFocusKey = "";
      branchOverlayRootEl.dataset.branchOverlayEnter = "true";
    }
    branchOverlayReturnFocus = returnFocus instanceof HTMLElement ? returnFocus : document.activeElement;
    const focusGroupId = requestedGroupId || branchNavigation.overlay.currentGroupId;
    const focusGroup = branchNavigation.overlay.groups.find((group) => group.id === focusGroupId);
    if (requestedGroupId) branchTreeNeedsInitialFit = true;
    if (requestedGroupId && focusGroup) branchNavigation.overlay.currentGroupId = requestedGroupId;
    const focusChoice = focusGroup?.choices.find((choice) => choice.choiceIndex === focusGroup.currentChoiceIndex) || focusGroup?.choices[0];
    branchTreeFocusNodeId = focusGroup && focusChoice ? "branch-start:" + focusGroup.id + ":" + focusChoice.id : "";
    if (requestedGroupId && !focusGroup) requestBranchTreePage("", requestedGroupId);
    syncSessionOverlayDocumentKeydown();
    persistBranchOverlayState();
    renderBranchOverlay();
  }

  function closeBranchOverlay(options = {}) {
    if (!(branchOverlayRootEl instanceof HTMLElement)) return;
    cancelSessionOverlayBackdropFocus();
    rememberBranchTreeViewport();
    cancelBranchOverlayResize(false);
    branchOverlayOpen = false;
    syncSessionOverlayDocumentKeydown();
    branchOverlayPagePending = false;
    if (branchTreeRenderFrame) cancelAnimationFrame(branchTreeRenderFrame);
    branchTreeRenderFrame = 0;
    branchOverlayRootEl.hidden = true;
    branchOverlayRootEl.replaceChildren();
    delete branchOverlayRootEl.dataset.branchOverlayEnter;
    branchOverlayRootEl.onkeydown = null;
    branchOverlayRootEl.onpointerdown = null;
    branchOverlayRootEl.onfocusin = null;
    document.body.classList.remove("branchOverlayOpen");
    if (scrollRootEl instanceof HTMLElement) scrollRootEl.inert = false;
    if (toolbarEl instanceof HTMLElement) toolbarEl.inert = false;
    closeBranchOccurrenceMenu();
    persistBranchOverlayState();
    updateToolbar();
    if (options.restoreFocus !== false && branchOverlayReturnFocus instanceof HTMLElement) {
      branchOverlayReturnFocus.focus();
    }
    branchOverlayReturnFocus = null;
    branchOverlayFocusKey = "";
    const restorePageSearch = options.restorePageSearch !== false && branchOverlayRestorePageSearch;
    branchOverlayRestorePageSearch = false;
    if (restorePageSearch) openPageSearch();
  }

  function handleBranchOverlayFocusIn(event) {
    if (
      !branchOverlayOpen ||
      !(branchOverlayRootEl instanceof HTMLElement)
    ) {
      return;
    }
    const key = getSessionOverlayFocusKey(branchOverlayRootEl, event.target);
    if (key) branchOverlayFocusKey = key;
  }

  function handleBranchOverlayBackdropPointerdown(event) {
    handleSessionOverlayBackdropPointerdown(
      event,
      branchOverlayRootEl,
      branchOverlayFocusKey,
      () => branchOverlayOpen,
      findBranchOverlayFallbackFocus,
    );
  }

  function findBranchOverlayFallbackFocus() {
    if (!(branchOverlayRootEl instanceof HTMLElement)) return null;
    const stage = branchOverlayRootEl.querySelector(".branchTreeStage");
    const node = findBranchTreeFocusElement(stage);
    const primary = node?.querySelector(".branchTreeNodePrimary");
    if (isSessionOverlayFocusTarget(primary)) return primary;
    const navigate = node?.querySelector(".branchTreeNavigateButton");
    if (isSessionOverlayFocusTarget(navigate)) return navigate;
    return findSessionOverlayFocusTarget(branchOverlayRootEl, "branch:header:close");
  }

  function renderBranchOverlay() {
    if (!(branchOverlayRootEl instanceof HTMLElement) || !branchNavigation || !branchOverlayOpen) return;
    closeBranchOccurrenceMenu();
    syncSessionOverlayDocumentKeydown();
    cancelSessionOverlayBackdropFocus();
    const restoreViewportAnchor = captureBranchTreeViewportAnchor();
    rememberBranchTreeViewport();
    cancelBranchOverlayResize(true);
    const restoreScrollLeft = branchTreeScrollLeft;
    const restoreScrollTop = branchTreeScrollTop;
    branchOverlayFocusKey =
      getSessionOverlayFocusKey(branchOverlayRootEl) || branchOverlayFocusKey;
    const restoreFocusKey = branchOverlayFocusKey;
    const overlay = branchNavigation.overlay;
    const titleText = overlay.title || getSafeUiText(i18n.branchUntitled, localization.defaults.branchUntitled);
    const animateEntry = branchOverlayRootEl.dataset.branchOverlayEnter === "true";
    delete branchOverlayRootEl.dataset.branchOverlayEnter;
    branchOverlayRootEl.hidden = false;
    branchOverlayRootEl.replaceChildren();
    branchOverlayRootEl.setAttribute("role", "dialog");
    branchOverlayRootEl.setAttribute("aria-modal", "true");
    branchOverlayRootEl.setAttribute("aria-label", titleText);
    branchOverlayRootEl.onpointerdown = handleBranchOverlayBackdropPointerdown;
    branchOverlayRootEl.onfocusin = handleBranchOverlayFocusIn;
    document.body.classList.add("branchOverlayOpen");
    if (scrollRootEl instanceof HTMLElement) scrollRootEl.inert = true;
    if (toolbarEl instanceof HTMLElement) toolbarEl.inert = true;

    const surface = el("section", {
      className: animateEntry ? "branchOverlaySurface entering" : "branchOverlaySurface",
    });
    applyBranchOverlayWidth(surface);
    const resizeHandle = el("div", { className: "branchOverlayResizeHandle" });
    resizeHandle.setAttribute("aria-hidden", "true");
    attachBranchOverlayResize(resizeHandle, surface);
    surface.appendChild(resizeHandle);
    const header = el("header", { className: "branchOverlayHeader" });
    const heading = el("div", { className: "branchOverlayHeading" });
    const title = el("h2", {});
    title.textContent = titleText;
    title.title = titleText;
    const summary = el("span", { className: "branchOverlaySummary" });
    summary.dataset.branchTreeSummary = "true";
    summary.textContent = formatBranchTreeSummary(overlay);
    heading.append(title, summary);
    if (overlay.relationPartial || overlay.navigationIncomplete) {
      const warning = el("span", { className: "branchOverlayWarning", role: "status" });
      warning.textContent = getSafeUiText(i18n.branchPartialWarning, localization.defaults.branchPartialWarning);
      warning.title = warning.textContent;
      heading.appendChild(warning);
    }
    if (overlay.previousCursor || overlay.nextCursor) {
      const paging = el("div", {
        className: "branchOverlayPaging",
        role: "group",
        ariaLabel: getSafeUiText(i18n.branchPageControls, localization.defaults.branchPageControls),
      });
      const appendPageButton = (cursor, label, focusKey) => {
        if (!cursor) return;
        const button = el("button", { type: "button", className: "branchOverlayPageButton" });
        button.textContent = label;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.disabled = branchNavigationPending || branchOverlayPagePending;
        button.addEventListener("click", () => requestBranchTreePage(cursor));
        setSessionOverlayFocusKey(button, focusKey);
        paging.appendChild(button);
      };
      appendPageButton(
        overlay.previousCursor,
        formatTemplate(
          getSafeUiText(i18n.branchShowPreviousPoints, localization.defaults.branchShowPreviousPoints),
          overlay.previousGroupCount,
        ),
        "branch:header:previous-page",
      );
      appendPageButton(
        overlay.nextCursor,
        formatTemplate(
          getSafeUiText(i18n.branchShowNextPoints, localization.defaults.branchShowNextPoints),
          overlay.nextGroupCount,
        ),
        "branch:header:next-page",
      );
      if (paging.childElementCount > 0) heading.appendChild(paging);
    }

    const actions = el("div", { className: "branchOverlayActions" });
    const current = createBranchIconButton(BRANCH_CENTER_ICON_SVG, getSafeUiText(i18n.branchShowCurrent, localization.defaults.branchShowCurrent), () => centerCurrentBranchTreeNode(true));
    const fit = createBranchIconButton(BRANCH_FIT_ICON_SVG, getSafeUiText(i18n.branchFit, localization.defaults.branchFit), () => fitBranchTreeToViewport(false));
    const zoomOut = createBranchIconButton(BRANCH_ZOOM_OUT_ICON_SVG, getSafeUiText(i18n.branchZoomOut, localization.defaults.branchZoomOut), () => setBranchTreeScale(branchTreeScale - 0.25));
    zoomOut.disabled = branchTreeScale <= 0.25;
    const zoomIn = createBranchIconButton(BRANCH_ZOOM_IN_ICON_SVG, getSafeUiText(i18n.branchZoomIn, localization.defaults.branchZoomIn), () => setBranchTreeScale(branchTreeScale + 0.25));
    zoomIn.disabled = branchTreeScale >= 2;
    const close = createBranchIconButton(CLOSE_ICON_SVG, getSafeUiText(i18n.branchCloseOverlay, localization.defaults.branchCloseOverlay), () => closeBranchOverlay());
    setSessionOverlayFocusKey(current, "branch:header:current");
    setSessionOverlayFocusKey(fit, "branch:header:fit");
    setSessionOverlayFocusKey(zoomOut, "branch:header:zoom-out");
    setSessionOverlayFocusKey(zoomIn, "branch:header:zoom-in");
    setSessionOverlayFocusKey(close, "branch:header:close");
    actions.append(current, fit, zoomOut, zoomIn, close);
    header.append(heading, actions);
    surface.appendChild(header);

    const viewport = el("div", {
      className: "branchTreeViewport",
      tabIndex: 0,
      role: "region",
      ariaLabel: titleText + " ・ " + formatBranchTreeSummary(overlay),
    });
    setSessionOverlayFocusKey(viewport, "branch:viewport");
    const scaler = el("div", { className: "branchTreeScaler" });
    const stage = el("div", { className: "branchTreeStage" });
    const graph = buildBranchTreeGraph(overlay);
    if (graph.nodes.length === 0) {
      const empty = el("p", { className: "branchOverlayState" });
      empty.textContent = getSafeUiText(i18n.branchNone, localization.defaults.branchNone);
      viewport.appendChild(empty);
    } else {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.classList.add("branchTreeConnectors");
      svg.setAttribute("aria-hidden", "true");
      const nodeLayer = el("div", { className: "branchTreeNodeLayer" });
      for (const node of graph.nodes) nodeLayer.appendChild(renderBranchTreeNode(node));
      stage.append(svg, nodeLayer);
      scaler.appendChild(stage);
      viewport.appendChild(scaler);
    }
    viewport.addEventListener("scroll", () => {
      branchTreeScrollLeft = viewport.scrollLeft;
      branchTreeScrollTop = viewport.scrollTop;
    }, { passive: true });
    attachBranchTreePan(viewport);
    surface.appendChild(viewport);
    branchOverlayRootEl.appendChild(surface);
    if (!branchTreeNeedsInitialFit) {
      viewport.scrollLeft = restoreScrollLeft;
      viewport.scrollTop = restoreScrollTop;
      branchTreeScrollLeft = viewport.scrollLeft;
      branchTreeScrollTop = viewport.scrollTop;
    }
    branchOverlayRootEl.onkeydown = handleBranchOverlayKeydown;
    updateToolbar();
    updateBranchControlDisabledState();

    if (graph.nodes.length > 0) {
      if (branchTreeRenderFrame) cancelAnimationFrame(branchTreeRenderFrame);
      branchTreeRenderFrame = requestAnimationFrame(() => {
        branchTreeRenderFrame = 0;
        layoutBranchTree(viewport, scaler, stage, graph);
        if (branchTreeNeedsInitialFit) {
          branchTreeNeedsInitialFit = false;
          fitBranchTreeToViewport(true);
          centerCurrentBranchTreeNode(false);
        } else {
          if (!restoreBranchTreeViewportAnchor(viewport, stage, restoreViewportAnchor)) {
            viewport.scrollLeft = restoreScrollLeft;
            viewport.scrollTop = restoreScrollTop;
          }
          branchTreeScrollLeft = viewport.scrollLeft;
          branchTreeScrollTop = viewport.scrollTop;
        }
        restoreSessionOverlayFocus(
          branchOverlayRootEl,
          restoreFocusKey,
          findBranchOverlayFallbackFocus,
        );
      });
    } else {
      requestAnimationFrame(() => {
        restoreSessionOverlayFocus(
          branchOverlayRootEl,
          restoreFocusKey,
          findBranchOverlayFallbackFocus,
        );
      });
    }
  }

  function buildBranchTreeGraph(overlay) {
    const nodes = [];
    const nodeById = new Map();
    const loadedGroupById = new Map(overlay.groups.map((group) => [group.id, group]));
    const childrenByOwner = new Map();
    for (const group of overlay.groups) {
      if (!group.parentGroupId || !group.parentChoiceId) continue;
      const key = group.parentGroupId + ":" + group.parentChoiceId;
      const children = childrenByOwner.get(key) || [];
      children.push(group);
      childrenByOwner.set(key, children);
    }
    const renderedGroups = new Set();
    let currentNodeId = "";

    const addNode = (node) => {
      if (!node || !node.id || nodeById.has(node.id) || nodes.length >= MAX_BRANCH_OVERLAY_CARDS) return "";
      nodes.push(node);
      nodeById.set(node.id, node);
      if (node.current && !currentNodeId) currentNodeId = node.id;
      return node.id;
    };

    const addCollapsedChoices = (id, parentId, count, cursor, group) => addNode({
      id,
      parentId,
      kind: "collapsed",
      label: formatTemplate(getSafeUiText(i18n.branchCollapsedChoices, localization.defaults.branchCollapsedChoices), count),
      preview: "",
      current: false,
      collapsedCount: count,
      cursor,
      group,
    });

    const buildGroup = (group, attachedParentId) => {
      if (!group || renderedGroups.has(group.id) || nodes.length >= MAX_BRANCH_OVERLAY_CARDS) return;
      renderedGroups.add(group.id);
      const primaryChoice = group.choices.find((choice) => choice.choiceIndex === group.currentChoiceIndex) || group.choices[0];
      const primaryOccurrence = primaryChoice && primaryChoice.occurrences[0];
      let parentId = attachedParentId || "";
      const firstAnchor = group.commonRange && group.commonRange.first ? group.commonRange.first : primaryOccurrence && primaryOccurrence.historyFirst;
      const beforeAnchor = group.commonRange && group.commonRange.last ? group.commonRange.last : primaryOccurrence && primaryOccurrence.preBranch;
      const startsAtHistoryFirst = Boolean(
        !attachedParentId &&
        firstAnchor &&
        primaryOccurrence &&
        !primaryOccurrence.preBranch &&
        anchorsMatch(firstAnchor, primaryOccurrence.branchStart),
      );
      if (!attachedParentId) {
        if (firstAnchor && !startsAtHistoryFirst) {
          const combinedWithBefore = anchorsMatch(firstAnchor, beforeAnchor);
          const firstId = "history-first:" + group.id;
          parentId = addNode({
            id: firstId,
            parentId: "",
            kind: "historyFirst",
            label: combinedWithBefore
              ? getSafeUiText(i18n.branchHistoryStartAndBefore, localization.defaults.branchHistoryStartAndBefore)
              : getSafeUiText(i18n.branchHistoryStart, localization.defaults.branchHistoryStart),
            anchor: firstAnchor,
            preview: firstAnchor.preview || "",
            current: false,
            group,
            choice: primaryChoice,
            targetKind: combinedWithBefore ? "preBranch" : "historyFirst",
          }) || parentId;
        }
      }

      if (beforeAnchor && (!parentId || !anchorsMatch(beforeAnchor, nodeById.get(parentId) && nodeById.get(parentId).anchor))) {
        const beforeId = "before:" + group.id;
        parentId = addNode({
          id: beforeId,
          parentId,
          kind: "preBranch",
          label: getSafeUiText(i18n.branchBefore, localization.defaults.branchBefore),
          anchor: beforeAnchor,
          preview: beforeAnchor.preview || "",
          current: false,
          group,
          choice: primaryChoice,
          targetKind: "preBranch",
        }) || parentId;
      }

      if (group.previousChoiceCursor) addCollapsedChoices("choice-prev:" + group.id, parentId, group.previousChoiceCount, group.previousChoiceCursor, group);

      for (const choice of group.choices) {
        if (nodes.length >= MAX_BRANCH_OVERLAY_CARDS - 2) break;
        const occurrence = choice.occurrences[0];
        if (!occurrence) continue;
        const currentChoice = group.activeLineage && choice.choiceIndex === group.currentChoiceIndex;
        const nestedGroups = childrenByOwner.get(group.id + ":" + choice.id) || [];
        const combined = anchorsMatch(occurrence.branchStart, occurrence.historyEnd);
        const endsAtBranchPoint = combined && anchorsMatch(occurrence.preBranch, occurrence.branchStart);
        const branchedFromStart = !occurrence.preBranch && anchorsMatch(occurrence.historyFirst, occurrence.branchStart);
        const routeBeforeAnchor = occurrence.preBranch && !anchorsMatchExactly(occurrence.preBranch, beforeAnchor)
          ? occurrence.preBranch
          : null;
        const startId = "branch-start:" + group.id + ":" + choice.id;
        const startLabel = getSafeUiText(i18n.branchDestination, localization.defaults.branchDestination);
        const effectiveStartId = addNode({
          id: startId,
          parentId,
          kind: endsAtBranchPoint ? "branchTerminal" : combined ? "branchStartEnd" : "branchStart",
          label: endsAtBranchPoint
            ? startLabel
            : [
                branchedFromStart ? getSafeUiText(i18n.branchFromStart, localization.defaults.branchFromStart) : "",
                startLabel,
                combined ? getSafeUiText(i18n.branchEnd, localization.defaults.branchEnd) : "",
              ].filter(Boolean).join(" · "),
          anchor: endsAtBranchPoint ? occurrence.historyEnd : occurrence.branchStart,
          preview: endsAtBranchPoint ? "" : choice.preview || occurrence.branchStart.preview || "",
          terminalText: endsAtBranchPoint
            ? getSafeUiText(i18n.branchEndsHere, localization.defaults.branchEndsHere)
            : "",
          beforeAnchor: endsAtBranchPoint ? null : routeBeforeAnchor,
          current: currentChoice,
          group,
          choice,
          targetKind: endsAtBranchPoint ? "historyEnd" : "branchStart",
        });
        if (!effectiveStartId) continue;

        for (const nested of nestedGroups) buildGroup(nested, effectiveStartId);

        if (!combined && nestedGroups.length === 0 && occurrence.historyEnd && nodes.length < MAX_BRANCH_OVERLAY_CARDS) {
          addNode({
            id: "history-end:" + group.id + ":" + choice.id,
            parentId: effectiveStartId,
            kind: "historyEnd",
            label: getSafeUiText(i18n.branchEnd, localization.defaults.branchEnd),
            anchor: occurrence.historyEnd,
            preview: occurrence.historyEnd.preview || "",
            current: currentChoice,
            group,
            choice,
            targetKind: "historyEnd",
          });
        }
      }

      if (group.nextChoiceCursor) addCollapsedChoices("choice-next:" + group.id, parentId, group.nextChoiceCount, group.nextChoiceCursor, group);
    };

    const roots = overlay.groups.filter((group) => !group.parentGroupId || !loadedGroupById.has(group.parentGroupId));
    for (const group of roots) buildGroup(group, "");
    for (const group of overlay.groups) {
      if (!renderedGroups.has(group.id)) buildGroup(group, "");
    }
    const currentPathNodeIds = new Set();
    for (const currentNode of nodes.filter((node) => node.current)) {
      let cursor = currentNode;
      const visited = new Set();
      while (cursor && !visited.has(cursor.id)) {
        visited.add(cursor.id);
        currentPathNodeIds.add(cursor.id);
        cursor = cursor.parentId ? nodeById.get(cursor.parentId) : null;
      }
    }
    for (const node of nodes) node.currentPath = currentPathNodeIds.has(node.id);

    return { nodes, nodeById, currentNodeId };
  }

  function renderBranchTreeNode(node) {
    const expanded = expandedBranchPreviewKeys.has(node.id);
    const terminal = node.kind === "branchTerminal";
    const card = el("article", {
      className: "branchTreeNode branchTreeNode-" + node.kind
        + (node.currentPath ? " currentPath" : "")
        + (node.current ? " current" : "")
        + (expanded ? " previewExpanded" : ""),
    });
    card.dataset.branchTreeNodeId = node.id;
    if (node.parentId) card.dataset.branchTreeParentId = node.parentId;
    if (node.current) card.setAttribute("aria-current", "true");

    const primary = terminal
      ? el("div", { className: "branchTreeNodePrimary branchTreeNodePrimary-static" })
      : el("button", { type: "button", className: "branchTreeNodePrimary" });
    if (!terminal) setSessionOverlayFocusKey(primary, "branch:node:" + node.id + ":primary");
    const badges = el("span", { className: "branchTreeNodeBadges" });
    const marker = el("span", { className: "branchTreeNodeMarker" });
    marker.textContent = node.label;
    badges.appendChild(marker);
    if (node.current) {
      const current = el("span", { className: "branchTreeNodeState" });
      current.textContent = getSafeUiText(i18n.branchCurrent, localization.defaults.branchCurrent);
      badges.appendChild(current);
    }
    primary.appendChild(badges);
    if (node.anchor && !terminal) {
      const anchor = el("span", { className: "branchTreeNodeAnchor" });
      const anchorText = formatBranchAnchor(node.anchor);
      anchor.textContent = anchorText;
      anchor.title = anchorText;
      primary.appendChild(anchor);
    }
    if (terminal) {
      const terminalText = el("span", { className: "branchTreeNodeTerminal" });
      terminalText.textContent = node.terminalText || getSafeUiText(i18n.branchEndsHere, localization.defaults.branchEndsHere);
      primary.appendChild(terminalText);
    } else if (node.preview) {
      const preview = el("span", { className: "branchTreeNodePreview" });
      preview.textContent = node.preview;
      primary.appendChild(preview);
    }
    if (!terminal && node.beforeAnchor && !anchorsMatch(node.beforeAnchor, node.anchor)) {
      const before = el("span", { className: "branchTreeNodeBefore" });
      const beforeText = getSafeUiText(i18n.branchBefore, localization.defaults.branchBefore) + " · " + formatBranchAnchor(node.beforeAnchor);
      before.textContent = beforeText;
      before.title = beforeText;
      primary.appendChild(before);
    }

    if (node.kind === "collapsed") {
      primary.dataset.branchTreeCursorAvailable = String(Boolean(node.cursor));
      primary.title = node.label;
      primary.disabled = branchOverlayPagePending || !node.cursor;
      primary.addEventListener("click", () => {
        if (node.group) requestBranchTreeChoicePage(node.group, node.cursor);
      });
    } else if (!terminal) {
      primary.disabled = !node.preview;
      if (node.preview) primary.setAttribute("aria-expanded", String(expanded));
      primary.addEventListener("click", () => {
        branchTreeFocusNodeId = node.id;
        toggleBranchTreeNodePreview(node);
      });
    }
    if (!terminal) primary.addEventListener("focus", () => { branchTreeFocusNodeId = node.id; });
    card.appendChild(primary);

    const actions = el("div", { className: "branchTreeNodeActions" });
    if (node.kind !== "collapsed" && shouldShowBranchPreviewToggle(node.preview)) {
      const expand = createBranchIconButton(
        expanded ? NAV_UP_ICON_SVG : NAV_DOWN_ICON_SVG,
        expanded ? getSafeUiText(i18n.branchCollapsePreview, localization.defaults.branchCollapsePreview) : getSafeUiText(i18n.branchExpandPreview, localization.defaults.branchExpandPreview),
        () => {
          branchTreeFocusNodeId = node.id;
          toggleBranchTreeNodePreview(node);
        },
        "branchTreePreviewButton branchIconButton",
      );
      expand.dataset.branchPreviewToggle = "true";
      setSessionOverlayFocusKey(expand, "branch:node:" + node.id + ":preview");
      expand.hidden = !expanded;
      expand.addEventListener("focus", () => { branchTreeFocusNodeId = node.id; });
      actions.appendChild(expand);
    }
    if (node.kind !== "collapsed" && node.group && node.choice) {
      const navigateLabel = [
        getSafeUiText(i18n.branchOpenInChat, localization.defaults.branchOpenInChat),
        node.label,
        node.current ? getSafeUiText(i18n.branchCurrent, localization.defaults.branchCurrent) : "",
        node.anchor ? formatBranchAnchor(node.anchor) : "",
      ].filter(Boolean).join(" · ");
      const navigate = createBranchIconButton(
        PATCH_JUMP_ICON_SVG,
        navigateLabel,
        () => {
          branchTreeFocusNodeId = node.id;
          requestBranchChoice(node.group, node.choice, "direct", navigate, node.targetKind);
        },
        "branchTreeNavigateButton branchIconButton",
      );
      setSessionOverlayFocusKey(navigate, "branch:node:" + node.id + ":navigate");
      navigate.disabled = branchSwitchPending || branchOverlayPagePending;
      navigate.addEventListener("focus", () => { branchTreeFocusNodeId = node.id; });
      actions.appendChild(navigate);
    }
    if (actions.childElementCount > 0) card.appendChild(actions);

    if (!terminal) {
      if (node.kind === "collapsed") {
        primary.setAttribute("aria-label", node.label);
      } else {
        const actionLabel = expanded
          ? getSafeUiText(i18n.branchCollapsePreview, localization.defaults.branchCollapsePreview)
          : getSafeUiText(i18n.branchExpandPreview, localization.defaults.branchExpandPreview);
        primary.setAttribute("aria-label", [
          actionLabel,
          node.label,
          node.current ? getSafeUiText(i18n.branchCurrent, localization.defaults.branchCurrent) : "",
          node.anchor ? formatBranchAnchor(node.anchor) : "",
          node.preview || "",
        ].filter(Boolean).join(" ・ "));
      }
    }
    return card;
  }

  function toggleBranchTreeNodePreview(node) {
    if (!node?.preview) return;
    rememberBranchTreeViewport();
    if (expandedBranchPreviewKeys.has(node.id)) expandedBranchPreviewKeys.delete(node.id);
    else expandedBranchPreviewKeys.add(node.id);
    renderBranchOverlay();
  }

  function attachBranchTreePan(viewport) {
    if (!(viewport instanceof HTMLElement)) return;
    let pan = null;
    let suppressNextClick = false;

    const finishPan = (event, suppressClick) => {
      if (!pan || (event && event.pointerId !== pan.pointerId)) return;
      const pointerId = pan.pointerId;
      const dragged = pan.dragging;
      pan = null;
      viewport.classList.remove("panning");
      if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
      if (!dragged) return;
      rememberBranchTreeViewport();
      persistBranchOverlayState();
      if (suppressClick) {
        suppressNextClick = true;
        setTimeout(() => { suppressNextClick = false; }, 0);
      }
    };

    viewport.addEventListener(
      "wheel",
      (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
        if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return;
        event.preventDefault();
        setBranchTreeScale(
          branchTreeScale + (event.deltaY < 0 ? 0.25 : -0.25),
          { clientX: event.clientX, clientY: event.clientY },
        );
      },
      { passive: false },
    );

    viewport.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".branchTreeNodeActions, .branchOverlayActions")) return;
      const rect = viewport.getBoundingClientRect();
      if (event.clientX - rect.left >= viewport.clientWidth || event.clientY - rect.top >= viewport.clientHeight) return;
      pan = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startScrollLeft: viewport.scrollLeft,
        startScrollTop: viewport.scrollTop,
        dragging: false,
      };
    });

    viewport.addEventListener("pointermove", (event) => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      const deltaX = event.clientX - pan.startX;
      const deltaY = event.clientY - pan.startY;
      if (!pan.dragging && Math.hypot(deltaX, deltaY) < DIAGRAM_PAN_THRESHOLD_PX) return;
      if (!pan.dragging) {
        pan.dragging = true;
        viewport.classList.add("panning");
        viewport.setPointerCapture(event.pointerId);
        closeBranchOccurrenceMenu();
      }
      event.preventDefault();
      viewport.scrollLeft = pan.startScrollLeft - deltaX;
      viewport.scrollTop = pan.startScrollTop - deltaY;
    });

    viewport.addEventListener("pointerup", (event) => finishPan(event, true));
    viewport.addEventListener("pointercancel", (event) => finishPan(event, false));
    viewport.addEventListener("lostpointercapture", (event) => finishPan(event, false));
    viewport.addEventListener("pointerleave", (event) => {
      if (pan && !pan.dragging && event.pointerId === pan.pointerId) pan = null;
    });
    viewport.addEventListener("click", (event) => {
      if (!suppressNextClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressNextClick = false;
    }, true);
  }

  function shouldShowBranchPreviewToggle(preview) {
    return String(preview || "").trim().length > 0;
  }

  function anchorsMatch(left, right) {
    return Boolean(left && right && left.role === right.role && left.chatMessageIndex === right.chatMessageIndex);
  }

  function anchorsMatchExactly(left, right) {
    return anchorsMatch(left, right) && (left.timestampIso || "") === (right.timestampIso || "");
  }

  function layoutBranchTree(viewport, scaler, stage, graph) {
    const elements = new Map();
    for (const element of stage.querySelectorAll("[data-branch-tree-node-id]")) {
      if (element instanceof HTMLElement) elements.set(element.dataset.branchTreeNodeId || "", element);
    }
    updateBranchPreviewToggleVisibility(stage);
    const childrenByParent = new Map();
    for (const node of graph.nodes) {
      if (!node.parentId || !graph.nodeById.has(node.parentId)) continue;
      const children = childrenByParent.get(node.parentId) || [];
      children.push(node.id);
      childrenByParent.set(node.parentId, children);
    }
    const roots = graph.nodes.filter((node) => !node.parentId || !graph.nodeById.has(node.parentId));
    const depthById = new Map();
    const resolving = new Set();
    const resolveDepth = (node) => {
      if (!node || !node.parentId || !graph.nodeById.has(node.parentId)) return 0;
      const cached = depthById.get(node.id);
      if (cached !== undefined) return cached;
      if (resolving.has(node.id)) return 0;
      resolving.add(node.id);
      const depth = Math.min(100, resolveDepth(graph.nodeById.get(node.parentId)) + 1);
      resolving.delete(node.id);
      depthById.set(node.id, depth);
      return depth;
    };
    for (const node of graph.nodes) depthById.set(node.id, resolveDepth(node));

    const rowHeightByDepth = new Map();
    for (const node of graph.nodes) {
      const element = elements.get(node.id);
      const depth = depthById.get(node.id) || 0;
      rowHeightByDepth.set(depth, Math.max(rowHeightByDepth.get(depth) || 0, element?.offsetHeight || 90));
    }
    const yByDepth = new Map();
    let nextY = 28;
    const maxDepth = Math.max(0, ...Array.from(depthById.values()));
    for (let depth = 0; depth <= maxDepth; depth += 1) {
      yByDepth.set(depth, nextY);
      nextY += (rowHeightByDepth.get(depth) || 90) + 76;
    }

    const positionById = new Map();
    let leafX = 28;
    const placing = new Set();
    const place = (nodeId) => {
      const known = positionById.get(nodeId);
      if (known) return known;
      const element = elements.get(nodeId);
      const width = element?.offsetWidth || 260;
      const childIds = childrenByParent.get(nodeId) || [];
      let center;
      if (childIds.length === 0 || placing.has(nodeId)) {
        center = leafX + width / 2;
        leafX += width + 48;
      } else {
        placing.add(nodeId);
        const childCenters = childIds.map((childId) => place(childId).center);
        placing.delete(nodeId);
        center = (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
      }
      const depth = depthById.get(nodeId) || 0;
      const position = { x: Math.max(20, center - width / 2), y: yByDepth.get(depth) || 28, width, center };
      positionById.set(nodeId, position);
      return position;
    };
    for (const root of roots) place(root.id);

    let stageWidth = 320;
    let stageHeight = nextY + 24;
    for (const node of graph.nodes) {
      const element = elements.get(node.id);
      const position = positionById.get(node.id);
      if (!element || !position) continue;
      element.style.left = position.x + "px";
      element.style.top = position.y + "px";
      stageWidth = Math.max(stageWidth, position.x + element.offsetWidth + 28);
      stageHeight = Math.max(stageHeight, position.y + element.offsetHeight + 28);
    }
    stage.dataset.branchTreeWidth = String(Math.ceil(stageWidth));
    stage.dataset.branchTreeHeight = String(Math.ceil(stageHeight));
    stage.style.width = stageWidth + "px";
    stage.style.height = stageHeight + "px";

    const svg = stage.querySelector(".branchTreeConnectors");
    if (svg instanceof SVGElement) {
      svg.replaceChildren();
      svg.setAttribute("viewBox", "0 0 " + stageWidth + " " + stageHeight);
      svg.setAttribute("width", String(stageWidth));
      svg.setAttribute("height", String(stageHeight));
      const appendConnector = (pathData, segment, current) => {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", pathData);
        path.classList.add("branchTreeConnector", "branchTreeConnector-" + segment);
        if (current) path.classList.add("current");
        svg.appendChild(path);
      };
      for (const [parentId, childIds] of childrenByParent) {
        const parentElement = elements.get(parentId);
        const parent = positionById.get(parentId);
        const parentNode = graph.nodeById.get(parentId);
        if (!parentElement || !parent || !parentNode) continue;
        const fromX = parent.x + parentElement.offsetWidth / 2;
        const fromY = parent.y + parentElement.offsetHeight;
        const childTop = Math.min(...childIds.map((childId) => positionById.get(childId)?.y ?? Number.POSITIVE_INFINITY));
        if (!Number.isFinite(childTop)) continue;
        const junctionY = fromY + Math.max(24, (childTop - fromY) / 2);

        if (childIds.length > 1) {
          appendConnector("M " + fromX + " " + fromY + " V " + junctionY, "trunk", parentNode.currentPath);
        }

        for (const childId of childIds) {
          const childElement = elements.get(childId);
          const child = positionById.get(childId);
          const childNode = graph.nodeById.get(childId);
          if (!childElement || !child || !childNode) continue;
          const toX = child.x + childElement.offsetWidth / 2;
          const toY = child.y;
          const pathData = childIds.length > 1
            ? "M " + fromX + " " + junctionY + " H " + toX + " V " + toY
            : "M " + fromX + " " + fromY + " V " + junctionY + " H " + toX + " V " + toY;
          appendConnector(pathData, childIds.length > 1 ? "branch" : "direct", childNode.currentPath);
        }

        if (childIds.length < 2) continue;
        const junction = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        junction.setAttribute("cx", String(parent.x + parentElement.offsetWidth / 2));
        junction.setAttribute("cy", String(junctionY));
        junction.setAttribute("r", "3.5");
        junction.classList.add("branchTreeJunction");
        if (parentNode.currentPath) junction.classList.add("current");
        svg.appendChild(junction);
      }
    }
    applyBranchTreeScale(viewport, scaler, stage);
  }

  function updateBranchPreviewToggleVisibility(stage) {
    for (const card of stage.querySelectorAll(".branchTreeNode")) {
      if (!(card instanceof HTMLElement)) continue;
      const preview = card.querySelector(".branchTreeNodePreview");
      const button = card.querySelector("[data-branch-preview-toggle]");
      if (!(preview instanceof HTMLElement) || !(button instanceof HTMLButtonElement)) continue;
      const expanded = card.classList.contains("previewExpanded");
      button.hidden = !expanded && preview.scrollHeight <= preview.clientHeight + 1;
    }
  }

  function applyBranchTreeScale(viewport, scaler, stage) {
    const width = Math.max(1, Number(stage.dataset.branchTreeWidth) || stage.offsetWidth || 1);
    const height = Math.max(1, Number(stage.dataset.branchTreeHeight) || stage.offsetHeight || 1);
    stage.style.transform = "scale(" + branchTreeScale + ")";
    scaler.style.width = Math.ceil(width * branchTreeScale) + "px";
    scaler.style.height = Math.ceil(height * branchTreeScale) + "px";
    updateBranchTreeSummary();
    if (viewport instanceof HTMLElement) {
      branchTreeScrollLeft = viewport.scrollLeft;
      branchTreeScrollTop = viewport.scrollTop;
    }
  }

  function scheduleBranchTreeRelayout() {
    if (!branchOverlayOpen || !(branchOverlayRootEl instanceof HTMLElement)) return;
    if (branchTreeRenderFrame) cancelAnimationFrame(branchTreeRenderFrame);
    branchTreeRenderFrame = requestAnimationFrame(() => {
      branchTreeRenderFrame = 0;
      renderBranchOverlay();
    });
  }

  function setBranchTreeScale(value, anchorPoint = null) {
    const viewport = document.querySelector(".branchTreeViewport");
    const scaler = document.querySelector(".branchTreeScaler");
    const stage = document.querySelector(".branchTreeStage");
    if (!(viewport instanceof HTMLElement) || !(scaler instanceof HTMLElement) || !(stage instanceof HTMLElement)) return;
    const next = normalizeBranchTreeScale(value);
    if (next === branchTreeScale) return;
    const previousScale = Math.max(0.01, branchTreeScale);
    const viewportRect = viewport.getBoundingClientRect();
    const requestedClientX = Number(anchorPoint?.clientX);
    const requestedClientY = Number(anchorPoint?.clientY);
    const viewportAnchorX = Number.isFinite(requestedClientX)
      ? Math.max(0, Math.min(viewport.clientWidth, requestedClientX - viewportRect.left))
      : viewport.clientWidth / 2;
    const viewportAnchorY = Number.isFinite(requestedClientY)
      ? Math.max(0, Math.min(viewport.clientHeight, requestedClientY - viewportRect.top))
      : viewport.clientHeight / 2;
    const logicalAnchorX = (viewport.scrollLeft + viewportAnchorX) / previousScale;
    const logicalAnchorY = (viewport.scrollTop + viewportAnchorY) / previousScale;
    branchTreeScale = next;
    applyBranchTreeScale(viewport, scaler, stage);
    viewport.scrollLeft = Math.max(0, logicalAnchorX * branchTreeScale - viewportAnchorX);
    viewport.scrollTop = Math.max(0, logicalAnchorY * branchTreeScale - viewportAnchorY);
    branchTreeScrollLeft = viewport.scrollLeft;
    branchTreeScrollTop = viewport.scrollTop;
    persistBranchOverlayState();
    renderBranchOverlayActionsDisabledState();
  }

  function resetBranchTreeScale() {
    const viewport = document.querySelector(".branchTreeViewport");
    const scaler = document.querySelector(".branchTreeScaler");
    const stage = document.querySelector(".branchTreeStage");
    if (!(viewport instanceof HTMLElement) || !(scaler instanceof HTMLElement) || !(stage instanceof HTMLElement)) return;
    branchTreeScale = 1;
    applyBranchTreeScale(viewport, scaler, stage);
    viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2);
    viewport.scrollTop = Math.max(0, (viewport.scrollHeight - viewport.clientHeight) / 2);
    branchTreeScrollLeft = viewport.scrollLeft;
    branchTreeScrollTop = viewport.scrollTop;
    persistBranchOverlayState();
    renderBranchOverlayActionsDisabledState();
  }

  function fitBranchTreeToViewport(initial) {
    const viewport = document.querySelector(".branchTreeViewport");
    const scaler = document.querySelector(".branchTreeScaler");
    const stage = document.querySelector(".branchTreeStage");
    if (!(viewport instanceof HTMLElement) || !(scaler instanceof HTMLElement) || !(stage instanceof HTMLElement)) return;
    const width = Math.max(1, Number(stage.dataset.branchTreeWidth) || stage.offsetWidth || 1);
    const height = Math.max(1, Number(stage.dataset.branchTreeHeight) || stage.offsetHeight || 1);
    const horizontal = Math.max(0.01, (viewport.clientWidth - 40) / width);
    const vertical = Math.max(0.01, (viewport.clientHeight - 40) / height);
    const minimum = initial ? 0.5 : 0.25;
    branchTreeScale = Math.min(1, Math.max(minimum, Math.min(horizontal, vertical)));
    applyBranchTreeScale(viewport, scaler, stage);
    viewport.scrollLeft = Math.max(0, (width * branchTreeScale - viewport.clientWidth) / 2);
    viewport.scrollTop = 0;
    branchTreeScrollLeft = viewport.scrollLeft;
    branchTreeScrollTop = viewport.scrollTop;
    persistBranchOverlayState();
    renderBranchOverlayActionsDisabledState();
  }

  function centerCurrentBranchTreeNode(smooth) {
    const viewport = document.querySelector(".branchTreeViewport");
    const stage = document.querySelector(".branchTreeStage");
    if (!(viewport instanceof HTMLElement) || !(stage instanceof HTMLElement)) return;
    const current = findCurrentBranchTreeNode(stage);
    if (!(current instanceof HTMLElement)) return;
    const behavior = smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
    viewport.scrollTo({
      left: Math.max(0, (current.offsetLeft + current.offsetWidth / 2) * branchTreeScale - viewport.clientWidth / 2),
      top: Math.max(0, (current.offsetTop + current.offsetHeight / 2) * branchTreeScale - viewport.clientHeight / 2),
      behavior,
    });
    branchTreeFocusNodeId = current.dataset.branchTreeNodeId || branchTreeFocusNodeId;
    if (smooth) {
      current.classList.remove("located");
      requestAnimationFrame(() => {
        if (!current.isConnected) return;
        current.classList.add("located");
        setTimeout(() => current.classList.remove("located"), 900);
      });
    }
  }

  function findBranchTreeFocusElement(stage) {
    if (!(stage instanceof HTMLElement)) return null;
    if (branchTreeFocusNodeId) {
      const focused = stage.querySelector('[data-branch-tree-node-id="' + cssEscape(branchTreeFocusNodeId) + '"]');
      if (focused instanceof HTMLElement) return focused;
    }
    return findCurrentBranchTreeNode(stage);
  }

  function findCurrentBranchTreeNode(stage) {
    if (!(stage instanceof HTMLElement)) return null;
    const currentGroup = branchNavigation?.overlay.groups.find((group) => group.id === branchNavigation.overlay.currentGroupId);
    const currentChoice = currentGroup?.choices.find((choice) => choice.choiceIndex === currentGroup.currentChoiceIndex);
    if (currentGroup && currentChoice) {
      const nodeId = "branch-start:" + currentGroup.id + ":" + currentChoice.id;
      const node = stage.querySelector('[data-branch-tree-node-id="' + cssEscape(nodeId) + '"]');
      if (node instanceof HTMLElement) return node;
    }
    const current = stage.querySelector(".branchTreeNode.current");
    return current instanceof HTMLElement ? current : null;
  }

  function renderBranchOverlayActionsDisabledState() {
    const actions = document.querySelector(".branchOverlayActions");
    if (!(actions instanceof HTMLElement)) return;
    const buttons = actions.querySelectorAll("button");
    if (buttons[2] instanceof HTMLButtonElement) buttons[2].disabled = branchTreeScale <= 0.25;
    if (buttons[3] instanceof HTMLButtonElement) buttons[3].disabled = branchTreeScale >= 2;
  }

  function updateBranchTreeSummary() {
    if (!branchNavigation) return;
    const text = formatBranchTreeSummary(branchNavigation.overlay);
    const summary = document.querySelector("[data-branch-tree-summary]");
    if (summary instanceof HTMLElement) summary.textContent = text;
    const viewport = document.querySelector(".branchTreeViewport");
    if (viewport instanceof HTMLElement) {
      const title = branchNavigation.overlay.title || getSafeUiText(i18n.branchUntitled, localization.defaults.branchUntitled);
      viewport.setAttribute("aria-label", title + " ・ " + text);
    }
  }

  function formatBranchTreeSummary(overlay) {
    return formatTemplate(
      getSafeUiText(i18n.branchOverlaySummary, localization.defaults.branchOverlaySummary),
      overlay.totalGroupCount,
      overlay.routeCount,
      Math.round(branchTreeScale * 100),
    );
  }

  function requestBranchTreePage(cursor, groupId = "") {
    if (branchNavigationPending || !branchNavigation || branchOverlayPagePending || (!cursor && !groupId)) return;
    branchOverlayPagePending = true;
    updateBranchControlDisabledState();
    vscode.postMessage({ type: "requestClaudeBranchTreePage", generation: branchNavigation.generation, cursor, groupId });
  }

  function requestBranchTreeChoicePage(group, cursor) {
    if (branchNavigationPending || !branchNavigation || branchOverlayPagePending || !group || !cursor) return;
    branchOverlayPagePending = true;
    updateBranchControlDisabledState();
    vscode.postMessage({
      type: "requestClaudeBranchTreeChoicePage",
      generation: branchNavigation.generation,
      groupId: group.id,
      cursor,
    });
  }

  function formatBranchAnchor(anchor, includeTime = true) {
    if (!anchor) return "";
    const roleLabel = anchor.role === "assistant" ? getSafeUiText(i18n.branchRoleAssistant, localization.defaults.branchRoleAssistant) : getSafeUiText(i18n.branchRoleUser, localization.defaults.branchRoleUser);
    const parts = [roleLabel + " #" + anchor.chatMessageIndex];
    if (includeTime && anchor.timestampIso) parts.push(formatIsoYmdHms(anchor.timestampIso));
    return parts.join(" · ");
  }

  function handleBranchOverlayKeydown(event) {
    const treeHasFocus = event.target instanceof Element && event.target.closest(".branchTreeViewport");
    if (treeHasFocus && !isTextInputElement(event.target)) {
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setBranchTreeScale(branchTreeScale + 0.25);
        return;
      }
      if (event.key === "-") {
        event.preventDefault();
        setBranchTreeScale(branchTreeScale - 0.25);
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        resetBranchTreeScale();
        return;
      }
    }
    if (event.key !== "Tab" || !(branchOverlayRootEl instanceof HTMLElement)) return;
    const focusable = Array.from(branchOverlayRootEl.querySelectorAll("button:not(:disabled), [tabindex]:not([tabindex='-1'])"));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function attachBranchOverlayResize(handle, surface) {
    if (!(handle instanceof HTMLElement) || !(surface instanceof HTMLElement)) return;
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || branchOverlayResizeState) return;
      event.preventDefault();
      event.stopPropagation();
      branchOverlayResizeState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: surface.getBoundingClientRect().width,
        handle,
      };
      handle.setPointerCapture(event.pointerId);
      document.body.classList.add("branchOverlayResizing");
    });
    handle.addEventListener("pointermove", (event) => {
      const state = branchOverlayResizeState;
      if (!state || state.pointerId !== event.pointerId || state.handle !== handle) return;
      event.preventDefault();
      branchOverlayWidth = clampBranchOverlayWidth(state.startWidth + (state.startX - event.clientX));
      applyBranchOverlayWidth(surface);
    });
    const finishResize = (event) => {
      const state = branchOverlayResizeState;
      if (!state || state.pointerId !== event.pointerId || state.handle !== handle) return;
      cancelBranchOverlayResize(true);
    };
    handle.addEventListener("pointerup", finishResize);
    handle.addEventListener("pointercancel", finishResize);
    handle.addEventListener("lostpointercapture", finishResize);
    handle.addEventListener("dblclick", (event) => {
      event.preventDefault();
      branchOverlayWidth = null;
      applyBranchOverlayWidth(surface);
      persistBranchOverlayState();
    });
  }

  function cancelBranchOverlayResize(persist) {
    const state = branchOverlayResizeState;
    branchOverlayResizeState = null;
    document.body.classList.remove("branchOverlayResizing");
    if (state?.handle instanceof HTMLElement && state.handle.hasPointerCapture(state.pointerId)) {
      state.handle.releasePointerCapture(state.pointerId);
    }
    if (state && persist) persistBranchOverlayState();
  }

  function applyBranchOverlayWidth(surface = document.querySelector(".branchOverlaySurface")) {
    if (!(surface instanceof HTMLElement)) return;
    if (branchOverlayWidth == null) {
      surface.style.removeProperty("--chv-branch-overlay-width");
      return;
    }
    surface.style.setProperty("--chv-branch-overlay-width", branchOverlayWidth + "px");
  }

  function normalizeBranchOverlayWidth(value) {
    const width = Number(value);
    if (!Number.isFinite(width) || width <= 0) return null;
    return Math.min(100000, Math.max(MIN_BRANCH_OVERLAY_WIDTH, Math.round(width)));
  }

  function clampBranchOverlayWidth(value) {
    const availableWidth = Math.max(1, window.innerWidth - BRANCH_OVERLAY_HORIZONTAL_MARGIN);
    const minimumWidth = Math.min(MIN_BRANCH_OVERLAY_WIDTH, availableWidth);
    const width = Number(value);
    if (!Number.isFinite(width)) return minimumWidth;
    return Math.max(minimumWidth, Math.min(Math.round(width), availableWidth));
  }

  function rememberBranchTreeViewport() {
    const viewport = document.querySelector(".branchTreeViewport");
    if (!(viewport instanceof HTMLElement)) return;
    branchTreeScrollLeft = viewport.scrollLeft;
    branchTreeScrollTop = viewport.scrollTop;
  }

  function captureBranchTreeViewportAnchor() {
    const viewport = branchOverlayRootEl?.querySelector(".branchTreeViewport");
    const stage = branchOverlayRootEl?.querySelector(".branchTreeStage");
    if (
      !(viewport instanceof HTMLElement) ||
      !(stage instanceof HTMLElement) ||
      viewport.clientWidth < 1 ||
      viewport.clientHeight < 1
    ) {
      return null;
    }
    const viewportRect = viewport.getBoundingClientRect();
    const viewportLeft = viewportRect.left + viewport.clientLeft;
    const viewportTop = viewportRect.top + viewport.clientTop;
    const viewportRight = viewportLeft + viewport.clientWidth;
    const viewportBottom = viewportTop + viewport.clientHeight;
    const viewportCenterX = viewportLeft + viewport.clientWidth / 2;
    const viewportCenterY = viewportTop + viewport.clientHeight / 2;
    let nearest = null;
    for (const candidate of stage.querySelectorAll("[data-branch-tree-node-id]")) {
      if (!(candidate instanceof HTMLElement)) continue;
      const nodeId = candidate.dataset.branchTreeNodeId || "";
      if (!nodeId || nodeId.length > 512) continue;
      const rect = candidate.getBoundingClientRect();
      if (
        rect.right <= viewportLeft ||
        rect.left >= viewportRight ||
        rect.bottom <= viewportTop ||
        rect.top >= viewportBottom
      ) {
        continue;
      }
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const distanceX = (centerX - viewportCenterX) / viewport.clientWidth;
      const distanceY = (centerY - viewportCenterY) / viewport.clientHeight;
      const distance = distanceX * distanceX + distanceY * distanceY;
      if (!nearest || distance < nearest.distance) {
        nearest = {
          nodeId,
          viewportX: (centerX - viewportLeft) / viewport.clientWidth,
          viewportY: (centerY - viewportTop) / viewport.clientHeight,
          distance,
        };
      }
    }
    if (!nearest) return null;
    return {
      nodeId: nearest.nodeId,
      viewportX: nearest.viewportX,
      viewportY: nearest.viewportY,
    };
  }

  function restoreBranchTreeViewportAnchor(viewport, stage, anchor) {
    if (
      !(viewport instanceof HTMLElement) ||
      !(stage instanceof HTMLElement) ||
      !anchor ||
      typeof anchor.nodeId !== "string" ||
      !anchor.nodeId ||
      anchor.nodeId.length > 512 ||
      !Number.isFinite(anchor.viewportX) ||
      !Number.isFinite(anchor.viewportY) ||
      Math.abs(anchor.viewportX) > 4 ||
      Math.abs(anchor.viewportY) > 4 ||
      viewport.clientWidth < 1 ||
      viewport.clientHeight < 1
    ) {
      return false;
    }
    const candidate = stage.querySelector(
      '[data-branch-tree-node-id="' + cssEscape(anchor.nodeId) + '"]',
    );
    if (!(candidate instanceof HTMLElement)) return false;
    const viewportRect = viewport.getBoundingClientRect();
    const viewportLeft = viewportRect.left + viewport.clientLeft;
    const viewportTop = viewportRect.top + viewport.clientTop;
    const candidateRect = candidate.getBoundingClientRect();
    const currentCenterX = candidateRect.left + candidateRect.width / 2;
    const currentCenterY = candidateRect.top + candidateRect.height / 2;
    const targetCenterX = viewportLeft + viewport.clientWidth * anchor.viewportX;
    const targetCenterY = viewportTop + viewport.clientHeight * anchor.viewportY;
    viewport.scrollLeft = Math.max(0, viewport.scrollLeft + currentCenterX - targetCenterX);
    viewport.scrollTop = Math.max(0, viewport.scrollTop + currentCenterY - targetCenterY);
    return true;
  }

  function persistBranchOverlayState() {
    if (typeof vscode.setState !== "function") return;
    webviewState = {
      ...(webviewState && typeof webviewState === "object" ? webviewState : {}),
      branchOverlayOpen,
      branchOverlayWidth,
      branchTreeScale,
      branchTreeScrollLeft,
      branchTreeScrollTop,
    };
    vscode.setState(webviewState);
  }

  function normalizeBranchTreeScale(value) {
    const scale = Number(value);
    if (!Number.isFinite(scale)) return 1;
    return Math.min(2, Math.max(0.25, Math.round(scale * 100) / 100));
  }

  function normalizeBranchTreeScroll(value) {
    const offset = Number(value);
    if (!Number.isFinite(offset) || offset < 0) return 0;
    return Math.min(1000000, Math.floor(offset));
  }

  function runBranchTransition(direction) {
    if (!(scrollRootEl instanceof HTMLElement) || !direction) return;
    scrollRootEl.classList.remove("branchEnterPrevious", "branchEnterNext", "branchEnterDirect");
    const className = direction === "previous"
      ? "branchEnterPrevious"
      : direction === "next"
        ? "branchEnterNext"
        : "branchEnterDirect";
    void scrollRootEl.offsetWidth;
    scrollRootEl.classList.add(className);
    setTimeout(() => scrollRootEl.classList.remove(className), 220);
  }

  function attachBranchSwipe(control, group, previousIndex, nextIndex, previous, next) {
    let start = null;
    control.addEventListener("pointerdown", (event) => {
      if (event.target instanceof Element && event.target.closest("button")) return;
      start = { x: event.clientX, y: event.clientY, at: performance.now() };
    });
    control.addEventListener("pointerup", (event) => {
      if (!start || branchSwitchPending) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const elapsed = Math.max(1, performance.now() - start.at);
      start = null;
      if (Math.abs(dx) < 48 || Math.abs(dy) > 30 || Math.abs(dx) / elapsed < 0.18) return;
      if (dx > 0) requestBranchChoice(group, previousIndex, "previous", previous);
      else requestBranchChoice(group, nextIndex, "next", next);
    });
    control.addEventListener("pointercancel", () => { start = null; });
  }

  function normalizeBranchTransitionDirection(value) {
    return value === "previous" || value === "next" || value === "direct" ? value : "";
  }

  function mergeBranchTreePage(previous, incoming) {
    if (!previous || !incoming || incoming.groups.length === 0) return incoming;
    const previousById = new Map(previous.groups.map((group) => [group.id, group]));
    const requiredIds = new Set();
    let groupId = incoming.currentGroupId || previous.currentGroupId;
    while (groupId && !requiredIds.has(groupId)) {
      requiredIds.add(groupId);
      groupId = previousById.get(groupId)?.parentGroupId || "";
    }
    const incomingIds = new Set(incoming.groups.map((group) => group.id));
    const retained = previous.groups.filter((group) => requiredIds.has(group.id) && !incomingIds.has(group.id));
    const groups = [...incoming.groups, ...retained].sort((left, right) => left.groupIndex - right.groupIndex || left.id.localeCompare(right.id));
    const firstIncomingIndex = Math.min(...incoming.groups.map((group) => group.groupIndex));
    const lastIncomingIndex = Math.max(...incoming.groups.map((group) => group.groupIndex));
    const retainedBefore = retained.filter((group) => group.groupIndex < firstIncomingIndex).length;
    const retainedAfter = retained.filter((group) => group.groupIndex > lastIncomingIndex).length;
    return {
      ...incoming,
      groups,
      previousGroupCount: Math.max(0, incoming.previousGroupCount - retainedBefore),
      nextGroupCount: Math.max(0, incoming.nextGroupCount - retainedAfter),
    };
  }

  function mergeBranchTreeChoicePage(previous, incoming) {
    const current = previous.choices.find((choice) => choice.choiceIndex === previous.currentChoiceIndex);
    if (!current || incoming.choices.length === 0 || incoming.choices.some((choice) => choice.id === current.id)) return incoming;
    const choices = [...incoming.choices, current].sort((left, right) => left.choiceIndex - right.choiceIndex || left.id.localeCompare(right.id));
    const firstIncomingIndex = Math.min(...incoming.choices.map((choice) => choice.choiceIndex));
    const lastIncomingIndex = Math.max(...incoming.choices.map((choice) => choice.choiceIndex));
    return {
      ...incoming,
      choices,
      previousChoiceCount: Math.max(0, incoming.previousChoiceCount - (current.choiceIndex < firstIncomingIndex ? 1 : 0)),
      nextChoiceCount: Math.max(0, incoming.nextChoiceCount - (current.choiceIndex > lastIncomingIndex ? 1 : 0)),
    };
  }

  function normalizeBranchNavigation(value) {
    if (!value || typeof value !== "object" || value.version !== 3 || !Array.isArray(value.groups)) return null;
    const groups = value.groups.slice(0, 500).flatMap((rawGroup) => {
      const id = sanitizeBranchId(rawGroup && rawGroup.id, 24);
      const anchor = Number(rawGroup && rawGroup.anchorChatMessageIndex);
      const choiceCount = Math.max(0, Math.floor(Number(rawGroup && rawGroup.choiceCount) || 0));
      const choices = Array.isArray(rawGroup && rawGroup.choices)
        ? rawGroup.choices.slice(0, MAX_BRANCH_CONTROL_CHOICES).flatMap(normalizeBranchChoice)
        : [];
      const currentChoiceIndex = Number(rawGroup && rawGroup.currentChoiceIndex);
      if (!id || !Number.isSafeInteger(anchor) || anchor < 1 || choiceCount < 2 || !Number.isInteger(currentChoiceIndex)) return [];
      if (currentChoiceIndex < 0 || currentChoiceIndex >= choiceCount) return [];
      return [{ id, anchorChatMessageIndex: anchor, currentChoiceIndex, choiceCount, choices }];
    });
    const overlay = normalizeBranchOverlayPage(value.overlay);
    if (!overlay) return null;
    return {
      version: 3,
      generation: Number.isSafeInteger(Number(value.generation)) ? Number(value.generation) : 0,
      groupCount: Math.max(0, Math.floor(Number(value.groupCount) || 0)),
      groups,
      overlay,
    };
  }

  function getBranchCurrentRouteId(value) {
    const overlay = value && typeof value === "object" ? value.overlay : null;
    if (!overlay || !Array.isArray(overlay.groups)) return "";
    const currentGroupId = typeof overlay.currentGroupId === "string" ? overlay.currentGroupId : "";
    const group = overlay.groups.find((candidate) => candidate && candidate.id === currentGroupId);
    if (!group) return currentGroupId;
    const choice = Array.isArray(group.choices)
      ? group.choices.find((candidate) => candidate.choiceIndex === group.currentChoiceIndex)
      : null;
    const occurrence = Array.isArray(choice?.occurrences)
      ? choice.occurrences.find((candidate) => candidate.isCurrent) || choice.occurrences[0]
      : null;
    return [group.id, choice?.id || "", occurrence?.id || ""].join(":");
  }

  function normalizeBranchOverlayPage(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.groups)) return null;
    const groups = value.groups.slice(0, 50).flatMap((raw) => {
      const group = normalizeBranchOverlayGroup(raw);
      return group ? [group] : [];
    });
    return {
      title: String(value.title || "").slice(0, 512),
      groups,
      totalGroupCount: Math.max(0, Math.floor(Number(value.totalGroupCount) || 0)),
      routeCount: Math.max(0, Math.floor(Number(value.routeCount) || 0)),
      currentGroupId: sanitizeBranchId(value.currentGroupId, 24),
      previousCursor: sanitizeBranchCursor(value.previousCursor),
      nextCursor: sanitizeBranchCursor(value.nextCursor),
      previousGroupCount: Math.max(0, Math.floor(Number(value.previousGroupCount) || 0)),
      nextGroupCount: Math.max(0, Math.floor(Number(value.nextGroupCount) || 0)),
      relationPartial: value.relationPartial === true,
      navigationIncomplete: value.navigationIncomplete === true,
    };
  }

  function normalizeBranchOverlayGroup(raw) {
    if (!raw || typeof raw !== "object") return null;
    const id = sanitizeBranchId(raw.id, 24);
    const choiceCount = Math.max(0, Math.floor(Number(raw.choiceCount) || 0));
    const currentChoiceIndex = Number(raw.currentChoiceIndex);
    if (!id || choiceCount < 2 || !Number.isInteger(currentChoiceIndex)) return null;
    if (currentChoiceIndex < -1 || currentChoiceIndex >= choiceCount) return null;
    const choices = Array.isArray(raw.choices) ? raw.choices.slice(0, 50).flatMap(normalizeBranchChoice) : [];
    const commonFirst = normalizeBranchAnchor(raw.commonRange && raw.commonRange.first);
    const commonLast = normalizeBranchAnchor(raw.commonRange && raw.commonRange.last);
    return {
      id,
      groupIndex: Math.max(0, Math.floor(Number(raw.groupIndex) || 0)),
      parentGroupId: sanitizeBranchId(raw.parentGroupId, 24),
      parentChoiceId: sanitizeBranchId(raw.parentChoiceId, 24),
      choiceCount,
      currentChoiceIndex,
      activeLineage: raw.activeLineage === true,
      ...(commonFirst && commonLast ? { commonRange: { first: commonFirst, last: commonLast } } : {}),
      choices,
      previousChoiceCursor: sanitizeBranchCursor(raw.previousChoiceCursor),
      nextChoiceCursor: sanitizeBranchCursor(raw.nextChoiceCursor),
      previousChoiceCount: Math.max(0, Math.floor(Number(raw.previousChoiceCount) || 0)),
      nextChoiceCount: Math.max(0, Math.floor(Number(raw.nextChoiceCount) || 0)),
    };
  }

  function normalizeBranchChoice(rawChoice) {
    const choiceId = sanitizeBranchId(rawChoice && rawChoice.id, 24);
    const choiceIndex = Math.max(0, Math.floor(Number(rawChoice && rawChoice.choiceIndex) || 0));
    if (!choiceId) return [];
    const occurrences = Array.isArray(rawChoice.occurrences)
      ? rawChoice.occurrences.slice(0, MAX_BRANCH_CONTROL_OCCURRENCES).flatMap(normalizeBranchOccurrence)
      : [];
    return [{
      id: choiceId,
      choiceIndex,
      preview: String(rawChoice.preview || "").slice(0, 6000),
      occurrenceCount: Math.max(occurrences.length, Math.floor(Number(rawChoice.occurrenceCount) || 0)),
      occurrences,
    }];
  }

  function normalizeBranchOccurrence(raw) {
    const id = sanitizeBranchId(raw && raw.id, 64);
    const branchStart = normalizeBranchAnchor(raw && raw.branchStart);
    if (!id || !branchStart) return [];
    return [{
      id,
      sessionLabel: String(raw.sessionLabel || "").slice(0, 512),
      historyKind: ["beforeEdit", "afterEdit", "fork"].includes(raw.historyKind) ? raw.historyKind : undefined,
      isCurrent: raw.isCurrent === true,
      historyFirst: normalizeBranchAnchor(raw.historyFirst),
      preBranch: normalizeBranchAnchor(raw.preBranch),
      branchStart,
      historyEnd: normalizeBranchAnchor(raw.historyEnd),
      isBookmarked: raw.isBookmarked === true,
      hasTags: raw.hasTags === true,
      hasNote: raw.hasNote === true,
    }];
  }

  function normalizeBranchAnchor(raw) {
    if (!raw || typeof raw !== "object" || (raw.role !== "user" && raw.role !== "assistant")) return null;
    const chatMessageIndex = Number(raw.chatMessageIndex);
    if (!Number.isSafeInteger(chatMessageIndex) || chatMessageIndex < 1) return null;
    return {
      role: raw.role,
      chatMessageIndex,
      timestampIso: typeof raw.timestampIso === "string" ? raw.timestampIso.slice(0, 128) : "",
      preview: typeof raw.preview === "string" ? raw.preview.slice(0, 6000) : "",
    };
  }

  // A notice never changes the displayed model or accepts a path from the page.
  function applyRolloutNotice(notice) {
    const token = notice && typeof notice.token === "string" && /^[a-f0-9]{64}$/.test(notice.token) ? notice.token : "";
    const resumeTargetChanged = Boolean(token) !== Boolean(rolloutNoticeToken);
    if (token !== rolloutNoticeToken) rolloutSwitchPending = false;
    rolloutNoticeToken = token;
    if (token) invalidateQuestion();
    if (resumeTargetChanged) {
      closeResumeMethodMenu();
      updateResumeToolbarSafely();
    }
    if (!rolloutNoticeEl || !rolloutNoticeTextEl || !btnSwitchRollout) return;
    rolloutNoticeEl.hidden = !token;
    rolloutNoticeTextEl.textContent = i18n.rolloutChanged || localization.defaults.rolloutChanged;
    btnSwitchRollout.textContent = i18n.rolloutSwitch || localization.defaults.rolloutSwitch;
    btnSwitchRollout.disabled = rolloutSwitchPending;
  }

  function sanitizeBranchCursor(value) {
    const cursor = typeof value === "string" ? value.trim() : "";
    return /^(g|c)\.[0-9a-z]+\.[a-f0-9]{24}$/u.test(cursor) && cursor.length <= 256 ? cursor : "";
  }

  function sanitizeBranchId(value, length) {
    const id = typeof value === "string" ? value.trim() : "";
    return new RegExp(`^[a-f0-9]{${length}}$`, "u").test(id) ? id : "";
  }

  function updatePerformanceToolbarButton() {
    if (!(btnPerformanceMode instanceof HTMLElement)) return;
    const simplified = effectivePerformanceMode === "simplified";
    const tooltip = getPerformanceTooltip();
    setToolbarIconButton(btnPerformanceMode, simplified ? PERFORMANCE_SIMPLIFIED_ICON_SVG : PERFORMANCE_NORMAL_ICON_SVG, tooltip);
    btnPerformanceMode.dataset.mode = effectivePerformanceMode;
    btnPerformanceMode.dataset.configuredMode = configuredPerformanceMode;
    btnPerformanceMode.setAttribute("aria-pressed", simplified ? "true" : "false");
  }

  function updatePathModeToolbarButton() {
    if (!(btnPathMode instanceof HTMLButtonElement)) return;
    const effectiveMode = getEffectivePathMode();
    const relocated = effectiveMode === "relocated";
    const tooltip = pathModeEnabled
      ? relocated
        ? getSafeUiText(i18n.pathModeRelocatedTooltip, localization.defaults.pathModeRelocatedTooltip)
        : getSafeUiText(i18n.pathModeRecordedTooltip, localization.defaults.pathModeRecordedTooltip)
      : getSafeUiText(i18n.pathModeDisabledTooltip, localization.defaults.pathModeDisabledTooltip);
    setToolbarIconButton(btnPathMode, relocated ? PATH_RELOCATED_ICON_SVG : PATH_RECORDED_ICON_SVG, tooltip);
    btnPathMode.disabled = !pathModeEnabled;
    btnPathMode.dataset.mode = effectiveMode;
    btnPathMode.setAttribute("aria-pressed", relocated ? "true" : "false");
  }

  function toggleTemporaryPerformanceMode() {
    temporaryPerformanceMode = getNextTemporaryPerformanceMode();
    updateEffectivePerformanceMode();
    updateToolbar();
    showToast(getPerformanceSwitchToast(), { durationMs: 2400, key: "performanceMode" });
  }

  function updateEffectivePerformanceMode(options = {}) {
    const previousMode = effectivePerformanceMode;
    const nextMode = resolveEffectivePerformanceMode();
    effectivePerformanceMode = nextMode;
    document.body.classList.toggle("performanceSimplified", nextMode === "simplified");

    if (
      options.showAutoToast === true &&
      getSelectedPerformanceMode() === "auto" &&
      nextMode === "simplified" &&
      !autoPerformanceToastShown
    ) {
      autoPerformanceToastShown = true;
      showToast(getSafeUiText(i18n.performanceLargeHistoryToast, localization.defaults.performanceLargeHistoryToast), {
        durationMs: 3600,
        key: "performanceMode",
      });
    }

    debugPerformanceModeIfChanged(previousMode, nextMode);
  }

  function getNextTemporaryPerformanceMode() {
    const currentMode = getSelectedPerformanceMode();
    if (currentMode === "auto") return "normal";
    if (currentMode === "normal") return "simplified";
    return "auto";
  }

  function getPerformanceSwitchToast() {
    if (temporaryPerformanceMode === "auto") {
      return getSafeUiText(i18n.performanceSwitchedAuto, localization.defaults.performanceSwitchedAuto);
    }
    return temporaryPerformanceMode === "simplified"
      ? getSafeUiText(i18n.performanceSwitchedSimplified, localization.defaults.performanceSwitchedSimplified)
      : getSafeUiText(i18n.performanceSwitchedNormal, localization.defaults.performanceSwitchedNormal);
  }

  function resolveEffectivePerformanceMode() {
    if (temporaryPerformanceMode === "normal" || temporaryPerformanceMode === "simplified") return temporaryPerformanceMode;
    if (temporaryPerformanceMode === "auto") return shouldAutoUseSimplifiedPerformance() ? "simplified" : "normal";
    if (configuredPerformanceMode === "normal" || configuredPerformanceMode === "simplified") return configuredPerformanceMode;
    return shouldAutoUseSimplifiedPerformance() ? "simplified" : "normal";
  }

  function getPerformanceTooltip() {
    if (temporaryPerformanceMode === "normal") return getSafeUiText(i18n.performanceNormal, localization.defaults.performanceNormal);
    if (temporaryPerformanceMode === "simplified") return getSafeUiText(i18n.performanceSimplified, localization.defaults.performanceSimplified);
    if (temporaryPerformanceMode === "auto") {
      return effectivePerformanceMode === "simplified"
        ? getSafeUiText(i18n.performanceAutoSimplified, localization.defaults.performanceAutoSimplified)
        : getSafeUiText(i18n.performanceAutoNormal, localization.defaults.performanceAutoNormal);
    }
    if (configuredPerformanceMode === "normal") return getSafeUiText(i18n.performanceNormal, localization.defaults.performanceNormal);
    if (configuredPerformanceMode === "simplified") return getSafeUiText(i18n.performanceSimplified, localization.defaults.performanceSimplified);
    return effectivePerformanceMode === "simplified"
      ? getSafeUiText(i18n.performanceAutoSimplified, localization.defaults.performanceAutoSimplified)
      : getSafeUiText(i18n.performanceAutoNormal, localization.defaults.performanceAutoNormal);
  }

  function getSelectedPerformanceMode() {
    return temporaryPerformanceMode === "auto" || temporaryPerformanceMode === "normal" || temporaryPerformanceMode === "simplified"
      ? temporaryPerformanceMode
      : configuredPerformanceMode;
  }

  function shouldAutoUseSimplifiedPerformance() {
    return (
      readPerformanceNumber("fileSizeBytes") >= SIMPLIFIED_FILE_SIZE_BYTES ||
      readPerformanceNumber("itemCount") >= SIMPLIFIED_ITEM_COUNT ||
      readPerformanceNumber("diffEntryCount") >= SIMPLIFIED_DIFF_ENTRY_COUNT ||
      readPerformanceNumber("diffLineEstimate") >= SIMPLIFIED_DIFF_LINE_ESTIMATE ||
      readPerformanceNumber("imageCount") >= SIMPLIFIED_IMAGE_COUNT
    );
  }

  function debugPerformanceModeIfChanged(previousMode, nextMode) {
    if (!debugLoggingEnabled) return;
    const reason = getPerformanceSimplifiedReason();
    const signature = [
      configuredPerformanceMode,
      temporaryPerformanceMode || "",
      nextMode,
      reason,
      readPerformanceNumber("fileSizeBytes"),
      readPerformanceNumber("itemCount"),
      readPerformanceNumber("diffEntryCount"),
      readPerformanceNumber("diffLineEstimate"),
      readPerformanceNumber("imageCount"),
    ].join("|");
    if (signature === lastPerformanceDebugSignature) return;
    lastPerformanceDebugSignature = signature;
    debugWebview("chatPerformance", "effective", {
      configured: configuredPerformanceMode,
      temporary: temporaryPerformanceMode || "none",
      previous: previousMode,
      effective: nextMode,
      reason,
      fileSizeBytes: readPerformanceNumber("fileSizeBytes"),
      items: readPerformanceNumber("itemCount"),
      patchEntries: readPerformanceNumber("diffEntryCount"),
      diffLineEstimate: readPerformanceNumber("diffLineEstimate"),
      images: readPerformanceNumber("imageCount"),
    });
  }

  function getPerformanceSimplifiedReason() {
    if (effectivePerformanceMode !== "simplified") return "none";
    if (getSelectedPerformanceMode() === "simplified") return "manual";
    if (readPerformanceNumber("fileSizeBytes") >= SIMPLIFIED_FILE_SIZE_BYTES) return "fileSizeBytes";
    if (readPerformanceNumber("itemCount") >= SIMPLIFIED_ITEM_COUNT) return "itemCount";
    if (readPerformanceNumber("diffEntryCount") >= SIMPLIFIED_DIFF_ENTRY_COUNT) return "diffEntryCount";
    if (readPerformanceNumber("diffLineEstimate") >= SIMPLIFIED_DIFF_LINE_ESTIMATE) return "diffLineEstimate";
    if (readPerformanceNumber("imageCount") >= SIMPLIFIED_IMAGE_COUNT) return "imageCount";
    return "none";
  }

  function readPerformanceNumber(key) {
    const value = performanceStats && typeof performanceStats === "object" ? Number(performanceStats[key]) : 0;
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  }

  function normalizePerformanceMode(value) {
    return value === "normal" || value === "simplified" ? value : "auto";
  }

  function normalizePerformanceStats(value) {
    const source = value && typeof value === "object" ? value : {};
    return {
      fileSizeBytes: normalizePerformanceStatNumber(source.fileSizeBytes),
      itemCount: normalizePerformanceStatNumber(source.itemCount),
      messageChars: normalizePerformanceStatNumber(source.messageChars),
      diffGroupCount: normalizePerformanceStatNumber(source.diffGroupCount),
      diffEntryCount: normalizePerformanceStatNumber(source.diffEntryCount),
      diffLineEstimate: normalizePerformanceStatNumber(source.diffLineEstimate),
      imageCount: normalizePerformanceStatNumber(source.imageCount),
    };
  }

  function normalizePerformanceStatNumber(value) {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? Math.max(0, Math.floor(numberValue)) : 0;
  }

  function isSimplifiedPerformanceMode() {
    return effectivePerformanceMode === "simplified";
  }

  function scrollToBoundary(direction) {
    if (direction === "bottom") {
      const target = getTimelineBoundaryCard("bottom");
      if (target) {
        scrollElementIntoRootView(target, { behavior: "smooth", block: "end", endInset: getTimelineEndScrollInset(target) });
        return;
      }
      const scrollingEl = getScrollRoot();
      scrollingEl.scrollTo({ top: scrollingEl.scrollHeight, behavior: "smooth" });
      return;
    }

    const target = getTimelineBoundaryCard(direction);
    if (target) {
      scrollElementIntoRootView(target, {
        behavior: "smooth",
        block: "start",
        startInset: direction === "top" ? getTimelineStartScrollInset(target) : 0,
      });
      return;
    }

    const scrollingEl = getScrollRoot();
    const top = direction === "bottom" ? scrollingEl.scrollHeight : 0;
    scrollingEl.scrollTo({ top, behavior: "smooth" });
  }

  function requestReload(options = {}) {
    const followLatest = options.followLatest === true;
    const restoreByCard = options.restoreByCard === true;
    const includeDetails =
      options.includeDetails === true
        ? true
        : options.includeDetails === false
          ? false
          : shouldRequestFullDetailsOnReload();
    const message = {
      type: "reload",
      preserveUiState: true,
      autoScrollToBottom: followLatest,
      allowUnchangedRenderReuse: options.allowUnchangedRenderReuse === true,
      includeDetails,
    };
    detailReloadPending = includeDetails && !detailsLoaded;
    if (!followLatest && !restoreByCard) {
      message.scrollY = getScrollTop();
    }
    if (!followLatest) {
      if (typeof selectedMessageIndex === "number") {
        message.selectedMessageIndex = selectedMessageIndex;
      }
    }
    vscode.postMessage(message);
  }

  function shouldRequestFullDetailsOnReload() {
    return showDetails;
  }

  function requestFullDetailsIfNeeded(options = {}) {
    if (detailsLoaded || detailReloadPending) return;
    requestReload({
      includeDetails: true,
      preserveUiState: true,
      restoreByCard: options.restoreByCard === true,
    });
  }

  function getScrollRoot() {
    return scrollRootEl instanceof HTMLElement
      ? scrollRootEl
      : document.scrollingElement || document.documentElement;
  }

  function getScrollTop() {
    return Math.max(0, Math.floor(Number(getScrollRoot().scrollTop) || 0));
  }

  function handleScrollRootScroll() {
    releaseStickyUserSuppressionForPointerScroll();
    schedulePersistChatOpenPosition();
    schedulePersistRestorePosition();
    if (timeGuideEnabled && timeGuide) timeGuide.handleScroll();
    scheduleStickyUserOverlayUpdate();
    scheduleRunningTurnFallbackUpdate();
  }

  function isEventInsideScrollRoot(event) {
    const root = getScrollRoot();
    const target = event && event.target instanceof Node ? event.target : null;
    return !!(root instanceof HTMLElement && target && root.contains(target));
  }

  function suppressStickyUserUntilUserScroll() {
    stickyUserSuppressedUntilUserScroll = true;
    stickyUserPointerScrollIntent = false;
    expandedStickyUserKeys = new Set();
    hideStickyUserOverlay();
  }

  function resetStickyUserSuppression() {
    stickyUserSuppressedUntilUserScroll = false;
    stickyUserPointerScrollIntent = false;
  }

  function releaseStickyUserSuppressionForUserScroll() {
    stickyUserPointerScrollIntent = false;
    if (!stickyUserSuppressedUntilUserScroll) return;
    stickyUserSuppressedUntilUserScroll = false;
    scheduleStickyUserOverlayUpdate();
  }

  function releaseStickyUserSuppressionForPointerScroll() {
    if (!stickyUserPointerScrollIntent) return;
    releaseStickyUserSuppressionForUserScroll();
  }

  function handleStickyUserDirectScrollIntent(event) {
    if (!stickyUserSuppressedUntilUserScroll || !isEventInsideScrollRoot(event)) return;
    releaseStickyUserSuppressionForUserScroll();
  }

  function handleStickyUserPointerScrollIntent(event) {
    if (!stickyUserSuppressedUntilUserScroll || !isEventInsideScrollRoot(event)) return;
    if (typeof event.button === "number" && event.button !== 0) return;
    stickyUserPointerScrollIntent = true;
  }

  function handleStickyUserKeyScrollIntent(event) {
    if (!stickyUserSuppressedUntilUserScroll || !event || event.altKey || event.ctrlKey || event.metaKey) return;
    if (isTextInputElement(document.activeElement)) return;
    const key = typeof event.key === "string" ? event.key : "";
    if (!STICKY_USER_SCROLL_KEYS.has(key)) return;
    releaseStickyUserSuppressionForUserScroll();
  }

  function schedulePersistRestorePosition() {
    if (restorePositionSaveTimer) window.clearTimeout(restorePositionSaveTimer);
    restorePositionSaveTimer = window.setTimeout(() => {
      restorePositionSaveTimer = 0;
      persistRestoreState({ preserveReveal: true });
    }, RESTORE_POSITION_SAVE_DEBOUNCE_MS);
  }

  function persistRestorePosition(options = {}) {
    if (restorePositionSaveTimer && options.immediate) {
      window.clearTimeout(restorePositionSaveTimer);
      restorePositionSaveTimer = 0;
    }
    persistRestoreState({ preserveReveal: true });
  }

  function schedulePersistChatOpenPosition() {
    if (openPositionSaveTimer) window.clearTimeout(openPositionSaveTimer);
    openPositionSaveTimer = window.setTimeout(() => {
      openPositionSaveTimer = 0;
      persistCurrentChatOpenPosition();
    }, OPEN_POSITION_SAVE_DEBOUNCE_MS);
  }

  function persistCurrentChatOpenPosition(options = {}) {
    if (openPositionSaveTimer && options.immediate) {
      window.clearTimeout(openPositionSaveTimer);
      openPositionSaveTimer = 0;
    }
    if (!model || typeof model.fsPath !== "string" || !model.fsPath) {
      debugChatOpenPosition("rememberSkip", { reason: "noModel" });
      return;
    }
    const messageIndex = findTopVisibleMessageIndex();
    if (typeof messageIndex !== "number") {
      debugChatOpenPosition("rememberSkip", {
        reason: "noVisibleMessage",
        session: getDebugSessionName(model.fsPath),
        scrollTop: getScrollTop(),
      });
      return;
    }

    const updatedAt = Date.now();
    const positions =
      webviewState && webviewState.chatOpenPositions && typeof webviewState.chatOpenPositions === "object"
        ? { ...webviewState.chatOpenPositions }
        : {};
    positions[model.fsPath] = { messageIndex, updatedAt };
    trimChatOpenPositions(positions);
    webviewState = {
      ...(webviewState && typeof webviewState === "object" ? webviewState : {}),
      chatOpenPositions: positions,
    };
    if (typeof vscode.setState === "function") vscode.setState(webviewState);
    vscode.postMessage({ type: "rememberOpenPosition", fsPath: model.fsPath, messageIndex });
    debugChatOpenPosition("remember", {
      session: getDebugSessionName(model.fsPath),
      index: messageIndex,
      scrollTop: getScrollTop(),
      immediate: options.immediate === true,
    });
  }

  function findTopVisibleMessageIndex() {
    const root = getScrollRoot();
    const rootRect = root.getBoundingClientRect();
    const viewportTop = rootRect.top + 8;
    const viewportBottom = rootRect.bottom;
    let bestIndex = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    let previousIndex = null;
    let previousBottom = Number.NEGATIVE_INFINITY;

    for (const node of document.querySelectorAll("[id^='msg-']")) {
      if (!(node instanceof HTMLElement)) continue;
      const index = readMessageAnchorIndex(node);
      if (typeof index !== "number") continue;
      const rect = node.getBoundingClientRect();
      if (rect.bottom < viewportTop) {
        if (rect.bottom > previousBottom) {
          previousBottom = rect.bottom;
          previousIndex = index;
        }
        continue;
      }
      if (rect.top > viewportBottom) continue;
      const distance = Math.abs(rect.top - viewportTop);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }

    const resolvedIndex = Number.isFinite(bestIndex) ? bestIndex : previousIndex;
    if (!Number.isFinite(resolvedIndex)) return 0;
    return isFirstRenderedMessageIndex(resolvedIndex) ? 0 : resolvedIndex;
  }

  function captureTimelineScrollAnchor() {
    const targets = getRenderedTimelineVisualTargets();
    if (targets.length === 0) return null;

    const root = getScrollRoot();
    const rootRect = root.getBoundingClientRect();
    const viewportTop = rootRect.top + 8;
    const viewportBottom = rootRect.bottom;
    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const target of targets) {
      const rect = target.getBoundingClientRect();
      if (rect.bottom < viewportTop || rect.top > viewportBottom) continue;
      const score = rect.top <= viewportTop && rect.bottom >= viewportTop ? 0 : Math.abs(rect.top - viewportTop) + 1;
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }

    if (!best) best = targets[0];
    const anchor = buildTimelineScrollAnchorFromVisualTarget(best);
    if (anchor) return anchor;
    for (const target of targets) {
      const fallbackAnchor = buildTimelineScrollAnchorFromVisualTarget(target);
      if (fallbackAnchor) return fallbackAnchor;
    }
    return null;
  }

  function capturePageSearchCloseScrollAnchor() {
    const activeResult = Array.isArray(pageSearchResults) ? pageSearchResults[activePageSearchResultIndex] : null;
    const activeTarget = getPageSearchResultTargetElement(activeResult);
    if (activeTarget instanceof HTMLElement && isElementVisibleInScrollViewport(activeTarget)) {
      const activeAnchor = captureTimelineScrollAnchorFromElement(activeTarget);
      if (activeAnchor) return activeAnchor;
    }
    return captureTimelineScrollAnchor();
  }

  function captureTimelineScrollAnchorFromElement(element) {
    if (!(element instanceof HTMLElement)) return null;
    const target = element.closest(
      ".row[data-item-index], .turnMarker[data-turn-boundary], .runningTurnAnchorRow[data-running-turn-anchor='true']",
    );
    return target instanceof HTMLElement ? buildTimelineScrollAnchorFromVisualTarget(target, element) : null;
  }

  function buildTimelineScrollAnchorFromVisualTarget(target, offsetSource) {
    if (!(target instanceof HTMLElement)) return null;
    if (target.matches(".row[data-item-index]")) return buildTimelineScrollAnchorFromRow(target, offsetSource);
    if (target.classList.contains("turnMarker") && target.dataset.turnBoundary) {
      return buildTimelineScrollAnchorFromMarker(target, "turnMarker", offsetSource);
    }
    if (target.classList.contains("runningTurnAnchorRow") && target.dataset.runningTurnAnchor === "true") {
      return buildTimelineScrollAnchorFromMarker(target, "runningTurnAnchor", offsetSource);
    }
    return null;
  }

  function buildTimelineScrollAnchorFromRow(row, offsetSource) {
    if (!(row instanceof HTMLElement)) return null;
    const itemIndex = Number(row.dataset.itemIndex);
    const anchor = {
      fsPath: model && typeof model.fsPath === "string" ? model.fsPath : "",
      anchorKind: "row",
      cardKey: typeof row.dataset.cardKey === "string" ? row.dataset.cardKey : "",
      itemIndex: Number.isFinite(itemIndex) ? Math.max(0, Math.floor(itemIndex)) : 0,
      turnId: typeof row.dataset.turnId === "string" ? normalizeTurnId(row.dataset.turnId) : "",
    };
    captureTimelineScrollAnchorOffsets(anchor, row, offsetSource);
    return anchor;
  }

  function buildTimelineScrollAnchorFromMarker(marker, anchorKind, offsetSource) {
    if (!(marker instanceof HTMLElement)) return null;
    const turnId = normalizeTurnId(marker.dataset.turnId);
    if (!turnId) return null;
    const safeKind = anchorKind === "runningTurnAnchor" ? "runningTurnAnchor" : "turnMarker";
    const anchor = {
      fsPath: model && typeof model.fsPath === "string" ? model.fsPath : "",
      anchorKind: safeKind,
      turnId,
    };
    if (safeKind === "turnMarker") {
      const turnBoundary = normalizeTimelineTurnBoundary(marker.dataset.turnBoundary);
      if (turnBoundary) anchor.turnBoundary = turnBoundary;
    }
    const runKey = normalizeTurnRunKey(marker.dataset.turnRunKey);
    if (runKey) anchor.runKey = runKey;
    captureTimelineScrollAnchorOffsets(anchor, marker, offsetSource);
    return anchor;
  }

  function captureTimelineScrollAnchorOffsets(anchor, target, offsetSource) {
    if (!anchor || !(target instanceof HTMLElement)) return;
    const root = getScrollRoot();
    if (root instanceof HTMLElement) {
      const rootRect = root.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const targetOffsetTop = targetRect.top - rootRect.top;
      if (Number.isFinite(targetOffsetTop)) {
        anchor.targetOffsetTop = targetOffsetTop;
        if (anchor.anchorKind === "row") anchor.rowOffsetTop = targetOffsetTop;
        else anchor.sourceOffsetTop = targetOffsetTop;
      }
      if (offsetSource instanceof HTMLElement) {
        const sourceRect = offsetSource.getBoundingClientRect();
        const sourceOffsetTop = sourceRect.top - rootRect.top;
        if (Number.isFinite(sourceOffsetTop)) anchor.sourceOffsetTop = sourceOffsetTop;
        const sourceWithinRowTop = sourceRect.top - targetRect.top;
        if (Number.isFinite(sourceWithinRowTop)) anchor.sourceWithinRowTop = sourceWithinRowTop;
      }
    }
  }

  function getRenderedTimelineRows() {
    if (!(timelineEl instanceof HTMLElement)) return [];
    return Array.from(timelineEl.querySelectorAll(".row[data-item-index]")).filter(isRenderedTimelineVisualTarget);
  }

  function getRenderedTimelineVisualTargets() {
    if (!(timelineEl instanceof HTMLElement)) return [];
    return Array.from(
      timelineEl.querySelectorAll(
        ".row[data-item-index], .turnMarker[data-turn-boundary], .runningTurnAnchorRow[data-running-turn-anchor='true']",
      ),
    ).filter(isRenderedTimelineVisualTarget);
  }

  function restorePendingDetailScrollAnchorAfterRender(options = {}) {
    const anchor = pendingDetailScrollAnchor;
    if (!anchor) return false;
    restoreTimelineScrollAnchorAfterLayout(anchor, options.onRestored);
    if (options.clear === true) pendingDetailScrollAnchor = null;
    return true;
  }

  function clearPendingDetailScrollAnchor() {
    pendingDetailScrollAnchor = null;
    return false;
  }

  function restoreTimelineScrollAnchorAfterLayout(anchor, onRestored) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        restoreTimelineScrollAnchor(anchor, onRestored);
      });
    });
  }

  function restoreTimelineScrollAnchor(anchor, onRestored) {
    const finish = () => {
      if (typeof onRestored === "function") onRestored();
    };
    if (!anchor || typeof anchor !== "object") {
      finish();
      return false;
    }
    const currentPath = model && typeof model.fsPath === "string" ? model.fsPath : "";
    if (anchor.fsPath && currentPath && anchor.fsPath !== currentPath) {
      finish();
      return false;
    }

    if (isTimelineMarkerScrollAnchor(anchor)) {
      const markerTarget = findTimelineMarkerForAnchor(anchor);
      if (markerTarget) {
        scrollElementToCapturedOffset(markerTarget, getTimelineCapturedTargetOffset(anchor));
        finish();
        return true;
      }

      const markerFallback = findTimelineRowFallbackForMarkerAnchor(anchor);
      if (markerFallback) {
        restoreTimelineElementToOffset(markerFallback, getTimelineCapturedTargetOffset(anchor));
        finish();
        return true;
      }

      finish();
      return false;
    } else {
      const anchorTurnId = resolveTurnIdForAnchor(anchor);
      if (ensureTurnExpandedForReveal(anchorTurnId, { render: true })) {
        restoreTimelineScrollAnchorAfterLayout(anchor, onRestored);
        return true;
      }
    }

    const target = findTimelineRowForAnchor(anchor);
    if (target) {
      openAntigravityEditRecords(target);
      restoreTimelineElementToOffset(target, getTimelineCapturedTargetOffset(anchor));
      finish();
      return true;
    }

    restoreScroll(0, finish);
    return false;
  }

  function restorePageSearchCloseScrollAnchorAfterLayout(anchor) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        restorePageSearchCloseScrollAnchor(anchor);
      });
    });
  }

  function restorePageSearchCloseScrollAnchor(anchor) {
    if (!anchor || typeof anchor !== "object") return false;
    const currentPath = model && typeof model.fsPath === "string" ? model.fsPath : "";
    if (anchor.fsPath && currentPath && anchor.fsPath !== currentPath) return false;

    const resolved = findPageSearchCloseScrollTarget(anchor);
    if (!resolved || !(resolved.target instanceof HTMLElement)) return false;
    return restoreTimelineElementToOffset(getAntigravityEditPositionElement(resolved.target), resolved.offsetTop);
  }

  function findPageSearchCloseScrollTarget(anchor) {
    if (isTimelineMarkerScrollAnchor(anchor)) {
      const markerTarget = findTimelineMarkerForAnchor(anchor);
      if (markerTarget) {
        return { target: markerTarget, offsetTop: getTimelineCapturedTargetOffset(anchor) };
      }

      const markerFallback = findTimelineRowFallbackForMarkerAnchor(anchor);
      if (markerFallback) {
        return { target: markerFallback, offsetTop: getTimelineCapturedTargetOffset(anchor) };
      }

      return null;
    }

    const cardKey = typeof anchor.cardKey === "string" ? anchor.cardKey : "";
    if (cardKey) {
      const exact = getRenderedTimelineRows().find((row) => row.dataset.cardKey === cardKey);
      if (exact) {
        return { target: exact, offsetTop: getPageSearchExactRowRestoreOffset(anchor, exact) };
      }
    }

    const turnId = normalizeTurnId(anchor.turnId || resolveTurnIdForAnchor(anchor));
    if (turnId && timelineEl instanceof HTMLElement) {
      const runKey = normalizeTurnRunKey(anchor.runKey);
      const runSelector = runKey ? `[data-turn-run-key="${cssEscape(runKey)}"]` : "";
      let collapsedMarker = timelineEl.querySelector(
        `.turnCollapsedSummaryMarker[data-turn-id="${cssEscape(turnId)}"]${runSelector}`,
      );
      if (!(collapsedMarker instanceof HTMLElement) && runKey) {
        collapsedMarker = timelineEl.querySelector(`.turnCollapsedSummaryMarker[data-turn-id="${cssEscape(turnId)}"]`);
      }
      if (collapsedMarker instanceof HTMLElement) {
        const sourceOffsetTop = Number(anchor.sourceOffsetTop);
        return {
          target: collapsedMarker,
          offsetTop: Number.isFinite(sourceOffsetTop) ? sourceOffsetTop : getTimelineCapturedTargetOffset(anchor),
        };
      }
    }

    const fallback = findTimelineRowForAnchor(anchor);
    return fallback ? { target: fallback, offsetTop: anchor.rowOffsetTop } : null;
  }

  function getPageSearchExactRowRestoreOffset(anchor, row) {
    const rowOffsetTop = Number(anchor && anchor.rowOffsetTop);
    const sourceOffsetTop = Number(anchor && anchor.sourceOffsetTop);
    const sourceWithinRowTop = Number(anchor && anchor.sourceWithinRowTop);
    if (
      row instanceof HTMLElement &&
      Number.isFinite(sourceOffsetTop) &&
      Number.isFinite(sourceWithinRowTop) &&
      sourceWithinRowTop > row.getBoundingClientRect().height
    ) {
      return sourceOffsetTop;
    }
    return Number.isFinite(rowOffsetTop) ? rowOffsetTop : sourceOffsetTop;
  }

  function scrollElementToCapturedOffset(element, offsetTop) {
    if (!(element instanceof HTMLElement)) return false;
    const root = getScrollRoot();
    if (!(root instanceof HTMLElement)) {
      element.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
      return true;
    }

    const rootRect = root.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    const desiredOffset = Number(offsetTop);
    if (!Number.isFinite(desiredOffset)) {
      scrollElementIntoRootView(element, { behavior: "auto", block: "start" });
      return true;
    }
    const nextTop = root.scrollTop + elementRect.top - rootRect.top - desiredOffset;
    root.scrollTo({ top: Math.max(0, Math.floor(nextTop)), behavior: "auto" });
    return true;
  }

  function restoreTimelineElementToOffset(element, offsetTop) {
    if (!(element instanceof HTMLElement)) return false;
    if (isUserTimelineElement(element)) suppressStickyUserUntilUserScroll();
    return scrollElementToCapturedOffset(element, offsetTop);
  }

  function getTimelineCapturedTargetOffset(anchor) {
    if (!anchor || typeof anchor !== "object") return undefined;
    const targetOffsetTop = Number(anchor.targetOffsetTop);
    if (Number.isFinite(targetOffsetTop)) return targetOffsetTop;
    const rowOffsetTop = Number(anchor.rowOffsetTop);
    if (Number.isFinite(rowOffsetTop)) return rowOffsetTop;
    const sourceOffsetTop = Number(anchor.sourceOffsetTop);
    return Number.isFinite(sourceOffsetTop) ? sourceOffsetTop : undefined;
  }

  function normalizeTimelineScrollAnchorKind(value) {
    if (value === "turnMarker" || value === "runningTurnAnchor" || value === "row") return value;
    return "";
  }

  function normalizeTimelineTurnBoundary(value) {
    return value === "start" || value === "end" ? value : "";
  }

  function isTimelineMarkerScrollAnchor(anchor) {
    const kind = normalizeTimelineScrollAnchorKind(anchor && anchor.anchorKind);
    return kind === "turnMarker" || kind === "runningTurnAnchor";
  }

  function isRenderedTimelineVisualTarget(element) {
    return element instanceof HTMLElement && element.offsetParent !== null;
  }

  function findTimelineMarkerForAnchor(anchor) {
    if (!isTimelineMarkerScrollAnchor(anchor) || !(timelineEl instanceof HTMLElement)) return null;
    const turnId = normalizeTurnId(anchor && anchor.turnId);
    if (!turnId) return null;
    const kind = normalizeTimelineScrollAnchorKind(anchor.anchorKind);
    const runKey = normalizeTurnRunKey(anchor.runKey);
    const runSelector = runKey ? `[data-turn-run-key="${cssEscape(runKey)}"]` : "";
    if (kind === "runningTurnAnchor") {
      const runningAnchor = timelineEl.querySelector(
        `.runningTurnAnchorRow[data-running-turn-anchor="true"][data-turn-id="${cssEscape(turnId)}"]${runSelector}`,
      );
      return isRenderedTimelineVisualTarget(runningAnchor) ? runningAnchor : null;
    }

    const boundary = normalizeTimelineTurnBoundary(anchor.turnBoundary);
    if (boundary) {
      if (runKey) {
        const exactRunMarker = timelineEl.querySelector(
          `.turnMarker[data-turn-id="${cssEscape(turnId)}"][data-turn-boundary="${cssEscape(boundary)}"]${runSelector}`,
        );
        if (isRenderedTimelineVisualTarget(exactRunMarker)) return exactRunMarker;
      }
      const exactBoundaryMarker = timelineEl.querySelector(
        `.turnMarker[data-turn-id="${cssEscape(turnId)}"][data-turn-boundary="${cssEscape(boundary)}"]`,
      );
      if (isRenderedTimelineVisualTarget(exactBoundaryMarker)) return exactBoundaryMarker;
    }

    const marker = timelineEl.querySelector(`.turnMarker[data-turn-id="${cssEscape(turnId)}"]`);
    return isRenderedTimelineVisualTarget(marker) ? marker : null;
  }

  function findTimelineRowFallbackForMarkerAnchor(anchor) {
    const turnId = normalizeTurnId(anchor && anchor.turnId);
    if (!turnId) return null;
    const turnRows = getRenderedTimelineRows().filter((row) => row instanceof HTMLElement && row.dataset.turnId === turnId);
    if (turnRows.length === 0) return null;
    return getLatestMeaningfulTimelineCard(turnRows) || turnRows[0];
  }

  function findTimelineRowForAnchor(anchor) {
    const rows = getRenderedTimelineRows();
    if (rows.length === 0) return null;

    const cardKey = typeof anchor.cardKey === "string" ? anchor.cardKey : "";
    if (cardKey) {
      const exact = rows.find((row) => row.dataset.cardKey === cardKey) ??
        timelineEl.querySelector(`.antigravityEditRecords .row[data-card-key="${cssEscape(cardKey)}"]`);
      if (exact) return exact;
    }

    const itemIndex = Number(anchor.itemIndex);
    const safeItemIndex = Number.isFinite(itemIndex) ? Math.max(0, Math.floor(itemIndex)) : 0;
    const indexedRows = rows
      .map((row) => ({ row, itemIndex: Number(row.dataset.itemIndex) }))
      .filter((entry) => Number.isFinite(entry.itemIndex))
      .sort((a, b) => a.itemIndex - b.itemIndex);
    return (
      indexedRows.find((entry) => entry.itemIndex > safeItemIndex)?.row ??
      [...indexedRows].reverse().find((entry) => entry.itemIndex < safeItemIndex)?.row ??
      rows[0]
    );
  }

  function getFirstRenderedMessageIndex() {
    if (!model || !Array.isArray(model.items)) return null;
    for (const item of model.items) {
      if (!canRenderMessage(item)) continue;
      if (typeof item.messageIndex !== "number" || !Number.isFinite(item.messageIndex)) continue;
      return Math.max(0, Math.floor(item.messageIndex));
    }
    return null;
  }

  function readMessageAnchorIndex(node) {
    if (!(node instanceof HTMLElement)) return null;
    const match = /^msg-(\d+)$/u.exec(node.id);
    if (!match) return null;
    const index = Number(match[1]);
    return Number.isFinite(index) ? Math.max(0, Math.floor(index)) : null;
  }

  function findPreviousRenderedMessageElement(messageIndex) {
    const safeIndex = Math.max(0, Math.floor(Number(messageIndex) || 0));
    let bestElement = null;
    let bestIndex = Number.NEGATIVE_INFINITY;
    for (const node of document.querySelectorAll("[id^='msg-']")) {
      if (!(node instanceof HTMLElement)) continue;
      const index = readMessageAnchorIndex(node);
      if (typeof index !== "number" || index >= safeIndex) continue;
      if (index > bestIndex) {
        bestIndex = index;
        bestElement = node;
      }
    }
    return bestElement;
  }

  function isFirstRenderedMessageIndex(messageIndex) {
    const firstIndex = getFirstRenderedMessageIndex();
    return typeof firstIndex === "number" && firstIndex === Math.max(0, Math.floor(Number(messageIndex) || 0));
  }

  function trimChatOpenPositions(positions) {
    const entries = Object.entries(positions)
      .filter(([, value]) => value && typeof value === "object" && typeof value.messageIndex === "number")
      .sort((a, b) => Number(b[1].updatedAt || 0) - Number(a[1].updatedAt || 0));
    for (const [key] of entries.slice(100)) {
      delete positions[key];
    }
  }

  function scheduleToolbarCompactMode() {
    if (!(toolbarEl instanceof HTMLElement)) return;
    if (
      visibleLayoutResumePending ||
      !hostViewVisible ||
      document.visibilityState === "hidden" ||
      toolbarEl.clientWidth <= 0
    ) {
      return;
    }
    if (toolbarCompactFrame) cancelAnimationFrame(toolbarCompactFrame);
    toolbarCompactFrame = requestAnimationFrame(() => {
      toolbarCompactFrame = 0;
      updateToolbarCompactMode();
    });
  }

  function updateToolbarCompactMode() {
    if (!(toolbarEl instanceof HTMLElement)) return;
    if (
      visibleLayoutResumePending ||
      !hostViewVisible ||
      document.visibilityState === "hidden" ||
      toolbarEl.clientWidth <= 0
    ) {
      return;
    }
    const layoutKey = buildToolbarCompactLayoutKey();
    if (layoutKey && layoutKey === lastToolbarCompactLayoutKey) return;
    toolbarEl.classList.remove("toolbarCompact");
    const needsCompact = toolbarEl.scrollWidth > toolbarEl.clientWidth + 1;
    toolbarEl.classList.toggle("toolbarCompact", needsCompact);
    lastToolbarCompactLayoutKey = layoutKey;
    const toolbarHeight = toolbarEl.offsetHeight;
    if (toolbarHeight > 0) {
      document.documentElement.style.setProperty("--chv-toolbar-height", `${toolbarHeight}px`);
    }
    updateTimeGuide({ afterPaint: true });
    scheduleStickyUserOverlayUpdate();
  }

  function buildToolbarCompactLayoutKey() {
    if (!(toolbarEl instanceof HTMLElement)) return "";
    try {
      const style = window.getComputedStyle(toolbarEl);
      return JSON.stringify({
        version: 1,
        width: toolbarEl.clientWidth,
        devicePixelRatio: Number(window.devicePixelRatio) || 1,
        font: style.font,
        letterSpacing: style.letterSpacing,
        content: toolbarEl.innerHTML,
      });
    } catch (_error) {
      // Layout-key failures safely fall back to measuring the toolbar.
      return "";
    }
  }

  function pauseVisibleLayoutWork() {
    hideTurnQuotaTooltip();
    visibleLayoutResumePending = true;
    if (visibleLayoutReturnPending) retainStableVisibleLayoutWidth();
    if (visibleLayoutResumeFrame) {
      cancelAnimationFrame(visibleLayoutResumeFrame);
      visibleLayoutResumeFrame = 0;
    }
    if (toolbarCompactFrame) {
      cancelAnimationFrame(toolbarCompactFrame);
      toolbarCompactFrame = 0;
    }
    cancelDeferredRenderSchedule();
    debugVisibleLayout("pause");
    vscode.postMessage({ type: "viewLayoutSuspended", revision: hostViewStateRevision });
  }

  function scheduleVisibleLayoutResume() {
    if (!hostViewVisible || document.visibilityState === "hidden") return;
    if (completeVisibleLayoutResumeIfExact()) return;
    if (visibleLayoutResumeFrame) return;
    visibleLayoutResumePending = true;
    activateVisibleLayoutAtomicMaskIfNeeded();
    debugVisibleLayout("resumeScheduled");
    let previousSignature = "";
    let stableFrameCount = 0;
    let observedFrameCount = 0;
    const waitForStableLayout = () => {
      visibleLayoutResumeFrame = 0;
      if (!hostViewVisible || document.visibilityState === "hidden") return;
      const signature = getVisibleLayoutSignature();
      const returnWidthIsPlausible = isVisibleLayoutReturnWidthPlausible();
      if (!returnWidthIsPlausible) activateVisibleLayoutAtomicMask();
      observedFrameCount += 1;
      const signatureChanged = signature !== previousSignature;
      if (signature && !signatureChanged) stableFrameCount += 1;
      else {
        previousSignature = signature;
        stableFrameCount = 0;
      }
      const shouldComplete =
        (signature && returnWidthIsPlausible && stableFrameCount >= VISIBLE_LAYOUT_STABLE_FRAME_COUNT) ||
        observedFrameCount >= VISIBLE_LAYOUT_MAX_FRAME_COUNT;
      if (observedFrameCount === 1 || signatureChanged || shouldComplete) {
        debugVisibleLayout("resumeFrame", {
          observedFrameCount,
          stableFrameCount,
          returnWidthIsPlausible,
          fallback: observedFrameCount >= VISIBLE_LAYOUT_MAX_FRAME_COUNT,
        });
      }
      if (shouldComplete) {
        completeVisibleLayoutResume();
        return;
      }
      visibleLayoutResumeFrame = requestAnimationFrame(waitForStableLayout);
    };
    visibleLayoutResumeFrame = requestAnimationFrame(waitForStableLayout);
  }

  function getVisibleLayoutSignature() {
    const viewportWidth = Math.max(0, Math.round(Number(window.innerWidth) || 0));
    const viewportHeight = Math.max(0, Math.round(Number(window.innerHeight) || 0));
    const toolbarWidth = toolbarEl instanceof HTMLElement ? toolbarEl.clientWidth : 0;
    const scrollRootWidth = scrollRootEl instanceof HTMLElement ? scrollRootEl.clientWidth : 0;
    if (viewportWidth <= 0 || viewportHeight <= 0 || toolbarWidth <= 0 || scrollRootWidth <= 0) return "";
    return [viewportWidth, viewportHeight, toolbarWidth, scrollRootWidth].join("x");
  }

  function completeVisibleLayoutResume() {
    visibleLayoutResumeFrame = 0;
    if (!hostViewVisible || document.visibilityState === "hidden") return;
    const viewportChanged = hasStableVisibleViewportChanged();
    debugVisibleLayout("resumeCompleting", { viewportChanged });
    releaseStableVisibleLayoutWidth();
    visibleLayoutReturnPending = false;
    visibleLayoutResumePending = false;
    if (viewportChanged) handleVisibleLayoutResize();
    else scheduleToolbarCompactMode();
    releaseVisibleLayoutAtomicMask();
    resumeDeferredRenderWork();
    syncRunningTurnElapsedTimer();
    debugVisibleLayout("resumeComplete");
    vscode.postMessage({ type: "viewLayoutReady", revision: hostViewStateRevision });
  }

  function isVisibleLayoutReturnWidthPlausible() {
    if (!visibleLayoutReturnPending || lastStableVisibleLayoutWidth <= 0) return true;
    const viewportWidth = Math.max(0, Math.round(Number(window.innerWidth) || 0));
    const toleratedDrop = Math.max(96, Math.round(lastStableVisibleLayoutWidth * 0.2));
    return viewportWidth >= Math.max(1, lastStableVisibleLayoutWidth - toleratedDrop);
  }

  function handleVisibleLayoutViewportResize() {
    hideTurnQuotaTooltip();
    debugVisibleLayout("resize");
    if (!hostViewVisible || document.visibilityState === "hidden") {
      pauseVisibleLayoutWork();
      return;
    }
    if (completeVisibleLayoutResumeIfExact()) return;
    activateVisibleLayoutAtomicMaskIfNeeded();
    if (!visibleLayoutResumePending) pauseVisibleLayoutWork();
    scheduleVisibleLayoutResume();
  }

  function handleVisibleLayoutResize() {
    if (visibleLayoutResumePending || !hostViewVisible || document.visibilityState === "hidden") return;
    const viewportWidth = Math.max(0, Math.round(Number(window.innerWidth) || 0));
    const viewportHeight = Math.max(0, Math.round(Number(window.innerHeight) || 0));
    if (viewportWidth > 0) lastStableVisibleLayoutWidth = viewportWidth;
    if (viewportHeight > 0) lastStableVisibleLayoutHeight = viewportHeight;
    applyPageSearchPanelWidth();
    scheduleToolbarCompactMode();
    schedulePatchLayoutSync();
    updateTimeGuide({ afterPaint: true });
    scheduleStickyUserOverlayUpdate({ rebuildRows: true });
    scheduleRunningTurnFallbackUpdate();
    scheduleBranchTreeRelayout();
    applyAgentRunsOverlayWidth();
    scheduleAgentRunsTreeRelayout();
    applyMermaidPaneWidth();
    scheduleMermaidInlineOverflowUpdate();
  }

  function hasStableVisibleViewportChanged() {
    return !matchesLastStableVisibleViewport();
  }

  function matchesLastStableVisibleViewport() {
    const viewportWidth = Math.max(0, Math.round(Number(window.innerWidth) || 0));
    const viewportHeight = Math.max(0, Math.round(Number(window.innerHeight) || 0));
    return (
      lastStableVisibleLayoutWidth > 0 &&
      lastStableVisibleLayoutHeight > 0 &&
      viewportWidth === lastStableVisibleLayoutWidth &&
      viewportHeight === lastStableVisibleLayoutHeight
    );
  }

  function completeVisibleLayoutResumeIfExact() {
    if (!visibleLayoutReturnPending || !matchesLastStableVisibleViewport()) return false;
    if (visibleLayoutResumeFrame) {
      cancelAnimationFrame(visibleLayoutResumeFrame);
      visibleLayoutResumeFrame = 0;
    }
    debugVisibleLayout("resumeExactViewport");
    completeVisibleLayoutResume();
    return true;
  }

  function retainStableVisibleLayoutWidth() {
    if (!(document.body instanceof HTMLElement) || lastStableVisibleLayoutWidth <= 0) return;
    const retainedWidth = Math.min(100000, Math.max(1, Math.round(lastStableVisibleLayoutWidth)));
    document.documentElement.style.setProperty("--chv-retained-layout-width", `${retainedWidth}px`);
    document.body.classList.add("viewLayoutWidthRetained");
  }

  function releaseStableVisibleLayoutWidth() {
    document.body.classList.remove("viewLayoutWidthRetained");
    document.documentElement.style.removeProperty("--chv-retained-layout-width");
  }

  function activateVisibleLayoutAtomicMask() {
    if (
      !(document.body instanceof HTMLElement) ||
      document.body.classList.contains("viewLayoutAtomicMask")
    ) {
      return;
    }
    document.body.classList.add("viewLayoutAtomicMask");
    const compositorOpacity = window.getComputedStyle(document.body, "::after").opacity;
    debugVisibleLayout("maskActivated", { compositorOpacity });
  }

  function activateVisibleLayoutAtomicMaskIfNeeded() {
    if (visibleLayoutReturnPending && !isVisibleLayoutReturnWidthPlausible()) {
      activateVisibleLayoutAtomicMask();
    }
  }

  function releaseVisibleLayoutAtomicMask() {
    if (
      !(document.body instanceof HTMLElement) ||
      !document.body.classList.contains("viewLayoutAtomicMask")
    ) {
      return;
    }
    document.body.classList.remove("viewLayoutAtomicMask");
    debugVisibleLayout("maskReleased");
  }

  function normalizePageSearchPanelWidth(value) {
    const width = Number(value);
    if (!Number.isFinite(width) || width <= 0) return null;
    const availableWidth = Math.max(1, window.innerWidth - PAGE_SEARCH_HORIZONTAL_MARGIN);
    const minimumWidth = Math.min(MIN_PAGE_SEARCH_WIDTH, availableWidth);
    return Math.max(minimumWidth, Math.min(Math.round(width), availableWidth));
  }

  function applyPageSearchPanelWidth() {
    if (!(pageSearchBarEl instanceof HTMLElement)) return;
    const preferredWidth = Number(pageSearchPanelWidth);
    if (!Number.isFinite(preferredWidth) || preferredWidth <= 0) {
      pageSearchBarEl.style.removeProperty("--chv-page-search-width");
      return;
    }
    pageSearchBarEl.style.setProperty(
      "--chv-page-search-width",
      `${Math.max(MIN_PAGE_SEARCH_WIDTH, Math.round(preferredWidth))}px`,
    );
  }

  function persistPageSearchPanelWidth() {
    if (typeof vscode.setState !== "function") return;
    webviewState = {
      ...(webviewState && typeof webviewState === "object" ? webviewState : {}),
      pageSearchPanelWidth,
    };
    vscode.setState(webviewState);
  }

  function persistRestoreState(options = {}) {
    if (typeof vscode.setState !== "function") return;
    if (!model || typeof model.fsPath !== "string" || !model.fsPath) return;
    const previousRestore =
      webviewState && webviewState.restore && typeof webviewState.restore === "object" ? webviewState.restore : {};
    const revealMessageIndex =
      typeof options.revealMessageIndex === "number" && Number.isFinite(options.revealMessageIndex)
        ? Math.max(0, Math.floor(options.revealMessageIndex))
        : options.preserveReveal === true &&
            typeof previousRestore.revealMessageIndex === "number" &&
            Number.isFinite(previousRestore.revealMessageIndex)
          ? Math.max(0, Math.floor(previousRestore.revealMessageIndex))
          : options.preserveReveal !== true && typeof selectedMessageIndex === "number" && Number.isFinite(selectedMessageIndex)
          ? Math.max(0, Math.floor(selectedMessageIndex))
          : undefined;
    const revealTarget = normalizeRevealTarget(options.revealTarget) || (
      options.preserveReveal === true ? normalizeRevealTarget(previousRestore.revealTarget) : null
    );
    const topMessageIndex = findTopVisibleMessageIndex();
    const restore = {
      version: 1,
      kind: panelKind === "reusable" ? "reusable" : panelKind === "branch" ? "branch" : "session",
      tabMode,
      fsPath: model.fsPath,
      ...(typeof model.identityKey === "string" ? { identityKey: model.identityKey } : {}),
      autoRefreshMode: normalizeAutoRefreshMode(autoRefreshMode),
      detailMode: showDetails ? "full" : "summary",
      pathMode: getEffectivePathMode(),
      scrollY: getScrollTop(),
      ...(typeof topMessageIndex === "number" ? { topMessageIndex } : {}),
      ...(revealMessageIndex !== undefined ? { revealMessageIndex } : {}),
      ...(revealTarget ? { revealTarget } : {}),
    };
    webviewState = {
      ...(webviewState && typeof webviewState === "object" ? webviewState : {}),
      restore,
      claudeProgressExpanded: [...expandedClaudeProgressIds].slice(-1000),
      claudeVoiceCallSessionKey,
      claudeVoiceCallExpanded: [...expandedClaudeVoiceCallIds].slice(-1000),
      antigravityProgressSessionKey,
      antigravityProgressExpanded: [...expandedAntigravityProgressIds].slice(-1000),
      antigravityEditRecordsExpanded: [...expandedAntigravityEditRecords].slice(-1000),
    };
    vscode.setState(webviewState);
  }

  function isPageSearchOpen() {
    return pageSearchBarEl instanceof HTMLElement && !pageSearchBarEl.hidden;
  }

  function normalizeAutoRefreshMode(value) {
    return value === "preserve" || value === "follow" ? value : "off";
  }

  function normalizePathMode(value) {
    return value === "relocated" ? "relocated" : "recorded";
  }

  function getEffectivePathMode() {
    return pathModeEnabled && pathMode === "relocated" ? "relocated" : "recorded";
  }

  function cycleAutoRefreshMode(mode) {
    if (mode === "off") return "preserve";
    if (mode === "preserve") return "follow";
    return "off";
  }

  function getAutoRefreshTooltip(mode) {
    if (mode === "follow") {
      return getSafeUiText(
        i18n.autoRefreshFollowTooltip,
        localization.defaults.autoRefreshFollowTooltip,
      );
    }
    if (mode === "off") {
      return getSafeUiText(i18n.autoRefreshOffTooltip, localization.defaults.autoRefreshOffTooltip);
    }
    return getSafeUiText(
      i18n.autoRefreshPreserveTooltip,
      localization.defaults.autoRefreshPreserveTooltip,
    );
  }

  function getAutoRefreshToast(mode) {
    if (mode === "follow") {
      return getSafeUiText(
        i18n.autoRefreshFollowToast,
        localization.defaults.autoRefreshFollowToast,
      );
    }
    if (mode === "off") {
      return getSafeUiText(i18n.autoRefreshOffToast, localization.defaults.autoRefreshOffToast);
    }
    return getSafeUiText(
      i18n.autoRefreshPreserveToast,
      localization.defaults.autoRefreshPreserveToast,
    );
  }

  function isTextInputElement(element) {
    return (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLElement && element.isContentEditable)
    );
  }

  function togglePageSearch() {
    if (isPageSearchOpen()) {
      closePageSearch();
      return;
    }
    openPageSearch();
  }

  function clearAllPageSearchTemporaryExpansions() {
    const changed =
      pageSearchTemporaryTurnExpansionActive ||
      pageSearchTemporaryPatchGroupExpansionActive ||
      pageSearchTemporaryAttachmentExpansionActive ||
      pageSearchTemporaryAttachmentDetailKeys.size > 0;
    pageSearchTemporaryTurnExpansionActive = false;
    pageSearchTemporaryPatchGroupExpansionActive = false;
    pageSearchTemporaryAttachmentExpansionActive = false;
    pageSearchTemporaryAttachmentDetailKeys = new Set();
    pageSearchSuppressedTemporaryAttachmentDetailKeys = new Set();
    return changed;
  }

  function resetSessionScopedUiState() {
    cancelRenderAfterCurrent();
    pendingQuestion = null;
    stopQuestionExpiryTimer();
    resetPageSearchState();
    if (imagePreview || isImagePreviewOpen()) closeImagePreview();
    resetImageDataCache();
    resetPatchEntryDetailsCache();
    resetStickyUserSuppression();
    temporaryPerformanceMode = null;
    pendingDetailScrollAnchor = null;
    expandedClaudeProgressIds = new Set();
    expandedClaudeVoiceCallIds = new Set();
    claudeVoiceCallSessionKey = "";
    expandedAntigravityProgressIds = new Set();
    expandedAntigravityEditRecords = new Set();
    expandedAntigravityTurnFiles = new Set();
    expandedAntigravityDiffs = new Set();
    antigravityProgressSessionKey = "";
    expandedStickyUserKeys = new Set();
    collapsedTurnIds = new Set();
    clearAllPageSearchTemporaryExpansions();
    expandedPatchGroupFileLists = new Set();
    expandedAttachmentDetails = new Set();
    expandedProtocolContextKeys = new Set();
  }

  function resetPatchEntryDetailsCache() {
    patchEntrySummaryById.clear();
    patchEntryDetailsById.clear();
    patchEntryDetailsLoading.clear();
    patchEntryDetailsFailed.clear();
  }

  function resetPageSearchState() {
    cancelRenderAfterCurrent();
    cancelPageSearchRefresh();
    cancelPageSearchResize();
    if (pageSearchBarEl instanceof HTMLElement) pageSearchBarEl.hidden = true;
    document.body.classList.remove("pageSearchOpen");
    if (pageSearchInputEl instanceof HTMLInputElement) pageSearchInputEl.value = "";
    pageSearchShowingSuggestions = false;
    pendingPageSearchSeed = null;
    pendingPageSearchRefreshOptions = null;
    activePageSearchSuggestionIndex = -1;
    suppressNextPageSearchFocusSuggestions = false;
    pageSearchCaseSensitive = false;
    pageSearchErrorText = "";
    lastCommittedPageSearchHistory = null;
    pageSearchSelectedRoles = new Set();
    clearAllPageSearchTemporaryExpansions();
    clearPageSearchHighlights();
    renderPageSearchResults();
    renderPageSearchSuggestions();
    renderPageSearchRoleFilters([]);
    updatePageSearchStatus();
    scheduleRunningTurnFallbackUpdate();
  }

  function cancelPageSearchResize() {
    const resizeState = pageSearchResizeState;
    pageSearchResizeState = null;
    document.body.classList.remove("pageSearchResizing");
    if (
      resizeState &&
      pageSearchResizeHandleEl instanceof HTMLElement &&
      pageSearchResizeHandleEl.hasPointerCapture(resizeState.pointerId)
    ) {
      pageSearchResizeHandleEl.releasePointerCapture(resizeState.pointerId);
    }
  }

  function openPageSearch() {
    followNavigationRevision += 1;
    hideTurnQuotaTooltip();
    if (isMermaidPaneOpen()) closeMermaidPane({ restoreFocus: false });
    if (branchOverlayOpen) closeBranchOverlay({ restoreFocus: false, restorePageSearch: false });
    if (agentRunsOverlayOpen) closeAgentRunsOverlay({ restoreFocus: false });
    if (!(pageSearchBarEl instanceof HTMLElement) || !(pageSearchInputEl instanceof HTMLInputElement)) return;
    applyPageSearchPanelWidth();
    pageSearchBarEl.hidden = false;
    document.body.classList.add("pageSearchOpen");
    updateToolbarCompactMode();
    const usedPendingSeed = !pageSearchInputEl.value && applyPendingPageSearchSeedOnOpen();
    if (!usedPendingSeed) {
      const selectedText = window.getSelection ? String(window.getSelection() || "").trim() : "";
      if (!pageSearchInputEl.value && selectedText && !/\s*\n\s*/u.test(selectedText)) {
        pageSearchInputEl.value = selectedText;
      }
      if (pageSearchInputEl.value) refreshPageSearchResults({ preserveIndex: true, reveal: false, expandThinking: true });
      else {
        renderPageSearchResults();
        updatePageSearchStatus();
      }
    }
    suppressNextPageSearchFocusSuggestions = true;
    pageSearchInputEl.focus();
    pageSearchInputEl.select();
    scheduleRunningTurnFallbackUpdate();
  }

  function closePageSearch() {
    if (!(pageSearchBarEl instanceof HTMLElement)) return;
    const closeScrollAnchor = capturePageSearchCloseScrollAnchor();
    pageSearchBarEl.hidden = true;
    document.body.classList.remove("pageSearchOpen");
    cancelPageSearchRefresh();
    cancelPageSearchResize();
    hidePageSearchSuggestions();
    suppressNextPageSearchFocusSuggestions = false;
    pendingPageSearchRefreshOptions = null;
    pageSearchCaseSensitive = false;
    pageSearchSelectedRoles = new Set();
    pageSearchErrorText = "";
    lastCommittedPageSearchHistory = null;
    const hadTemporaryExpansion = setPageSearchTemporaryExpansions(false, { render: false });
    clearPageSearchHighlights();
    renderPageSearchResults();
    renderPageSearchRoleFilters();
    updatePageSearchStatus();
    scheduleRunningTurnFallbackUpdate();
    if (hadTemporaryExpansion) render();
    restorePageSearchCloseScrollAnchorAfterLayout(closeScrollAnchor);
  }

  function schedulePageSearchRefresh(options = {}) {
    const query = getCurrentPageSearchQuery();
    if (!query) {
      cancelPageSearchRefresh();
      pageSearchErrorText = "";
      pendingPageSearchRefreshOptions = null;
      const resetScrollAnchor = capturePageSearchCloseScrollAnchor();
      if (resetPageSearchTemporaryExpansionsWithScrollAnchor(resetScrollAnchor)) return;
      renderPageSearchResults();
      updatePageSearchStatus();
      return;
    }
    if (pageSearchRefreshTimer) window.clearTimeout(pageSearchRefreshTimer);
    pageSearchRefreshTimer = window.setTimeout(() => {
      pageSearchRefreshTimer = 0;
      refreshPageSearchResults(options);
    }, PAGE_SEARCH_REFRESH_DEBOUNCE_MS);
  }

  function flushPageSearchRefresh(options = {}) {
    if (!pageSearchRefreshTimer) return false;
    window.clearTimeout(pageSearchRefreshTimer);
    pageSearchRefreshTimer = 0;
    refreshPageSearchResults(options);
    return true;
  }

  function normalizePageSearchRefreshOptions(options = {}) {
    const source = options && typeof options === "object" ? options : {};
    const preferredMessageIndex =
      typeof source.preferredMessageIndex === "number" && Number.isFinite(source.preferredMessageIndex)
        ? Math.max(0, Math.floor(source.preferredMessageIndex))
        : undefined;
    const preferredResultIndex =
      typeof source.preferredResultIndex === "number" && Number.isFinite(source.preferredResultIndex)
        ? Math.max(0, Math.floor(source.preferredResultIndex))
        : undefined;
    const navigationDelta =
      typeof source.navigationDelta === "number" && Number.isFinite(source.navigationDelta)
        ? Math.trunc(source.navigationDelta)
        : 0;
    const contentRevision =
      typeof source.contentRevision === "number" && Number.isFinite(source.contentRevision)
        ? Math.max(0, Math.floor(source.contentRevision))
        : undefined;
    const anchor = normalizePageSearchResultAnchor(source.anchor || source.preferredAnchor);
    return {
      preserveIndex: source.preserveIndex === true,
      reveal: source.reveal !== false,
      expandThinking: source.expandThinking === true,
      keepSuggestions: source.keepSuggestions === true,
      fallbackToNearest: source.fallbackToNearest === true,
      focusResult: source.focusResult === true,
      ...(typeof preferredMessageIndex === "number" ? { preferredMessageIndex } : {}),
      ...(typeof preferredResultIndex === "number" ? { preferredResultIndex } : {}),
      ...(navigationDelta !== 0 ? { navigationDelta } : {}),
      ...(typeof source.queryInput === "string" ? { queryInput: source.queryInput } : {}),
      ...(typeof source.caseSensitive === "boolean" ? { caseSensitive: source.caseSensitive } : {}),
      ...(typeof source.roleFilterKey === "string" ? { roleFilterKey: source.roleFilterKey } : {}),
      ...(typeof contentRevision === "number" ? { contentRevision } : {}),
      ...(anchor ? { anchor } : {}),
      ...(normalizeSourceProgressId(source.preferredProgressId) ? { preferredProgressId: source.preferredProgressId } : {}),
      ...(normalizeClaudeQueuedInputId(source.preferredInputId) ? { preferredInputId: source.preferredInputId } : {}),
    };
  }

  function normalizePageSearchResultAnchor(value) {
    if (!value || typeof value !== "object") return null;
    const messageIndex =
      typeof value.messageIndex === "number" && Number.isFinite(value.messageIndex)
        ? Math.max(0, Math.floor(value.messageIndex))
        : undefined;
    const ordinalWithinAnchor =
      typeof value.ordinalWithinAnchor === "number" && Number.isFinite(value.ordinalWithinAnchor)
        ? Math.max(0, Math.floor(value.ordinalWithinAnchor))
        : undefined;
    const sourceOffset =
      typeof value.sourceOffset === "number" && Number.isFinite(value.sourceOffset)
        ? Math.max(0, Math.floor(value.sourceOffset))
        : undefined;
    const anchor = {
      ...(typeof messageIndex === "number" ? { messageIndex } : {}),
      ...(typeof ordinalWithinAnchor === "number" ? { ordinalWithinAnchor } : {}),
      ...(typeof sourceOffset === "number" ? { sourceOffset } : {}),
    };
    for (const key of ["role", "turnId", "turnBoundary", "runKey", "textDigest", "mermaidKey"]) {
      if (typeof value[key] === "string" && value[key].trim()) anchor[key] = value[key].trim().slice(0, 256);
    }
    return Object.keys(anchor).length > 0 ? anchor : null;
  }

  function withPageSearchRefreshSnapshot(options, query) {
    const refreshOptions = normalizePageSearchRefreshOptions(options);
    return {
      ...refreshOptions,
      queryInput: String(query || ""),
      caseSensitive: pageSearchCaseSensitive === true,
      roleFilterKey: getPageSearchRoleFilterKey(),
      contentRevision: pageSearchContentRevision,
    };
  }

  function bumpPageSearchContentRevision() {
    pageSearchContentRevision += 1;
    return pageSearchContentRevision;
  }

  function bumpPageSearchContentRevisionAndQueueRefresh(options = {}) {
    const previousRevision = pageSearchContentRevision;
    const currentRevision = bumpPageSearchContentRevision();
    queuePageSearchContentMutationRefresh(previousRevision, options);
    return currentRevision;
  }

  function withPageSearchContentMutation(mutate, options = {}) {
    const previousRevision = beginPageSearchContentMutation();
    let changed = false;
    try {
      changed = mutate();
    } catch (error) {
      cancelPageSearchContentMutation(previousRevision);
      throw error;
    }
    if (!changed) {
      cancelPageSearchContentMutation(previousRevision);
      return changed;
    }
    dispatchPageSearchContentMutationRefresh(previousRevision, options);
    return changed;
  }

  function beginPageSearchContentMutation() {
    const previousRevision = pageSearchContentRevision;
    bumpPageSearchContentRevision();
    return previousRevision;
  }

  function cancelPageSearchContentMutation(previousRevision) {
    pageSearchContentRevision = previousRevision;
  }

  function dispatchPageSearchContentMutationRefresh(previousRevision, options = {}) {
    const refreshOptions = options.refreshOptions || buildActivePageSearchRefreshOptions({ preserveIndex: true, reveal: false });
    if (typeof options.refreshDelayMs === "number" && Number.isFinite(options.refreshDelayMs)) {
      queueDelayedPageSearchContentMutationRefresh(previousRevision, refreshOptions, options.refreshDelayMs);
      return;
    }
    if (options.refreshImmediately === true) {
      pendingPageSearchRefreshOptions = null;
      refreshPageSearchAfterContentMutation(previousRevision, refreshOptions);
    } else {
      queuePageSearchContentMutationRefresh(previousRevision, refreshOptions);
    }
  }

  function queueDelayedPageSearchContentMutationRefresh(previousRevision, options = {}, delayMs = 0) {
    if (!isPageSearchOpen()) return;
    const refreshOptions = buildPageSearchContentMutationRefreshOptions(previousRevision, options);
    if (deferredPageSearchRefreshTimer) window.clearTimeout(deferredPageSearchRefreshTimer);
    deferredPageSearchRefreshTimer = window.setTimeout(() => {
      deferredPageSearchRefreshTimer = 0;
      if (!isPageSearchOpen()) return;
      refreshPageSearchResults(refreshOptions);
    }, Math.max(0, Math.floor(delayMs)));
  }

  function buildActivePageSearchRefreshOptions(base = {}) {
    const activeResult = Array.isArray(pageSearchResults) ? pageSearchResults[activePageSearchResultIndex] : null;
    const anchor = activeResult && activeResult.anchor ? activeResult.anchor : null;
    return {
      ...base,
      ...(anchor ? { anchor } : {}),
      ...(activeResult && typeof activeResult.messageIndex === "number"
        ? { preferredMessageIndex: activeResult.messageIndex }
        : {}),
    };
  }

  function getCurrentPageSearchQuery() {
    return pageSearchInputEl instanceof HTMLInputElement ? pageSearchInputEl.value.trim() : "";
  }

  function buildPageSearchContentMutationRefreshOptions(previousRevision, options = {}) {
    const refreshOptions = normalizePageSearchRefreshOptions({
      preserveIndex: true,
      reveal: false,
      fallbackToNearest: true,
      ...buildActivePageSearchRefreshOptions(),
      ...options,
    });
    return {
      ...withPageSearchRefreshSnapshot(refreshOptions, getCurrentPageSearchQuery()),
      contentRevision: previousRevision,
    };
  }

  function queuePageSearchContentMutationRefresh(previousRevision, options = {}) {
    if (!isPageSearchOpen()) return;
    pendingPageSearchRefreshOptions = buildPageSearchContentMutationRefreshOptions(previousRevision, options);
  }

  function refreshPageSearchAfterContentMutation(previousRevision, options = {}) {
    if (!isPageSearchOpen()) return;
    refreshPageSearchResults(buildPageSearchContentMutationRefreshOptions(previousRevision, options));
  }

  function getPageSearchRoleFilterKey() {
    return Array.from(pageSearchSelectedRoles).sort().join("|");
  }

  function consumePendingPageSearchRefreshOptions() {
    const options = pendingPageSearchRefreshOptions || { preserveIndex: true, reveal: false };
    pendingPageSearchRefreshOptions = null;
    return options;
  }

  function cancelPageSearchRefresh() {
    if (pageSearchRefreshTimer) {
      window.clearTimeout(pageSearchRefreshTimer);
      pageSearchRefreshTimer = 0;
    }
    // Keep teardown symmetric with resetDeferredRenderWork(), which also clears this timer,
    // so a pending deferred-render refresh never fires against a closed/reset page search.
    if (deferredPageSearchRefreshTimer) {
      window.clearTimeout(deferredPageSearchRefreshTimer);
      deferredPageSearchRefreshTimer = 0;
    }
  }

  function setPageSearchTemporaryTurnExpansion(active, options = {}) {
    if (!isTurnTimelineEnabled()) {
      if (!pageSearchTemporaryTurnExpansionActive) return false;
      pageSearchTemporaryTurnExpansionActive = false;
      if (options.render === true) render();
      return true;
    }
    const nextActive = !!active && collapsedTurnIds.size > 0;
    if (pageSearchTemporaryTurnExpansionActive === nextActive) return false;
    pageSearchTemporaryTurnExpansionActive = nextActive;
    if (options.render === true) render();
    return true;
  }

  function setPageSearchTemporaryPatchGroupExpansion(active, options = {}) {
    const nextActive = !!active && hasPatchGroupsForPageSearchExpansion();
    if (pageSearchTemporaryPatchGroupExpansionActive === nextActive) return false;
    pageSearchTemporaryPatchGroupExpansionActive = nextActive;
    if (options.render === true) render();
    return true;
  }

  function setPageSearchTemporaryAttachmentExpansion(active, options = {}) {
    const nextKeys = active ? collectAttachmentDetailKeysForPageSearchExpansion() : new Set();
    const nextActive = !!active && nextKeys.size > 0;
    const keysChanged = !areStringSetsEqual(pageSearchTemporaryAttachmentDetailKeys, nextKeys);
    if (pageSearchTemporaryAttachmentExpansionActive === nextActive && !keysChanged) return false;
    pageSearchTemporaryAttachmentExpansionActive = nextActive;
    pageSearchTemporaryAttachmentDetailKeys = nextActive ? nextKeys : new Set();
    if (options.render === true) render();
    return true;
  }

  function setPageSearchTemporaryExpansions(active, options = {}) {
    if (!active) {
      const changed = clearAllPageSearchTemporaryExpansions();
      if (changed && options.render === true) render();
      return changed;
    }
    const changedTurn = setPageSearchTemporaryTurnExpansion(active, { render: false });
    const changedPatch = setPageSearchTemporaryPatchGroupExpansion(active, { render: false });
    const changedAttachment = setPageSearchTemporaryAttachmentExpansion(active, { render: false });
    const changed = changedTurn || changedPatch || changedAttachment;
    if (changed && options.render === true) render();
    return changed;
  }

  function setPageSearchTemporaryExpansionsWithScrollAnchor(active, scrollAnchor, options = {}) {
    const changed = withPageSearchContentMutation(
      () => setPageSearchTemporaryExpansions(active, { render: false }),
      { refreshOptions: normalizePageSearchRefreshOptions(options.refreshOptions) },
    );
    if (!changed) return false;
    const restore = () => {
      if (options.restoreScroll !== false && scrollAnchor) {
        restorePageSearchCloseScrollAnchorAfterLayout(scrollAnchor);
      }
    };
    renderOrRequestAfterCurrent(restore);
    return true;
  }

  function resetPageSearchTemporaryExpansionsWithScrollAnchor(scrollAnchor) {
    return setPageSearchTemporaryExpansionsWithScrollAnchor(false, scrollAnchor, {
      refreshOptions: { preserveIndex: true, reveal: false },
      restoreScroll: true,
    });
  }

  function hasPatchGroupsForPageSearchExpansion() {
    if (model?.meta?.historySource === "antigravity" && model.antigravityTurnFileChanges?.length) return true;
    const items = model && Array.isArray(model.items) ? model.items : [];
    return items.some(
      (item) => item && item.type === "patchGroup" && Array.isArray(item.entries) && item.entries.length > 0,
    );
  }

  function collectAttachmentDetailKeysForPageSearchExpansion() {
    const keys = new Set();
    const addKey = (value) => {
      const key = normalizeAttachmentDetailKey(value);
      if (key && !pageSearchSuppressedTemporaryAttachmentDetailKeys.has(key)) keys.add(key);
    };
    const items = model && Array.isArray(model.items) ? model.items : [];
    for (const item of items) {
      if (item?.type === "crossSessionMessage") {
        addKey(buildCrossSessionMessageDetailKey(item));
        continue;
      }
      if (item?.type === "taskNotification" && typeof item.body === "string" && item.body.trim()) {
        const presentation = item.presentation;
        if (presentation && Array.isArray(presentation.entries) && presentation.entries.length) {
          addKey(presentation.stateKey);
          for (const [index, entry] of presentation.entries.slice(0, 16).entries()) {
            if (entry && typeof entry.result === "string" && entry.result.trim()) {
              addKey(buildNotificationResultDetailKey(entry, item, index, true));
            }
          }
        }
        continue;
      }
      if (!item || item.type !== "message" || !Array.isArray(item.attachments)) continue;
      if (!canRenderMessage(item)) continue;
      const attachments = getMessageAttachments(item);
      for (let attachmentIndex = 0; attachmentIndex < attachments.length; attachmentIndex += 1) {
        const attachment = attachments[attachmentIndex];
        if (!attachment || typeof attachment !== "object") continue;
        if (attachment.type === "notification" && typeof attachment.result === "string" && attachment.result.trim()) {
          addKey(buildNotificationResultDetailKey(attachment, item, attachmentIndex));
        }
        if (attachment.type === "notification" && attachment.details) {
          addKey(attachment.details.stateKey);
        }
        if (attachment.type === "invoke" && Array.isArray(attachment.parameters) && attachment.parameters.length > 0) {
          addKey(buildAttachmentDetailKey(attachment, "parameters", item, attachmentIndex));
        }
      }
    }
    return keys;
  }

  function areStringSetsEqual(left, right) {
    if (!(left instanceof Set) || !(right instanceof Set)) return false;
    if (left.size !== right.size) return false;
    for (const value of left) {
      if (!right.has(value)) return false;
    }
    return true;
  }

  function syncPageSearchRoleFilters(options = {}) {
    const availableRoles = getAvailablePageSearchRoles();

    if (options.reset === true) {
      pageSearchSelectedRoles = new Set();
    }

    renderPageSearchRoleFilters(availableRoles);
  }

  function getAvailablePageSearchRoles() {
    const roles = new Set();
    const items = model && Array.isArray(model.items) ? model.items : [];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "message") {
        const role = getMessageRole(item);
        if ((role === "user" || role === "assistant") && canRenderMessage(item)) roles.add(role);
        continue;
      }
      if (item.type === "claudeProgress" && item.body) {
        roles.add("assistant");
        continue;
      }
      if (item.type === "antigravityProgress" && item.body) {
        roles.add(item.kind === "queuedInput" ? "user" : "assistant");
        continue;
      }
      if (item.type === "claudeQueuedInput" && item.body) {
        roles.add("user");
        continue;
      }
      if (item.type === "tool") {
        if (shouldRenderToolCard(item)) roles.add("tool");
        continue;
      }
      if (item.type === "patchGroup") {
        roles.add("tool");
        continue;
      }
      if ((showDetails || item.alwaysVisible === true) && item.type === "note") {
        roles.add(item.claudeNotice?.kind === "pluginNote" ? "assistant" : "tool");
      }
    }
    return PAGE_SEARCH_ROLE_ORDER.filter((role) => roles.has(role));
  }

  function renderPageSearchRoleFilters(availableRoles = getAvailablePageSearchRoles()) {
    if (!(pageSearchRoleFiltersEl instanceof HTMLElement)) return;
    prunePageSearchSelectedRoles(availableRoles);
    const ariaLabel = getSafeUiText(i18n.pageSearchRoleFilters, localization.defaults.pageSearchRoleFilters);
    const selectedCount = availableRoles.filter((role) => pageSearchSelectedRoles.has(role)).length;
    const presentations = availableRoles.map((role) => {
      const label = getPageSearchRoleLabel(role);
      const selected = pageSearchSelectedRoles.has(role);
      return {
        role,
        label,
        shortLabel: PAGE_SEARCH_ROLE_SHORT_LABELS[role] || label.slice(0, 1).toUpperCase(),
        selected,
        tooltip: getPageSearchRoleFilterTooltip(role, label, selected, selectedCount),
      };
    });
    const presentationKey = JSON.stringify({ ariaLabel, presentations });
    if (presentationKey === pageSearchRoleFiltersPresentationKey) return;
    pageSearchRoleFiltersEl.textContent = "";
    if (availableRoles.length === 0) {
      pageSearchRoleFiltersEl.hidden = true;
      pageSearchRoleFiltersPresentationKey = presentationKey;
      return;
    }

    pageSearchRoleFiltersEl.hidden = false;
    pageSearchRoleFiltersEl.setAttribute("aria-label", ariaLabel);
    for (const presentation of presentations) {
      const { role, label, shortLabel, selected, tooltip } = presentation;
      const button = el("button", { type: "button", className: "pageSearchRoleFilter" });
      button.dataset.role = role;
      button.title = tooltip;
      button.setAttribute("aria-label", tooltip);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
      const full = el("span", { className: "pageSearchRoleFilterFull" });
      full.textContent = label;
      const short = el("span", { className: "pageSearchRoleFilterShort" });
      short.textContent = shortLabel;
      button.appendChild(full);
      button.appendChild(short);
      button.addEventListener("click", () => {
        togglePageSearchRoleFilter(role);
      });
      pageSearchRoleFiltersEl.appendChild(button);
    }
    pageSearchRoleFiltersPresentationKey = presentationKey;
  }

  function getPageSearchRoleLabel(role) {
    if (role === "user") return getSafeUiText(i18n.roleUser, localization.defaults.roleUser);
    if (role === "assistant") return getSafeUiText(i18n.roleAssistant, localization.defaults.roleAssistant);
    if (role === "tool") return getSafeUiText(i18n.tool, localization.defaults.tool);
    return String(role || "");
  }

  function getPageSearchRoleFilterTooltip(role, label, selected, selectedCount) {
    if (selected && selectedCount <= 1) {
      return formatTemplate(
        getSafeUiText(i18n.pageSearchRoleFilterRemoveToAllTooltip, localization.defaults.pageSearchRoleFilterRemoveToAllTooltip),
        label,
      );
    }
    if (selected) {
      return formatTemplate(
        getSafeUiText(i18n.pageSearchRoleFilterRemoveTooltip, localization.defaults.pageSearchRoleFilterRemoveTooltip),
        label,
      );
    }
    if (selectedCount > 0) {
      return formatTemplate(getSafeUiText(i18n.pageSearchRoleFilterAddTooltip, localization.defaults.pageSearchRoleFilterAddTooltip), label);
    }
    return formatTemplate(getSafeUiText(i18n.pageSearchRoleFilterOnlyTooltip, localization.defaults.pageSearchRoleFilterOnlyTooltip), label);
  }

  function togglePageSearchRoleFilter(role) {
    if (!PAGE_SEARCH_ROLE_SET.has(role)) return;
    const availableRoles = getAvailablePageSearchRoles();
    prunePageSearchSelectedRoles(availableRoles);
    if (!availableRoles.includes(role)) return;
    if (pageSearchSelectedRoles.has(role)) pageSearchSelectedRoles.delete(role);
    else pageSearchSelectedRoles.add(role);
    pageSearchSuppressedTemporaryAttachmentDetailKeys = new Set();
    renderPageSearchRoleFilters(availableRoles);
    if (isPageSearchOpen()) {
      const activeResult = pageSearchResults[activePageSearchResultIndex];
      refreshPageSearchResults({
        preserveIndex: false,
        reveal: false,
        expandThinking: true,
        fallbackToNearest: true,
        ...(activeResult && typeof activeResult.messageIndex === "number"
          ? { preferredMessageIndex: activeResult.messageIndex }
          : {}),
      });
    }
  }

  function prunePageSearchSelectedRoles(availableRoles = getAvailablePageSearchRoles()) {
    const availableRoleSet = new Set(availableRoles);
    for (const role of Array.from(pageSearchSelectedRoles)) {
      if (!availableRoleSet.has(role)) pageSearchSelectedRoles.delete(role);
    }
  }

  function refreshPageSearchResults(options = {}) {
    const refreshOptions = normalizePageSearchRefreshOptions(options);
    const preserveIndex = refreshOptions.preserveIndex;
    const reveal = refreshOptions.reveal;
    const query = getCurrentPageSearchQuery();
    const previousIndex = preserveIndex ? activePageSearchResultIndex : -1;
    if (!refreshOptions.keepSuggestions) hidePageSearchSuggestions();
    pageSearchErrorText = "";
    const expansionScrollAnchor = reveal ? null : captureTimelineScrollAnchor();
    const resetScrollAnchor = capturePageSearchCloseScrollAnchor();
    clearPageSearchHighlights();
    if (!query) {
      pendingPageSearchRefreshOptions = null;
      if (resetPageSearchTemporaryExpansionsWithScrollAnchor(resetScrollAnchor)) return;
      renderPageSearchResults();
      updatePageSearchStatus();
      return;
    }

    const compiled = compilePageSearchQuery(query, pageSearchCaseSensitive);
    if (!compiled) {
      pageSearchErrorText = getPageSearchInvalidMessage(query);
      pendingPageSearchRefreshOptions = null;
      if (resetPageSearchTemporaryExpansionsWithScrollAnchor(resetScrollAnchor)) return;
      renderPageSearchResults();
      updatePageSearchStatus();
      return;
    }

    if (
      setPageSearchTemporaryExpansionsWithScrollAnchor(true, expansionScrollAnchor, {
        refreshOptions: withPageSearchRefreshSnapshot(refreshOptions, query),
        restoreScroll: !reveal,
      })
    ) {
      return;
    }

    const roots = [annotationEl, metaEl, timelineEl].filter((node) => node instanceof HTMLElement);
    const textNodes = [];

    const roleFilterActive = isPageSearchRoleFilterActive();
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          return shouldAcceptPageSearchTextNode(node, { roleFilterActive })
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        },
      });
      while (walker.nextNode()) {
        textNodes.push(walker.currentNode);
      }
    }

    for (const textNode of textNodes) {
      const text = textNode.textContent || "";
      const matches = compiled.findAll(text);
      if (matches.length === 0) continue;

      const fragment = document.createDocumentFragment();
      const pendingMarks = [];
      let cursor = 0;
      for (const match of matches) {
        if (match.start > cursor) {
          fragment.appendChild(document.createTextNode(text.slice(cursor, match.start)));
        }
        const mark = document.createElement("mark");
        mark.className = "pageSearchMatch";
        mark.textContent = text.slice(match.start, match.start + match.length);
        fragment.appendChild(mark);
        pendingMarks.push({ mark, start: match.start, length: match.length });
        pageSearchMatches.push(mark);
        cursor = match.start + match.length;
      }
      if (cursor < text.length) {
        fragment.appendChild(document.createTextNode(text.slice(cursor)));
      }
      textNode.parentNode.replaceChild(fragment, textNode);

      for (const pending of pendingMarks) {
        pageSearchResults.push(buildPageSearchResult(pending.mark, text, pending.start, pending.length));
      }
    }

    collectLogicalPageSearchResults(compiled, roots, { roleFilterActive });
    collectMermaidPageSearchResults(compiled, { roleFilterActive });
    pageSearchResults.sort(comparePageSearchResultDocumentOrder);
    finalizePageSearchResultAnchors();
    renderPageSearchResults();

    if (pageSearchResults.length === 0) {
      updatePageSearchStatus();
      return;
    }

    const nextIndex = resolvePageSearchActivationIndex(refreshOptions, previousIndex, query);
    activatePageSearchResult(nextIndex, { reveal, expandThinking: refreshOptions.expandThinking, focusResult: refreshOptions.focusResult });
  }

  function resolvePageSearchActivationIndex(refreshOptions, previousIndex, query) {
    if (!Array.isArray(pageSearchResults) || pageSearchResults.length === 0) return -1;
    const inputStale = isPageSearchRefreshInputStale(refreshOptions, query);
    const contentStale = isPageSearchRefreshContentStale(refreshOptions);
    if (inputStale) {
      const nearestIndex = findNearestPageSearchResultToScrollPosition();
      if (nearestIndex >= 0) return nearestIndex;
      if (previousIndex >= 0) return Math.min(previousIndex, pageSearchResults.length - 1);
      return 0;
    }

    const anchorIndex = findPageSearchResultIndexForAnchor(refreshOptions.anchor);
    if (anchorIndex >= 0) return anchorIndex;
    if (refreshOptions.preferredProgressId) {
      const progressIndex = pageSearchResults.findIndex((result) =>
        getPageSearchResultTargetElement(result)?.closest("[data-progress-id]")?.dataset.progressId === refreshOptions.preferredProgressId);
      if (progressIndex >= 0) return progressIndex;
    }
    if (refreshOptions.preferredInputId) {
      const inputIndex = pageSearchResults.findIndex((result) =>
        getPageSearchResultTargetElement(result)?.closest("[data-input-id]")?.dataset.inputId === refreshOptions.preferredInputId);
      if (inputIndex >= 0) return inputIndex;
    }

    if (contentStale && typeof refreshOptions.preferredMessageIndex === "number") {
      const preferredIndex = findPageSearchResultIndexForMessageIndex(refreshOptions.preferredMessageIndex);
      if (preferredIndex >= 0) return preferredIndex;
      const nearestIndex = findNearestPageSearchResultToScrollPosition();
      if (nearestIndex >= 0) return nearestIndex;
      if (previousIndex >= 0) return Math.min(previousIndex, pageSearchResults.length - 1);
      return 0;
    }
    if (contentStale) {
      const nearestIndex = findNearestPageSearchResultToScrollPosition();
      if (nearestIndex >= 0) return nearestIndex;
      if (previousIndex >= 0) return Math.min(previousIndex, pageSearchResults.length - 1);
      return 0;
    }

    if (typeof refreshOptions.preferredMessageIndex === "number") {
      const preferredIndex = findPageSearchResultIndexForMessageIndex(refreshOptions.preferredMessageIndex);
      if (preferredIndex >= 0) return preferredIndex;
      const nearestIndex = findNearestPageSearchResultToScrollPosition();
      return nearestIndex >= 0 ? nearestIndex : 0;
    }
    if (typeof refreshOptions.preferredResultIndex === "number") {
      return Math.max(0, Math.min(pageSearchResults.length - 1, refreshOptions.preferredResultIndex));
    }
    if (refreshOptions.fallbackToNearest === true) {
      const nearestIndex = findNearestPageSearchResultToScrollPosition();
      if (nearestIndex >= 0) return nearestIndex;
    }
    if (typeof refreshOptions.navigationDelta === "number") {
      const currentIndex =
        previousIndex >= 0 ? previousIndex : activePageSearchResultIndex >= 0 ? activePageSearchResultIndex : 0;
      return Math.max(0, Math.min(pageSearchResults.length - 1, currentIndex + refreshOptions.navigationDelta));
    }
    if (refreshOptions.preserveIndex === true && previousIndex >= 0) {
      return Math.min(previousIndex, pageSearchResults.length - 1);
    }
    return 0;
  }

  function isPageSearchRefreshInputStale(refreshOptions, query) {
    if (!refreshOptions || typeof refreshOptions !== "object") return false;
    if (typeof refreshOptions.queryInput === "string" && refreshOptions.queryInput !== String(query || "")) return true;
    if (typeof refreshOptions.caseSensitive === "boolean" && refreshOptions.caseSensitive !== (pageSearchCaseSensitive === true)) {
      return true;
    }
    if (typeof refreshOptions.roleFilterKey === "string" && refreshOptions.roleFilterKey !== getPageSearchRoleFilterKey()) {
      return true;
    }
    return false;
  }

  function isPageSearchRefreshContentStale(refreshOptions) {
    if (!refreshOptions || typeof refreshOptions !== "object") return false;
    if (
      typeof refreshOptions.contentRevision === "number" &&
      refreshOptions.contentRevision !== pageSearchContentRevision
    ) {
      return true;
    }
    return false;
  }

  function isPageSearchRefreshIntentStale(refreshOptions, query) {
    return isPageSearchRefreshInputStale(refreshOptions, query) || isPageSearchRefreshContentStale(refreshOptions);
  }

  function findPageSearchResultIndexForMessageIndex(messageIndex) {
    if (!Number.isFinite(messageIndex) || !Array.isArray(pageSearchResults)) return -1;
    const target = Math.max(0, Math.floor(messageIndex));
    return pageSearchResults.findIndex((result) => result && result.messageIndex === target);
  }

  function findPageSearchResultIndexForAnchor(anchor) {
    const normalized = normalizePageSearchResultAnchor(anchor);
    if (!normalized || !Array.isArray(pageSearchResults)) return -1;
    return pageSearchResults.findIndex((result) => pageSearchResultMatchesAnchor(result, normalized));
  }

  function pageSearchResultMatchesAnchor(result, anchor) {
    if (!result || !result.anchor || !anchor) return false;
    const candidate = normalizePageSearchResultAnchor(result.anchor);
    if (!candidate) return false;
    if (typeof anchor.messageIndex === "number" && candidate.messageIndex !== anchor.messageIndex) return false;
    for (const key of ["role", "turnId", "turnBoundary", "runKey"]) {
      if (anchor[key] && candidate[key] !== anchor[key]) return false;
    }
    if (anchor.mermaidKey && candidate.mermaidKey !== anchor.mermaidKey) return false;
    if (typeof anchor.sourceOffset === "number" && candidate.sourceOffset !== anchor.sourceOffset) return false;
    if (typeof anchor.ordinalWithinAnchor === "number" && candidate.ordinalWithinAnchor !== anchor.ordinalWithinAnchor) {
      return false;
    }
    if (anchor.textDigest && candidate.textDigest && candidate.textDigest !== anchor.textDigest) return false;
    return true;
  }

  function isPageSearchRoleFilterActive() {
    const availableRoles = getAvailablePageSearchRoles();
    return availableRoles.some((role) => pageSearchSelectedRoles.has(role));
  }

  function shouldAcceptPageSearchTextNode(node, options = {}) {
    if (!(node instanceof Text)) return false;
    const text = node.textContent || "";
    if (!text.trim()) return false;

    const parent = node.parentElement;
    if (!(parent instanceof HTMLElement)) return false;
    if (findRegisteredPageSearchTextUnit(parent)) return false;
    return shouldAcceptPageSearchElement(parent, options);
  }

  function shouldAcceptPageSearchElement(element, options = {}) {
    if (!(element instanceof HTMLElement)) return false;
    if (element.closest("#pageSearchBar, .dateGuide")) return false;
    if (element.closest("[data-page-search-ignore='true']")) return false;
    if (element.closest(".turnMarker, .runningTurnAnchorRow, .runningTurnFallbackChip")) return false;
    if (element.closest("script, style, textarea, input, select")) return false;
    if (element.closest("button") && !element.closest(".patchGroupFilePath, button.toolSentFileName")) return false;
    if (element.closest("mark.pageSearchMatch")) return false;
    if (element.closest("[hidden]")) return false;
    if (!showDetails && element.closest(".row.developer, .row.usage, .row.environment")) return false;
    const role = resolvePageSearchTextRole(element);
    if (options.roleFilterActive === true && (!role || !pageSearchSelectedRoles.has(role))) return false;

    // Terminal output remains searchable while its disclosure is closed.
    if (element.closest(".terminalOutputCard .systemEventOutput")) return true;
    if (element.closest(".claudeProgressBody, .antigravityProgressBody, .claudeVoiceCallBody")) return true;

    const closedDetails = element.closest("details:not([open])");
    if (closedDetails) {
      const summary = element.closest("summary");
      if (!(summary instanceof HTMLElement) || summary.parentElement !== closedDetails) return false;
    }

    if (element.getClientRects().length === 0 && !element.closest("summary")) return false;
    return true;
  }

  function collectLogicalPageSearchResults(compiled, roots, options = {}) {
    const core = getPageSearchCore();
    if (
      !core ||
      typeof core.getTextUnit !== "function" ||
      typeof core.highlightTextUnit !== "function" ||
      typeof core.textUnitSelector !== "string"
    ) {
      return;
    }

    const units = [];
    const seen = new Set();
    for (const root of roots) {
      if (!(root instanceof HTMLElement)) continue;
      const candidates = [];
      if (root.matches(core.textUnitSelector)) candidates.push(root);
      candidates.push(...root.querySelectorAll(core.textUnitSelector));
      for (const candidate of candidates) {
        if (!(candidate instanceof HTMLElement) || seen.has(candidate)) continue;
        seen.add(candidate);
        const record = core.getTextUnit(candidate);
        if (!record || typeof record.sourceText !== "string") continue;
        if (!shouldAcceptPageSearchElement(candidate, options)) continue;
        units.push({ element: candidate, sourceText: record.sourceText });
      }
    }

    for (const unit of units) {
      const matches = compiled.findAll(unit.sourceText);
      if (!Array.isArray(matches) || matches.length === 0) continue;
      let groups = null;
      try {
        groups = core.highlightTextUnit(unit.element, matches);
      } catch {
        groups = null;
      }
      if (!Array.isArray(groups) || groups.length !== matches.length) {
        groups = matches.map(() => ({ marks: [] }));
      }

      for (let index = 0; index < matches.length; index += 1) {
        const match = matches[index];
        const marks = Array.isArray(groups[index] && groups[index].marks)
          ? groups[index].marks.filter(
              (mark) => mark instanceof HTMLElement && mark.matches("mark.pageSearchMatch") && unit.element.contains(mark),
            )
          : [];
        pageSearchMatches.push(...marks);
        pageSearchResults.push(
          buildPageSearchResult(marks[0] || unit.element, unit.sourceText, match.start, match.length, {
            kind: "logical",
            marks,
            orderElement: unit.element,
            revealElement: unit.element,
            sourceOffset: match.start,
          }),
        );
      }
    }
  }

  function findRegisteredPageSearchTextUnit(element) {
    const core = getPageSearchCore();
    if (!core || typeof core.findTextUnit !== "function") return null;
    try {
      const unit = core.findTextUnit(element);
      return unit instanceof HTMLElement ? unit : null;
    } catch {
      return null;
    }
  }

  function resolvePageSearchTextRole(element) {
    if (!(element instanceof HTMLElement)) return "";
    if (element.closest(".claudePluginNoteBody")) return "assistant";
    const bubble = element.closest(".bubble");
    if (bubble instanceof HTMLElement) {
      if (bubble.classList.contains("user")) return "user";
      if (bubble.classList.contains("assistant")) return "assistant";
      if (bubble.classList.contains("tool")) return "tool";
      return "";
    }
    if (element.closest(".toolCard, .patchGroupCard, .patchEntry, .patchDiffBlock, .terminalOutputCard")) return "tool";
    return "";
  }

  function clearPageSearchHighlights() {
    const core = getPageSearchCore();
    let cleared = false;
    if (core && typeof core.clearHighlights === "function") {
      try {
        cleared = core.clearHighlights(document) === true;
      } catch {
        cleared = false;
      }
    }
    if (!cleared) {
      const parents = new Set();
      for (const match of Array.from(document.querySelectorAll("mark.pageSearchMatch"))) {
        const textNode = document.createTextNode(match.textContent || "");
        const parent = match.parentNode;
        if (!parent) continue;
        parent.replaceChild(textNode, match);
        parents.add(parent);
      }
      for (const parent of parents) {
        if (parent && typeof parent.normalize === "function") parent.normalize();
      }
      for (const unit of document.querySelectorAll(".pageSearchLogicalMatch-active")) {
        if (unit instanceof HTMLElement) unit.classList.remove("pageSearchLogicalMatch-active");
      }
    }
    for (const block of document.querySelectorAll(".pageSearchMermaidMatch-active")) {
      if (block instanceof HTMLElement) block.classList.remove("pageSearchMermaidMatch-active");
    }
    pageSearchMatches = [];
    pageSearchResults = [];
    activePageSearchResultIndex = -1;
  }

  function clearPageSearchForEmptyInput() {
    cancelPageSearchRefresh();
    pageSearchErrorText = "";
    pendingPageSearchRefreshOptions = null;
    const resetScrollAnchor = capturePageSearchCloseScrollAnchor();
    clearPageSearchHighlights();
    if (resetPageSearchTemporaryExpansionsWithScrollAnchor(resetScrollAnchor)) return;
    renderPageSearchResults();
    updatePageSearchStatus();
  }

  function navigatePageSearchResults(delta) {
    if (!isPageSearchOpen()) {
      openPageSearch();
      return;
    }
    commitCurrentPageSearchQuery();
    const refreshOptions = { preserveIndex: true, reveal: true, navigationDelta: delta };
    const flushed = flushPageSearchRefresh(refreshOptions);
    if (flushed) return;
    if (!flushed && pageSearchResults.length === 0) {
      refreshPageSearchResults(refreshOptions);
      return;
    }
    if (pageSearchResults.length === 0) return;
    const total = pageSearchResults.length;
    const currentIndex = activePageSearchResultIndex >= 0 ? activePageSearchResultIndex : 0;
    const nextIndex = Math.max(0, Math.min(total - 1, currentIndex + delta));
    if (nextIndex === currentIndex) return;
    activatePageSearchResult(nextIndex, { reveal: true });
  }

  function requestPageSearchRevealRender(activeResult, safeIndex, options = {}) {
    const target = getPageSearchResultTargetElement(activeResult);
    if (!(target instanceof HTMLElement)) return false;
    const turnId = normalizeTurnId(getTurnIdForElement(target));
    if (!turnId || !collapsedTurnIds.has(turnId)) return false;
    const refreshOptions = {
      preserveIndex: false,
      reveal: true,
      focusResult: options.focusResult === true,
      fallbackToNearest: true,
      preferredResultIndex: safeIndex,
      ...(activeResult.anchor ? { anchor: activeResult.anchor } : {}),
      ...(typeof activeResult.messageIndex === "number" ? { preferredMessageIndex: activeResult.messageIndex } : {}),
    };
    const query = getCurrentPageSearchQuery();
    pendingPageSearchRefreshOptions = withPageSearchRefreshSnapshot(refreshOptions, query);
    if (ensureTurnExpandedForReveal(turnId, { render: true })) return true;
    pendingPageSearchRefreshOptions = null;
    return false;
  }

  function activatePageSearchResult(index, options = {}) {
    const reveal = options.reveal !== false;
    if (reveal) hidePageSearchSuggestions();
    if (pageSearchResults.length === 0) {
      activePageSearchResultIndex = -1;
      renderPageSearchResults();
      updatePageSearchStatus();
      return;
    }

    for (const match of pageSearchMatches) {
      if (match instanceof HTMLElement) match.classList.remove("pageSearchMatch-active");
    }
    for (const block of document.querySelectorAll(".pageSearchMermaidMatch-active")) {
      if (block instanceof HTMLElement) block.classList.remove("pageSearchMermaidMatch-active");
    }
    for (const unit of document.querySelectorAll(".pageSearchLogicalMatch-active")) {
      if (unit instanceof HTMLElement) unit.classList.remove("pageSearchLogicalMatch-active");
    }

    const safeIndex = Math.max(0, Math.min(index, pageSearchResults.length - 1));
    activePageSearchResultIndex = safeIndex;
    const activeResult = pageSearchResults[safeIndex];
    const activeTarget = getPageSearchResultTargetElement(activeResult);
    if (activeTarget instanceof HTMLElement) {
      const thinking = activeTarget.closest("details.claudeThinking");
      const nativeThinking = activeTarget.closest("details.antigravityThinking");
      // Search input/navigation can expand without scrolling; background refreshes must respect a manual close.
      if (reveal || options.expandThinking === true || options.focusResult === true) setClaudeThinkingExpanded(thinking, true);
      if (reveal || options.expandThinking === true || options.focusResult === true) setAntigravityThinkingExpanded(nativeThinking, true);
      if (reveal || options.expandThinking === true || options.focusResult === true) setClaudeVoiceCallExpanded(activeTarget.closest("details.claudeVoiceCallDetails"), true);
      if (activeResult.kind === "mermaid") {
        activeTarget.classList.add("pageSearchMermaidMatch-active");
      } else {
        const activeMarks = getPageSearchResultMarks(activeResult);
        for (const mark of activeMarks) mark.classList.add("pageSearchMatch-active");
        if (activeMarks.length === 0 && activeResult.kind === "logical") {
          activeTarget.classList.add("pageSearchLogicalMatch-active");
        }
      }
      if (reveal) {
        if (requestPageSearchRevealRender(activeResult, safeIndex, options)) return;
        showClippedMessageSearchMatch(activeTarget, getPageSearchResultMarks(activeResult));
        const terminalCard = activeTarget.closest("details.terminalOutputCard");
        if (terminalCard instanceof HTMLDetailsElement) terminalCard.open = true;
        activeTarget.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
      }
    }
    renderPageSearchResults();
    scrollActivePageSearchResultIntoList();
    if (options.focusResult === true) focusPageSearchResultItem(safeIndex);
    updatePageSearchStatus();
  }

  function getPageSearchResultTargetElement(result) {
    const marks = getPageSearchResultMarks(result);
    if (marks.length > 0) return marks[0];
    return result?.revealElement instanceof HTMLElement ? result.revealElement : null;
  }

  function showClippedMessageSearchMatch(target, marks) {
    const clippedBody = target.closest(".messageBody-collapsed");
    if (!clippedBody) return;
    const withinPreview = getMessageSearchPreviewBounds(clippedBody);
    const parts = marks.length > 0 ? marks : [target];
    if (parts.some(part => !isReadableSearchRect(part.getBoundingClientRect(), withinPreview))) {
      const card = getMessageFoldCard(clippedBody);
      if (card) applyMessageFold(card, true, { revealSearchMatch: true });
    }
  }

  function getMessageSearchPreviewBounds(body) {
    const bounds = body.getBoundingClientRect();
    const fade = body.querySelector(":scope > .messageBodyFade");
    return {
      top: bounds.top,
      bottom: fade ? Math.min(bounds.bottom, fade.getBoundingClientRect().top) : bounds.bottom,
    };
  }

  function isReadableSearchRect(rect, bounds) {
    return rect.height > 0 && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
  }

  function* getMessageSearchMatchRanges(body, query) {
    const core = getPageSearchCore();
    if (!core) return;
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const candidate = node instanceof Text
          ? shouldAcceptPageSearchTextNode(node)
          : core.getTextUnit(node) && shouldAcceptPageSearchElement(node);
        return candidate ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    const textRange = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node instanceof Text) {
        for (const match of query.findAll(node.data)) {
          textRange.setStart(node, match.start);
          textRange.setEnd(node, match.start + match.length);
          yield [textRange];
        }
      } else {
        const matches = query.findAll(core.getTextUnit(node).sourceText);
        if (matches.length) yield* (core.getTextUnitMatchRanges(node, matches) || []);
      }
    }
  }

  function hasReadableMessageSearchMatch(body, seed) {
    const query = compilePageSearchQuery(seed.queryInput, seed.caseSensitive);
    if (!query) return false;
    const bounds = getMessageSearchPreviewBounds(body);
    const preferred = seed.preferredMatch;
    let count = 0;
    let preferredVisible = false;
    for (const ranges of getMessageSearchMatchRanges(body, query)) {
      const visible = ranges.length > 0 && ranges.every(range => isReadableSearchRect(range.getBoundingClientRect(), bounds));
      if (!preferred && visible) return true;
      if (preferred?.ordinal === count) preferredVisible = visible;
      count += 1;
      if (preferred && count > preferred.count) return false;
    }
    // Indexed and rendered text can differ. Reveal the message if the chosen hit cannot be resolved.
    return preferredVisible && preferred.count <= 8 && preferred.count === count;
  }

  function getPageSearchResultMarks(result) {
    if (Array.isArray(result && result.marks)) {
      return result.marks.filter((mark) => mark instanceof HTMLElement);
    }
    return result?.mark instanceof HTMLElement ? [result.mark] : [];
  }

  function moveFocusedPageSearchResult(delta) {
    if (!Array.isArray(pageSearchResults) || pageSearchResults.length === 0) return;
    const focusedIndex = getFocusedPageSearchResultIndex();
    const currentIndex =
      focusedIndex >= 0 ? focusedIndex : activePageSearchResultIndex >= 0 ? activePageSearchResultIndex : 0;
    const nextIndex = Math.max(0, Math.min(pageSearchResults.length - 1, currentIndex + delta));
    if (nextIndex === currentIndex) return;
    activatePageSearchResult(nextIndex, { reveal: false, focusResult: true });
  }

  function getFocusedPageSearchResultIndex() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return -1;
    const item = active.closest("#pageSearchResults .pageSearchResult");
    if (!(item instanceof HTMLElement)) return -1;
    const index = Number(item.dataset.searchIndex);
    return Number.isFinite(index) ? Math.max(0, Math.floor(index)) : -1;
  }

  function focusPageSearchResultItem(index) {
    if (!(pageSearchResultsEl instanceof HTMLElement)) return;
    const item = pageSearchResultsEl.querySelector(`[data-search-index="${String(index)}"]`);
    if (item instanceof HTMLElement) item.focus({ preventScroll: true });
  }

  function scrollActivePageSearchResultIntoList() {
    if (!(pageSearchResultsEl instanceof HTMLElement)) return;
    const active = pageSearchResultsEl.querySelector(".pageSearchResult-active");
    if (!(active instanceof HTMLElement)) return;
    active.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function buildPageSearchResult(target, sourceText, startIndex, queryLength, options = {}) {
    const configuredMarks = Array.isArray(options.marks)
      ? options.marks.filter((mark) => mark instanceof HTMLElement)
      : [];
    const fallbackMark = target instanceof HTMLElement && target.matches("mark.pageSearchMatch") ? target : null;
    const marks = configuredMarks.length > 0 ? configuredMarks : fallbackMark ? [fallbackMark] : [];
    const mark = marks[0] || null;
    const revealElement = options.revealElement instanceof HTMLElement ? options.revealElement : mark || target;
    const orderElement = options.orderElement instanceof HTMLElement ? options.orderElement : mark || revealElement;
    const snippet = buildPageSearchSnippet(sourceText, startIndex, queryLength);
    const context = describePageSearchContext(mark || revealElement);
    return {
      anchor: null,
      anchorQueryLength: queryLength,
      anchorSourceText: sourceText,
      anchorStartIndex: startIndex,
      collectionOrder: pageSearchResults.length,
      kind: typeof options.kind === "string" && options.kind ? options.kind : "dom",
      mark,
      marks,
      orderElement,
      revealElement,
      ...(Number.isFinite(Number(options.sourceOffset)) ? { sourceOffset: Math.max(0, Math.floor(Number(options.sourceOffset))) } : {}),
      title: context.title,
      meta: context.meta,
      lineNumber: context.lineNumber,
      snippet,
      messageIndex: context.messageIndex,
    };
  }

  function collectMermaidPageSearchResults(compiled, options = {}) {
    if (!compiled || typeof compiled.findAll !== "function") return;
    for (const record of mermaidSearchRecordsByKey.values()) {
      if (!shouldIncludeMermaidPageSearchRecord(record, options)) continue;
      const matches = compiled.findAll(record.source);
      if (!Array.isArray(matches) || matches.length === 0) continue;
      const context = describePageSearchContext(record.block);
      const mermaidMeta = i18n.mermaidLabel || localization.defaults.mermaidLabel;
      for (const match of matches) {
        pageSearchResults.push({
          anchor: null,
          anchorQueryLength: match.length,
          anchorSourceText: record.source,
          anchorStartIndex: match.start,
          collectionOrder: pageSearchResults.length,
          kind: "mermaid",
          lineNumber: "",
          mark: null,
          marks: [],
          mermaidKey: record.key,
          messageIndex: context.messageIndex,
          meta: [context.meta, mermaidMeta].filter(Boolean).join(" · "),
          orderElement: record.viewport,
          revealElement: record.block,
          snippet: buildPageSearchSnippet(record.source, match.start, match.length),
          sourceOffset: match.start,
          title: context.title,
        });
      }
    }
  }

  function shouldIncludeMermaidPageSearchRecord(record, options = {}) {
    if (
      !record ||
      record.generation !== mermaidRenderGeneration ||
      typeof record.key !== "string" ||
      !record.key ||
      typeof record.source !== "string" ||
      !(record.block instanceof HTMLElement) ||
      !(record.viewport instanceof HTMLElement) ||
      !record.block.isConnected ||
      !record.viewport.isConnected ||
      record.block.closest("[hidden]") ||
      record.block.getClientRects().length === 0
    ) {
      return false;
    }
    if (!showDetails && record.block.closest(".row.developer, .row.usage, .row.environment")) return false;
    if (options.roleFilterActive === true) {
      const role = resolvePageSearchTextRole(record.block);
      if (!role || !pageSearchSelectedRoles.has(role)) return false;
    }
    return true;
  }

  function comparePageSearchResultDocumentOrder(left, right) {
    const leftOrder = left?.orderElement;
    const rightOrder = right?.orderElement;
    if (leftOrder === rightOrder) {
      const leftOffset = Number(left?.sourceOffset);
      const rightOffset = Number(right?.sourceOffset);
      if (Number.isFinite(leftOffset) && Number.isFinite(rightOffset) && leftOffset !== rightOffset) {
        return leftOffset - rightOffset;
      }
      return Number(left?.collectionOrder || 0) - Number(right?.collectionOrder || 0);
    }
    if (!(leftOrder instanceof Node) || !(rightOrder instanceof Node)) {
      return Number(left?.collectionOrder || 0) - Number(right?.collectionOrder || 0);
    }
    const position = leftOrder.compareDocumentPosition(rightOrder);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return Number(left?.collectionOrder || 0) - Number(right?.collectionOrder || 0);
  }

  function finalizePageSearchResultAnchors() {
    const ordinalByScope = new Map();
    for (const result of pageSearchResults) {
      const target = getPageSearchResultTargetElement(result);
      const context = describePageSearchContext(target);
      const base = buildPageSearchResultAnchor(
        target,
        context,
        result.anchorSourceText,
        result.anchorStartIndex,
        result.anchorQueryLength,
        {
          mermaidKey: result.kind === "mermaid" ? result.mermaidKey : "",
          sourceOffset: Number.isFinite(Number(result.sourceOffset)) ? Number(result.sourceOffset) : undefined,
        },
      );
      const scopeKey = buildPageSearchAnchorScopeKey(base);
      const ordinalWithinAnchor = ordinalByScope.get(scopeKey) || 0;
      ordinalByScope.set(scopeKey, ordinalWithinAnchor + 1);
      result.anchor = { ...base, ordinalWithinAnchor };
      delete result.anchorQueryLength;
      delete result.anchorSourceText;
      delete result.anchorStartIndex;
    }
  }

  function buildPageSearchResultAnchor(element, context, sourceText, startIndex, queryLength, extra = {}) {
    const target = element instanceof HTMLElement ? element : null;
    const bubble = target ? target.closest(".bubble") : null;
    const role = bubble instanceof HTMLElement
      ? bubble.classList.contains("user")
        ? "user"
        : bubble.classList.contains("assistant")
          ? "assistant"
          : bubble.classList.contains("developer")
            ? "developer"
            : ""
      : "";
    const turnCarrier = target ? target.closest("[data-turn-id]") : null;
    const runCarrier = target ? target.closest("[data-turn-run-key]") : null;
    const boundaryCarrier = target ? target.closest("[data-turn-boundary]") : null;
    return {
      ...(typeof context.messageIndex === "number" ? { messageIndex: context.messageIndex } : {}),
      ...(role ? { role } : {}),
      ...(turnCarrier instanceof HTMLElement && turnCarrier.dataset.turnId ? { turnId: turnCarrier.dataset.turnId } : {}),
      ...(runCarrier instanceof HTMLElement && runCarrier.dataset.turnRunKey ? { runKey: runCarrier.dataset.turnRunKey } : {}),
      ...(boundaryCarrier instanceof HTMLElement && boundaryCarrier.dataset.turnBoundary
        ? { turnBoundary: boundaryCarrier.dataset.turnBoundary }
        : {}),
      ...(typeof extra.mermaidKey === "string" && extra.mermaidKey
        ? { mermaidKey: extra.mermaidKey.slice(0, 256) }
        : {}),
      ...(typeof extra.sourceOffset === "number" && Number.isFinite(extra.sourceOffset)
        ? { sourceOffset: Math.max(0, Math.floor(extra.sourceOffset)) }
        : {}),
      textDigest: hashPageSearchAnchorText(sourceText, startIndex, queryLength),
    };
  }

  function buildPageSearchAnchorScopeKey(anchor) {
    if (!anchor || typeof anchor !== "object") return "";
    return [
      typeof anchor.messageIndex === "number" ? `m:${anchor.messageIndex}` : "",
      anchor.role ? `r:${anchor.role}` : "",
      anchor.turnId ? `t:${anchor.turnId}` : "",
      anchor.turnBoundary ? `b:${anchor.turnBoundary}` : "",
      anchor.runKey ? `k:${anchor.runKey}` : "",
      anchor.mermaidKey ? `d:${anchor.mermaidKey}` : "",
    ].join("|");
  }

  function hashPageSearchAnchorText(sourceText, startIndex, queryLength) {
    const text = String(sourceText || "");
    const start = Math.max(0, Math.floor(Number(startIndex) || 0) - 24);
    const end = Math.min(text.length, Math.floor(Number(startIndex) || 0) + Math.max(0, Math.floor(Number(queryLength) || 0)) + 24);
    let hash = 2166136261;
    const slice = text.slice(start, end);
    for (let index = 0; index < slice.length; index += 1) {
      hash ^= slice.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  }

  function buildPageSearchSnippet(text, startIndex, queryLength) {
    const prefixStart = Math.max(0, startIndex - 42);
    const suffixEnd = Math.min(text.length, startIndex + queryLength + 66);
    const prefix = text.slice(prefixStart, startIndex).trimStart();
    const match = text.slice(startIndex, startIndex + queryLength);
    const suffix = text.slice(startIndex + queryLength, suffixEnd).trimEnd();
    return {
      prefix: `${prefixStart > 0 ? "..." : ""}${prefix}`,
      match,
      suffix: `${suffix}${suffixEnd < text.length ? "..." : ""}`,
    };
  }

  function describePageSearchContext(mark) {
    const patchCell = mark instanceof HTMLElement ? mark.closest(".patchDiffText") : null;
    if (patchCell instanceof HTMLElement) {
      return describePatchSearchContext(patchCell);
    }

    const patchSummary = mark instanceof HTMLElement ? mark.closest(".patchEntrySummary") : null;
    if (patchSummary instanceof HTMLElement) {
      const filePath = patchSummary.querySelector(".patchEntryPath");
      return {
        title: getElementText(filePath) || getSafeUiText(i18n.patchGroupTitle, localization.defaults.patchGroupTitle),
        meta: "",
        lineNumber: "",
      };
    }

    const toolCard = mark instanceof HTMLElement ? mark.closest(".toolCard") : null;
    if (toolCard instanceof HTMLElement) {
      return describeToolCardSearchContext(toolCard);
    }

    const crossSessionCard = mark instanceof HTMLElement ? mark.closest(".crossSessionMessageCard") : null;
    const terminalCard = mark instanceof HTMLElement ? mark.closest(".terminalOutputCard") : null;
    if (terminalCard instanceof HTMLElement) {
      return { title: getSafeUiText(i18n.terminalOutputTitle, localization.defaults.terminalOutputTitle), meta: `#${terminalCard.dataset.messageIndex || ""}`, lineNumber: "" };
    }
    if (crossSessionCard instanceof HTMLElement) {
      const rawMessageIndex = crossSessionCard.dataset.messageIndex
        ? Number(crossSessionCard.dataset.messageIndex)
        : undefined;
      const messageIndex = Number.isSafeInteger(rawMessageIndex) && rawMessageIndex > 0 ? rawMessageIndex : undefined;
      return {
        title: [
          getSafeUiText(crossSessionCard.getAttribute("aria-label"), getSafeUiText(i18n.crossSessionMessageTitle, localization.defaults.crossSessionMessageTitle)),
          typeof messageIndex === "number" ? `#${messageIndex}` : "",
        ].filter(Boolean).join(" "),
        meta: getElementText(crossSessionCard.querySelector(".crossSessionMessageSender")),
        lineNumber: "",
        messageIndex,
      };
    }

    const bubble = mark instanceof HTMLElement ? mark.closest(".bubble") : null;
    if (bubble instanceof HTMLElement) {
      return describeBubbleSearchContext(bubble);
    }

    if (mark instanceof HTMLElement && mark.closest("#annotation")) {
      const inTags = !!mark.closest(".sessionTagList");
      return {
        title: inTags
          ? getSafeUiText(i18n.annotationTags, localization.defaults.annotationTags)
          : getSafeUiText(i18n.annotationNote, localization.defaults.annotationNote),
        meta: "",
        lineNumber: "",
      };
    }

    if (mark instanceof HTMLElement && mark.closest("#meta")) {
      return {
        title: getSafeUiText(i18n.sessionInfo, localization.defaults.sessionInfo),
        meta: "",
        lineNumber: "",
      };
    }

    return {
      title: getSafeUiText(i18n.pageSearch, localization.defaults.pageSearch),
      meta: "",
      lineNumber: "",
    };
  }

  function describePatchSearchContext(cell) {
    const patchEntry = cell.closest(".patchEntry");
    const patchHunk = cell.closest(".patchHunk");
    const filePath = getElementText(patchEntry && patchEntry.querySelector(".patchEntryPath"));
    const hunkHeader = getElementText(patchHunk && patchHunk.querySelector(".patchHunkHeaderText"));
    const sideLabel = cell.classList.contains("patchDiffText-right")
      ? getSafeUiText(i18n.patchAfter, localization.defaults.patchAfter)
      : getSafeUiText(i18n.patchBefore, localization.defaults.patchBefore);
    const lineNumber = resolvePatchSearchLineNumber(cell);
    return {
      title: filePath || getSafeUiText(i18n.patchGroupTitle, localization.defaults.patchGroupTitle),
      meta: [sideLabel, hunkHeader].filter(Boolean).join(" · "),
      lineNumber,
    };
  }

  function describeToolCardSearchContext(card) {
    const title = getElementText(card.querySelector(".toolCardTitle"));
    const metaText = Array.from(card.querySelectorAll(".toolCardMetaLine .toolCardMetaTag"))
      .map((tag) => getElementText(tag))
      .filter(Boolean)
      .join(" · ");
    return {
      title: title || getSafeUiText(i18n.roleMessage, localization.defaults.roleMessage),
      meta: metaText,
      lineNumber: "",
    };
  }

  function describeBubbleSearchContext(bubble) {
    const roleLabel = bubble.classList.contains("user")
      ? getSafeUiText(i18n.roleUser, localization.defaults.roleUser)
      : bubble.classList.contains("assistant")
        ? getSafeUiText(i18n.roleAssistant, localization.defaults.roleAssistant)
        : bubble.classList.contains("developer")
          ? getSafeUiText(i18n.roleDeveloper, localization.defaults.roleDeveloper)
          : getSafeUiText(i18n.roleMessage, localization.defaults.roleMessage);
    const messageIndex = bubble.dataset.messageIndex ? `#${bubble.dataset.messageIndex}` : "";
    const metaText = describeMessageSearchMeta(bubble, roleLabel, messageIndex);
    return {
      title: [roleLabel, messageIndex].filter(Boolean).join(" "),
      meta: metaText,
      lineNumber: "",
      messageIndex: bubble.dataset.messageIndex ? Number(bubble.dataset.messageIndex) : undefined,
    };
  }

  function describeMessageSearchMeta(bubble, roleLabel, messageIndex) {
    const tags = Array.from(bubble.querySelectorAll(".metaTags .tag"))
      .map((tag) => getElementText(tag))
      .filter(Boolean);
    const excluded = new Set([String(roleLabel || "").toLowerCase(), String(messageIndex || "").toLowerCase()]);
    return tags.filter((tag) => !excluded.has(String(tag || "").toLowerCase())).join(" · ");
  }

  function resolvePatchSearchLineNumber(cell) {
    if (!(cell instanceof HTMLElement)) return "";
    const rowIndex = cell.dataset.rowIndex;
    if (!rowIndex) return "";
    const block = cell.closest(".patchDiffBlock");
    if (!(block instanceof HTMLElement)) return "";
    for (const lineEl of block.querySelectorAll(".patchDiffLineNo")) {
      if (!(lineEl instanceof HTMLElement)) continue;
      if (lineEl.dataset.rowIndex !== rowIndex) continue;
      const text = lineEl.textContent ? lineEl.textContent.trim() : "";
      if (text) return text;
    }
    return "";
  }

  function renderPageSearchResults() {
    if (!(pageSearchResultsEl instanceof HTMLElement)) return;
    pageSearchResultsEl.textContent = "";

    const query = getCurrentPageSearchQuery();
    if (!query && pageSearchResults.length === 0) {
      const empty = el("div", { className: "pageSearchEmpty" });
      empty.textContent = getSafeUiText(i18n.pageSearchTypeToSearch, localization.defaults.pageSearchTypeToSearch);
      pageSearchResultsEl.appendChild(empty);
      return;
    }

    if (pageSearchErrorText) {
      const empty = el("div", { className: "pageSearchEmpty" });
      empty.textContent = pageSearchErrorText;
      pageSearchResultsEl.appendChild(empty);
      return;
    }

    if (pageSearchResults.length === 0) {
      const empty = el("div", { className: "pageSearchEmpty" });
      empty.textContent = getSafeUiText(i18n.pageSearchNoMatches, localization.defaults.pageSearchNoMatches);
      pageSearchResultsEl.appendChild(empty);
      return;
    }

    pageSearchResults.forEach((result, index) => {
      const item = el("button", { type: "button", className: "pageSearchResult" });
      item.dataset.searchIndex = String(index);
      if (index === activePageSearchResultIndex) item.classList.add("pageSearchResult-active");
      item.addEventListener("click", () => {
        commitCurrentPageSearchQuery();
        activatePageSearchResult(index, { reveal: true });
      });
      item.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        moveFocusedPageSearchResult(event.key === "ArrowDown" ? 1 : -1);
      });

      const header = el("div", { className: "pageSearchResultHeader" });
      if (result.lineNumber) {
        const lineBadge = el("span", { className: "pageSearchResultLine" });
        lineBadge.textContent = result.lineNumber;
        header.appendChild(lineBadge);
      }

      const headerText = el("div", { className: "pageSearchResultHeaderText" });
      const title = el("div", { className: "pageSearchResultTitle" });
      title.textContent = result.title || getSafeUiText(i18n.pageSearch, localization.defaults.pageSearch);
      headerText.appendChild(title);
      if (result.meta) {
        const meta = el("div", { className: "pageSearchResultMeta" });
        meta.textContent = result.meta;
        headerText.appendChild(meta);
      }
      header.appendChild(headerText);
      item.appendChild(header);

      const snippet = el("div", { className: "pageSearchResultSnippet" });
      if (result.snippet.prefix) snippet.appendChild(document.createTextNode(result.snippet.prefix));
      const match = el("span", { className: "pageSearchResultMatch" });
      match.textContent = result.snippet.match;
      snippet.appendChild(match);
      if (result.snippet.suffix) snippet.appendChild(document.createTextNode(result.snippet.suffix));
      item.appendChild(snippet);

      pageSearchResultsEl.appendChild(item);
    });
  }

  function renderPageSearchSuggestions() {
    if (!(pageSearchSuggestionsEl instanceof HTMLElement)) return;
    pageSearchSuggestionsEl.textContent = "";
    if (!pageSearchShowingSuggestions) {
      pageSearchSuggestionsEl.hidden = true;
      return;
    }

    const suggestions = getVisiblePageSearchSuggestions();
    pageSearchSuggestionsEl.hidden = false;
    if (suggestions.length === 0) {
      const empty = el("div", { className: "pageSearchEmpty" });
      empty.textContent = getSafeUiText(i18n.pageSearchNoHistory, localization.defaults.pageSearchNoHistory);
      pageSearchSuggestionsEl.appendChild(empty);
      return;
    }

    suggestions.forEach((entry, index) => {
      const item = el("div", { className: "pageSearchResult pageSearchSuggestion" });
      if (index === activePageSearchSuggestionIndex) item.classList.add("pageSearchResult-active");
      item.addEventListener("click", () => {
        activatePageSearchSuggestion(index);
      });
      const main = el("button", { type: "button", className: "pageSearchSuggestionMain" });

      const header = el("div", { className: "pageSearchResultHeader" });
      const headerText = el("div", { className: "pageSearchResultHeaderText" });
      const title = el("div", { className: "pageSearchResultTitle" });
      title.textContent = entry.queryInput;
      headerText.appendChild(title);
      header.appendChild(headerText);
      main.appendChild(header);
      item.appendChild(main);

      const remove = el("button", { type: "button", className: "pageSearchSuggestionRemove" });
      const removeLabel = getSafeUiText(i18n.pageSearchRemoveHistory, localization.defaults.pageSearchRemoveHistory);
      remove.title = removeLabel;
      remove.setAttribute("aria-label", removeLabel);
      remove.innerHTML = TRASH_ICON_SVG;
      remove.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        removePageSearchHistoryCandidate(entry);
      });
      item.appendChild(remove);
      pageSearchSuggestionsEl.appendChild(item);
    });
  }

  function hidePageSearchSuggestions() {
    pageSearchShowingSuggestions = false;
    activePageSearchSuggestionIndex = -1;
    renderPageSearchSuggestions();
  }

  function updatePageSearchSuggestionsAfterInput() {
    const suggestions = getVisiblePageSearchSuggestions();
    const query = getCurrentPageSearchQuery();
    if (query && suggestions.length === 0) {
      hidePageSearchSuggestions();
      return;
    }
    activePageSearchSuggestionIndex = suggestions.length > 0 ? 0 : -1;
    renderPageSearchSuggestions();
  }

  function getVisiblePageSearchSuggestions() {
    const query = getCurrentPageSearchQuery().toLowerCase();
    const entries = Array.isArray(pageSearchHistoryCandidates) ? pageSearchHistoryCandidates : [];
    const filtered = query
      ? entries.filter((entry) => String(entry.queryInput || "").toLowerCase().includes(query))
      : entries;
    return filtered.slice(0, MAX_PAGE_SEARCH_HISTORY_CANDIDATES);
  }

  function showPageSearchSuggestions() {
    if (!isPageSearchOpen()) return;
    const suggestions = getVisiblePageSearchSuggestions();
    const query = getCurrentPageSearchQuery();
    pageSearchShowingSuggestions = suggestions.length > 0 || !query;
    activePageSearchSuggestionIndex = pageSearchShowingSuggestions ? 0 : -1;
    renderPageSearchSuggestions();
  }

  function isPageSearchSuggestionInteractionTarget(target) {
    if (!(target instanceof Element)) return false;
    if (pageSearchInputEl instanceof HTMLElement && pageSearchInputEl.contains(target)) return true;
    if (pageSearchSuggestionsEl instanceof HTMLElement && pageSearchSuggestionsEl.contains(target)) return true;
    return false;
  }

  function movePageSearchSuggestion(delta) {
    const suggestions = getVisiblePageSearchSuggestions();
    if (suggestions.length === 0) return;
    const current = activePageSearchSuggestionIndex >= 0 ? activePageSearchSuggestionIndex : 0;
    activePageSearchSuggestionIndex = Math.max(0, Math.min(suggestions.length - 1, current + delta));
    renderPageSearchSuggestions();
  }

  function activatePageSearchSuggestion(index) {
    const suggestions = getVisiblePageSearchSuggestions();
    if (suggestions.length === 0) return false;
    const safeIndex = Math.max(0, Math.min(index, suggestions.length - 1));
    const entry = suggestions[safeIndex];
    if (!entry || !(pageSearchInputEl instanceof HTMLInputElement)) return false;
    pageSearchInputEl.value = String(entry.queryInput || "");
    hidePageSearchSuggestions();
    refreshPageSearchResults({ preserveIndex: false, reveal: false, expandThinking: true });
    commitCurrentPageSearchQuery();
    suppressNextPageSearchFocusSuggestions = true;
    pageSearchInputEl.focus();
    return true;
  }

  function removePageSearchHistoryCandidate(entry) {
    if (!entry || typeof entry.queryInput !== "string") return;
    const key = typeof entry.key === "string" ? entry.key : "";
    if (!key) return;
    pageSearchHistoryCandidates = pageSearchHistoryCandidates.filter((candidate) => {
      const candidateKey = candidate && typeof candidate.key === "string" ? candidate.key : "";
      return candidateKey !== key;
    });
    reconcileCommittedPageSearchHistory();
    vscode.postMessage({ type: "removePageSearchHistory", queryInput: entry.queryInput });
    if (pageSearchShowingSuggestions) renderPageSearchSuggestions();
  }

  function reconcileCommittedPageSearchHistory() {
    const committed = lastCommittedPageSearchHistory;
    if (!committed) return;
    const candidates = Array.isArray(pageSearchHistoryCandidates) ? pageSearchHistoryCandidates : [];
    const stillPresent = candidates.some((entry) => {
      return entry && entry.queryInput === committed.queryInput;
    });
    if (!stillPresent) lastCommittedPageSearchHistory = null;
  }

  function commitCurrentPageSearchQuery() {
    const queryInput = getCurrentPageSearchQuery();
    if (!queryInput) return;
    if (!compilePageSearchQuery(queryInput, pageSearchCaseSensitive)) return;
    if (
      lastCommittedPageSearchHistory &&
      lastCommittedPageSearchHistory.queryInput === queryInput
    ) {
      return;
    }
    lastCommittedPageSearchHistory = { queryInput };
    vscode.postMessage({ type: "savePageSearchHistory", queryInput });
  }

  function compilePageSearchQuery(rawInput, caseSensitive) {
    const core = getPageSearchCore();
    return core ? core.compileQuery(rawInput, caseSensitive === true) : null;
  }

  function getPageSearchInvalidMessage(rawInput) {
    const core = getPageSearchCore();
    if (core && core.getInvalidKind(rawInput) === "regex") {
      return getSafeUiText(i18n.pageSearchInvalidRegex, localization.defaults.pageSearchInvalidRegex);
    }
    return getSafeUiText(i18n.pageSearchInvalidQuery, localization.defaults.pageSearchInvalidQuery);
  }

  function getPageSearchCore() {
    const core = window.CHV_PAGE_SEARCH;
    return core && typeof core.compileQuery === "function" && typeof core.getInvalidKind === "function" ? core : null;
  }

  function getElementText(node) {
    return node instanceof HTMLElement && typeof node.textContent === "string" ? node.textContent.trim() : "";
  }

  function updatePageSearchStatus() {
    if (!(pageSearchCountEl instanceof HTMLElement)) return;
    const total = pageSearchResults.length;
    const currentIndex = activePageSearchResultIndex >= 0 ? activePageSearchResultIndex : 0;
    if (btnPageSearchPrev instanceof HTMLButtonElement) btnPageSearchPrev.disabled = total <= 1 || currentIndex <= 0;
    if (btnPageSearchNext instanceof HTMLButtonElement) {
      btnPageSearchNext.disabled = total <= 1 || currentIndex >= total - 1;
    }
    if (total === 0) {
      pageSearchCountEl.textContent = "0/0";
      return;
    }
    const current = currentIndex + 1;
    pageSearchCountEl.textContent = `${current}/${total}`;
  }

  function appendCwdMetaLines(metaLines, meta) {
    if (!meta) return;
    const cwd = typeof meta.cwd === "string" ? meta.cwd : "";
    const displayCwd = typeof meta.displayCwd === "string" ? meta.displayCwd : "";
    if (cwd && displayCwd && cwd !== displayCwd) {
      if (getEffectivePathMode() === "relocated") {
        metaLines.push(formatTemplate(i18n.metaCwd || localization.defaults.metaCwd, displayCwd));
        metaLines.push(`${i18n.originalCwd || localization.defaults.originalCwd}: ${cwd}`);
      } else {
        metaLines.push(formatTemplate(i18n.metaCwd || localization.defaults.metaCwd, cwd));
        metaLines.push(`${i18n.relocatedCwd || localization.defaults.relocatedCwd}: ${displayCwd}`);
      }
      return;
    }
    if (cwd) metaLines.push(formatTemplate(i18n.metaCwd || localization.defaults.metaCwd, cwd));
  }

  function renderSessionMetadata(metaLines) {
    if (!(metaEl instanceof HTMLElement)) return;
    if (metaLines.length > 0) {
      const overview = el("div", { className: "sessionMetaOverview" });
      overview.textContent = metaLines.join(" | ");
      metaEl.appendChild(overview);
    }

    const snapshot = sessionInfoSnapshot;
    if (!snapshot) return;
    if (snapshot.sessionId) {
      appendSessionInfoRow({
        label: i18n.sessionId,
        value: snapshot.sessionId,
        title: snapshot.sessionId,
        actions: [
          {
            type: "copySessionId",
            label: i18n.copySessionIdTooltip,
            icon: COPY_ICON_SVG,
          },
        ],
        snapshot,
      });
    }
    appendSessionInfoRow({
      label: i18n.sessionFile,
      value: snapshot.fileName,
      title: snapshot.filePath,
      actions: [
        {
          type: "copySessionFilePath",
          label: i18n.copySessionFilePathTooltip,
          icon: COPY_ICON_SVG,
        },
        {
          type: "revealSessionFile",
          label: i18n.revealSessionFileTooltip,
          icon: REVEAL_FILE_ICON_SVG,
        },
      ],
      snapshot,
    });
  }

  function renderCurrentSessionMetadata() {
    if (!(metaEl instanceof HTMLElement)) return;
    if (!model) {
      if (metaEl.childNodes.length > 0) metaEl.textContent = "";
      sessionMetadataPresentationKey = "";
      return;
    }
    const metaLines = [];
    if (model.meta && model.meta.timestampIso) metaLines.push(formatTemplate(i18n.metaStart || localization.defaults.metaStart, formatIsoYmdHm(model.meta.timestampIso)));
    appendCwdMetaLines(metaLines, model.meta);
    if (model.meta && model.meta.originator) metaLines.push(formatTemplate(i18n.metaOriginator || localization.defaults.metaOriginator, model.meta.originator));
    if (model.meta && model.meta.cliVersion) metaLines.push(formatTemplate(i18n.metaCli || localization.defaults.metaCli, model.meta.cliVersion));
    if (model.meta && model.meta.modelProvider) metaLines.push(formatTemplate(i18n.metaModelProvider || localization.defaults.metaModelProvider, model.meta.modelProvider));
    if (model.meta && model.meta.source) metaLines.push(formatTemplate(i18n.metaSource || localization.defaults.metaSource, model.meta.source));
    if (model.compressed) metaLines.push(i18n.sessionCompressed);
    if (model.sessionLocation && model.sessionLocation.archiveState === "archived") {
      metaLines.push(i18n.sessionLocationArchived || localization.defaults.sessionLocationArchived);
    }
    const snapshot = sessionInfoSnapshot;
    let nextPresentationKey = "";
    try {
      nextPresentationKey = JSON.stringify({
        version: 1,
        metaLines,
        sessionInfo: snapshot
          ? {
              sessionId: snapshot.sessionId,
              fileName: snapshot.fileName,
              filePath: snapshot.filePath,
            }
          : null,
        labels: {
          sessionId: i18n.sessionId,
          sessionFile: i18n.sessionFile,
          copySessionIdTooltip: i18n.copySessionIdTooltip,
          copySessionFilePathTooltip: i18n.copySessionFilePathTooltip,
          revealSessionFileTooltip: i18n.revealSessionFileTooltip,
        },
      });
    } catch (_error) {
      // Invalid metadata inputs must fall back to rebuilding the small metadata region.
    }
    if (nextPresentationKey && nextPresentationKey === sessionMetadataPresentationKey) return;
    metaEl.textContent = "";
    sessionMetadataPresentationKey = "";
    renderSessionMetadata(metaLines);
    sessionMetadataPresentationKey = nextPresentationKey;
  }

  function hasSameSessionInfoPresentation(left, right) {
    if (left === right) return true;
    if (!left || !right) return false;
    return (
      left.sessionId === right.sessionId &&
      left.fileName === right.fileName &&
      left.filePath === right.filePath
    );
  }

  function appendSessionInfoRow(options) {
    const label = typeof options?.label === "string" ? options.label.trim() : "";
    const value = typeof options?.value === "string" ? options.value : "";
    const title = typeof options?.title === "string" ? options.title : "";
    const snapshot = options?.snapshot;
    if (!label || !value || !snapshot || !(metaEl instanceof HTMLElement)) return;

    const row = el("div", { className: "sessionInfoRow" });
    const labelEl = el("span", { className: "sessionInfoLabel" });
    labelEl.textContent = `${label}:`;
    row.appendChild(labelEl);

    const valueEl = el("span", { className: "sessionInfoValue" });
    valueEl.textContent = value;
    if (title) valueEl.title = title;
    row.appendChild(valueEl);

    const actionsEl = el("span", { className: "sessionInfoActions" });
    for (const action of Array.isArray(options.actions) ? options.actions : []) {
      const actionLabel = typeof action?.label === "string" ? action.label.trim() : "";
      if (!actionLabel) continue;
      const button = el("button", {
        type: "button",
        className: "sessionInfoActionButton",
        title: actionLabel,
      });
      button.setAttribute("aria-label", actionLabel);
      button.innerHTML = action.icon;
      button.addEventListener("click", () => {
        const revision = sessionInfoSnapshot?.revision;
        if (!Number.isSafeInteger(revision) || revision <= 0) return;
        vscode.postMessage({
          type: action.type,
          revision,
        });
      });
      actionsEl.appendChild(button);
    }
    if (actionsEl.childElementCount > 0) row.appendChild(actionsEl);
    metaEl.appendChild(row);
  }

  function requestRenderAfterCurrent(callback) {
    if (typeof callback === "function") renderAfterCurrentCallbacks.push(callback);
    if (renderAfterCurrentFrame) return;
    renderAfterCurrentFrame = requestAnimationFrame(() => {
      renderAfterCurrentFrame = 0;
      render();
      flushRenderAfterCurrentCallbacks();
    });
  }

  function renderOrRequestAfterCurrent(callback) {
    if (renderDepth > 0) {
      requestRenderAfterCurrent(callback);
      return;
    }
    render();
    if (typeof callback === "function") callback();
  }

  function cancelRenderAfterCurrent() {
    if (renderAfterCurrentFrame) {
      cancelAnimationFrame(renderAfterCurrentFrame);
      renderAfterCurrentFrame = 0;
    }
    renderAfterCurrentCallbacks = [];
  }

  function flushRenderAfterCurrentCallbacks() {
    const callbacks = renderAfterCurrentCallbacks;
    renderAfterCurrentCallbacks = [];
    for (const callback of callbacks) {
      try {
        callback();
      } catch (_error) {
        // Ignore post-render restoration failures so a stale anchor cannot break the view.
      }
    }
  }

  function render({ refreshPageSearch = true } = {}) {
    if (renderDepth > 0) {
      requestRenderAfterCurrent();
      return;
    }
    renderDepth += 1;
    try {
    clearMessageFoldContext();
    middleClickMessageFold = null;
    hideTurnQuotaTooltip();
    closeBranchOccurrenceMenu();
    if (lazyImageObserver) lazyImageObserver.disconnect();
    if (lazyMermaidObserver) lazyMermaidObserver.disconnect();
    mermaidRenderGeneration += 1;
    mermaidModelByElement = new WeakMap();
    mermaidModelsByKey = new Map();
    mermaidSearchRecordsByKey = new Map();
    resetDeferredRenderWork({ nextGeneration: true });
    prepareTimeGuideForTimelineRender();
    timelineEl.textContent = "";
    stickyUserRows = [];
    activeStickyUserKey = null;
    hideStickyUserOverlay();
    pageSearchMatches = [];
    pageSearchResults = [];
    activePageSearchResultIndex = -1;
    patchEntrySummaryById.clear();
    document.body.classList.toggle("chatTimeGuideEnabled", timeGuideEnabled === true);
    if (!model) {
      if (isMermaidPaneOpen()) closeMermaidPane({ restoreFocus: false });
      clearSessionAnnotationHeader();
      renderCurrentSessionMetadata();
      currentTurnSummaryById = new Map();
      currentTurnQuotaById = new Map();
      resetRunningTurnIndicators();
      scheduleStickyUserOverlayUpdate();
      return;
    }

    renderAnnotationHeader(model.annotation);

    renderCurrentSessionMetadata();

    const items = Array.isArray(model.items) ? model.items : [];
    // Build navigation metadata between messages before rendering.
    messageNavMap = buildMessageNavMap(items);
    patchGroupNavMap = buildPatchGroupNavMap(items);
    const turnTimelineEnabled = isTurnTimelineEnabled();
    const turnTimelineLive = isTurnTimelineLive();
    const turnSummaryById = turnTimelineEnabled ? buildTurnSummaryMap(model.turns) : new Map();
    currentTurnQuotaById = turnQuotaWindows.length > 0 && turnTimelineEnabled && model.meta?.historySource === "codex"
      ? buildTurnQuotaMap(items, turnSummaryById)
      : new Map();
    const turnRunKeyByItemIndex = turnTimelineEnabled ? buildTurnRunKeyByItemIndex(items, turnSummaryById) : new Map();
    currentTurnSummaryById = turnSummaryById;
    resetRunningTurnIndicators({ keepFallback: turnTimelineLive });
    const useStickyUserPrompt = stickyUserPromptEnabled === true;
    const renderedEntries = [];
    const { cardsByAnchor, recordsByIndex } = prepareAntigravityTurnChanges(items);
    let pendingThinkingMs = null;
    let pendingThinkingTurnId = "";
    for (const [itemIndex, item] of items.entries()) {
      if (!item || typeof item !== "object") continue;
      const rawTurnId = getTimelineItemTurnId(item);
      const thinkingTurnId = normalizeTurnId(item.turnId);
      // Recompute per render, stopping at request and turn boundaries even in details mode.
      if ((pendingThinkingTurnId && thinkingTurnId && pendingThinkingTurnId !== thinkingTurnId) ||
          (item.type === "message" && item.role !== "assistant") ||
          item.type === "claudeQueuedInput" || item.type === "crossSessionMessage" || item.type === "taskNotification" ||
          (item.type === "antigravityProgress" && item.kind === "queuedInput") ||
          item.type === "protocolContext" || (item.type === "systemEvent" && item.kind === "requestInterrupted")) {
        pendingThinkingMs = null;
        pendingThinkingTurnId = "";
      }
      const hasThinkingDuration = item.type === "claudeProgress" || item.type === "antigravityProgress" &&
        (item.kind === "thinking" || item.kind === "redactedThinking");
      if (hasThinkingDuration) {
        pendingThinkingMs = addClaudeThinkingDuration(pendingThinkingMs, item.durationMs);
        if (thinkingTurnId) pendingThinkingTurnId = thinkingTurnId;
      }
      const rendered = renderItem(item, itemIndex);
      if (rendered) {
        const records = recordsByIndex.get(itemIndex);
        if (!records && pendingThinkingMs !== null && (hasThinkingDuration ||
            (item.type === "message" && item.role === "assistant") || item.type === "tool" || item.type === "patchGroup")) {
          appendClaudeThinkingDuration(rendered, pendingThinkingMs);
          pendingThinkingMs = null;
          pendingThinkingTurnId = "";
        }
        const turn = rawTurnId ? turnSummaryById.get(rawTurnId) : null;
        const emptyActiveCandidate = isBasicModeEmptyActiveTurnCandidate(turn, rawTurnId);
        const turnId = turn && !emptyActiveCandidate ? rawTurnId : "";
        if (!turnId && rendered instanceof HTMLElement) delete rendered.dataset.turnId;
        const turnRunKey = turnId ? turnRunKeyByItemIndex.get(itemIndex) || `run-${itemIndex}` : "";
        if (records) records.appendChild(rendered);
        else renderedEntries.push({ item, itemIndex, rendered, turnId, turn, turnRunKey });
      }
      const nativeCard = cardsByAnchor.get(itemIndex);
      if (nativeCard) {
        const turn = turnSummaryById.get(nativeCard.id);
        const turnId = turn ? nativeCard.id : "";
        const turnRunKey = turnId ? turnRunKeyByItemIndex.get(itemIndex) || `run-${itemIndex}` : "";
        if (turnId) nativeCard.row.dataset.turnId = turnId;
        renderedEntries.push({
          item: { type: "antigravityTurnFileChanges" }, itemIndex,
          rendered: nativeCard.row, turnId, turn, turnRunKey,
        });
      }
    }
    const liveRunningTurnId = turnTimelineLive ? normalizeTurnId(model && model.liveRunningTurnId) : "";
    const liveRunningTurn = liveRunningTurnId ? turnSummaryById.get(liveRunningTurnId) : null;
    const runningActivityState = buildRunningTurnActivityState(liveRunningTurn, liveRunningTurnId);
    const runningAnchorEntry = findRunningTurnAnchorEntry(renderedEntries, liveRunningTurnId);
    let runningAnchorInserted = false;
    let currentTurnBlock = null;
    let currentTurnBlockKey = "";
    let currentTurnSection = null;
    for (const [entryIndex, entry] of renderedEntries.entries()) {
      const { item, rendered, turnId, turn, turnRunKey } = entry;
      const turnBlockKey = turnId ? `${turnId}:${turnRunKey || "run"}` : "";
      const nextTurnId = getNextRenderedTurnId(renderedEntries, entryIndex);
      const isTurnStart = !!turnId && currentTurnBlockKey !== turnBlockKey;
      if (!turnId) {
        currentTurnBlock = null;
        currentTurnBlockKey = "";
        currentTurnSection = null;
        timelineEl.appendChild(rendered);
        continue;
      }

      if (isTurnStart) {
        currentTurnBlock = createTurnBlock(turn, turnId, turnRunKey);
        currentTurnBlock.appendChild(renderTurnStartMarker(turn, turnId, turnRunKey));
        timelineEl.appendChild(currentTurnBlock);
        currentTurnBlockKey = turnBlockKey;
        currentTurnSection = null;
      }

      const turnContainer = currentTurnBlock || timelineEl;
      if (!useStickyUserPrompt) {
        turnContainer.appendChild(rendered);
        runningAnchorInserted = appendRunningTurnAnchorAfterEntry(
          turnContainer,
          entry,
          runningAnchorEntry,
          runningAnchorInserted,
          runningActivityState,
        );
        runningAnchorInserted = appendIndependentRunningTurnAnchorIfNeeded(
          turnContainer,
          entry,
          liveRunningTurnId,
          runningAnchorEntry,
          runningAnchorInserted,
          nextTurnId,
          runningActivityState,
        );
        if (appendTurnEndMarkerIfNeeded(turnContainer, turn, turnId, nextTurnId, turnRunKey)) {
          currentTurnBlock = null;
          currentTurnBlockKey = "";
        }
        continue;
      }

      if (isStickyUserTurnStart(item)) {
        currentTurnSection = createChatTurnSection("user");
        currentTurnSection.appendChild(rendered);
        turnContainer.appendChild(currentTurnSection);
        const wasRunningAnchorInserted = runningAnchorInserted;
        runningAnchorInserted = appendRunningTurnAnchorAfterEntry(
          turnContainer,
          entry,
          runningAnchorEntry,
          runningAnchorInserted,
          runningActivityState,
        );
        if (!wasRunningAnchorInserted && runningAnchorInserted) currentTurnSection = null;
        const wasIndependentAnchorInserted = runningAnchorInserted;
        runningAnchorInserted = appendIndependentRunningTurnAnchorIfNeeded(
          turnContainer,
          entry,
          liveRunningTurnId,
          runningAnchorEntry,
          runningAnchorInserted,
          nextTurnId,
          runningActivityState,
        );
        if (!wasIndependentAnchorInserted && runningAnchorInserted) currentTurnSection = null;
        if (appendTurnEndMarkerIfNeeded(turnContainer, turn, turnId, nextTurnId, turnRunKey)) {
          currentTurnSection = null;
          currentTurnBlock = null;
          currentTurnBlockKey = "";
        }
        continue;
      }

      if (!currentTurnSection) {
        currentTurnSection = createChatTurnSection("prelude");
        turnContainer.appendChild(currentTurnSection);
      }
      currentTurnSection.appendChild(rendered);
      const wasRunningAnchorInserted = runningAnchorInserted;
      runningAnchorInserted = appendRunningTurnAnchorAfterEntry(
        turnContainer,
        entry,
        runningAnchorEntry,
        runningAnchorInserted,
        runningActivityState,
      );
      if (!wasRunningAnchorInserted && runningAnchorInserted) currentTurnSection = null;
      const wasIndependentAnchorInserted = runningAnchorInserted;
      runningAnchorInserted = appendIndependentRunningTurnAnchorIfNeeded(
        turnContainer,
        entry,
        liveRunningTurnId,
        runningAnchorEntry,
        runningAnchorInserted,
        nextTurnId,
        runningActivityState,
      );
      if (!wasIndependentAnchorInserted && runningAnchorInserted) currentTurnSection = null;
      if (appendTurnEndMarkerIfNeeded(turnContainer, turn, turnId, nextTurnId, turnRunKey)) {
        currentTurnSection = null;
        currentTurnBlock = null;
        currentTurnBlockKey = "";
      }
    }
    if (!runningAnchorInserted && turnTimelineLive && liveRunningTurnId && liveRunningTurn) {
      runningAnchorInserted = appendMinimalRunningTurnBlock(liveRunningTurn, liveRunningTurnId, runningActivityState);
    }
    if (turnTimelineLive) {
      syncRunningTurnFallbackChip(liveRunningTurn, liveRunningTurnId, runningActivityState);
      syncRunningTurnElapsedTimer();
    } else {
      resetRunningTurnIndicators({ keepFallback: false });
    }
    if (timelineEl.childElementCount === 0 && Array.isArray(model.items)) {
      appendEmptyTimelineCard(showDetails ? null : getDetailsOnlyTimelineNotice(items));
    }
    if (pendingQuestion) renderQuestionPresentation();
    refreshStickyUserRows();
    schedulePatchLayoutSync();
    updateTimeGuide({ afterPaint: true, rebuildItems: true });
    scheduleStickyUserOverlayUpdate();
    syncPageSearchRoleFilters({ reset: false });
    if (isPageSearchOpen()) {
      if (refreshPageSearch) refreshPageSearchResults(consumePendingPageSearchRefreshOptions());
    } else {
      renderPageSearchResults();
      updatePageSearchStatus();
    }
    syncMermaidPaneAfterTimelineRender();
    commitCurrentSessionDataRenderKey();
    } finally {
      renderDepth = Math.max(0, renderDepth - 1);
    }
  }

  function buildTurnSummaryMap(turns) {
    const out = new Map();
    if (!Array.isArray(turns)) return out;
    for (const turn of turns) {
      const id = normalizeTurnId(turn && turn.id);
      if (!id) continue;
      out.set(id, turn);
    }
    return out;
  }

  function isBasicModeEmptyActiveTurnCandidate(turn, fallbackTurnId) {
    if (isTurnTimelineLive()) return false;
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!turnId || !turn || typeof turn !== "object") return false;
    const itemCount = typeof turn.itemCount === "number" && Number.isFinite(turn.itemCount) ? Math.max(0, Math.floor(turn.itemCount)) : 0;
    return itemCount === 0;
  }

  function buildTurnRunKeyByItemIndex(items, turnSummaryById) {
    const out = new Map();
    if (!Array.isArray(items) || !(turnSummaryById instanceof Map)) return out;
    let currentTurnId = "";
    let currentRunKey = "";
    for (const [itemIndex, item] of items.entries()) {
      const rawTurnId = normalizeTurnId(item && item.turnId);
      const turnId = rawTurnId && turnSummaryById.has(rawTurnId) ? rawTurnId : "";
      if (!turnId) {
        currentTurnId = "";
        currentRunKey = "";
        continue;
      }
      if (turnId !== currentTurnId) {
        currentTurnId = turnId;
        currentRunKey = buildStableTurnRunKey(turnId, item, itemIndex);
      }
      out.set(itemIndex, currentRunKey);
    }
    return out;
  }

  function buildStableTurnRunKey(turnId, item, itemIndex) {
    const cardKey = buildTimelineCardKey(item, itemIndex);
    const signature = `${normalizeTurnId(turnId)}\n${cardKey || `item:${itemIndex}`}`;
    return `run-${stableStringHash(signature)}`;
  }

  function getTimelineItemTurnId(item) {
    if (!isTurnTimelineEnabled()) return "";
    return normalizeTurnId(item && item.turnId);
  }

  function normalizeTurnId(value) {
    if (typeof value !== "string") return "";
    return value.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 256);
  }

  function normalizeTurnRunKey(value) {
    if (typeof value !== "string") return "";
    return value.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
  }

  function getTurnSummaryById(turnId) {
    const normalizedTurnId = normalizeTurnId(turnId);
    return normalizedTurnId ? currentTurnSummaryById.get(normalizedTurnId) || null : null;
  }

  function canCollapseTurn(turn, fallbackTurnId) {
    if (!isTurnTimelineEnabled()) return false;
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!turnId || isLiveRunningTurn(turn, turnId)) return false;
    const status = normalizeTurnDisplayStatus((turn && turn.displayStatus) || (turn && turn.status));
    return status === "completed";
  }

  function isTurnManuallyCollapsed(turnId) {
    const normalizedTurnId = normalizeTurnId(turnId);
    return !!(normalizedTurnId && collapsedTurnIds.has(normalizedTurnId));
  }

  function isTurnTemporarilyExpandedForSearch(turnId) {
    return isTurnTimelineEnabled() && pageSearchTemporaryTurnExpansionActive && isTurnManuallyCollapsed(turnId);
  }

  function isTurnCollapsed(turn, fallbackTurnId) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!canCollapseTurn(turn, turnId)) return false;
    if (isTurnTemporarilyExpandedForSearch(turnId)) return false;
    return isTurnManuallyCollapsed(turnId);
  }

  function setTurnCollapsed(turnId, collapsed, options = {}) {
    if (!isTurnTimelineEnabled()) return false;
    const normalizedTurnId = normalizeTurnId(turnId);
    if (!normalizedTurnId) return false;
    const turn = getTurnSummaryById(normalizedTurnId);
    if (!canCollapseTurn(turn, normalizedTurnId)) return false;
    const anchor = captureTurnToggleScrollAnchor(normalizedTurnId, options.runKey);
    const changed = withPageSearchContentMutation(
      () => {
        const before = collapsedTurnIds.has(normalizedTurnId);
        if (collapsed) collapsedTurnIds.add(normalizedTurnId);
        else collapsedTurnIds.delete(normalizedTurnId);
        return before !== collapsedTurnIds.has(normalizedTurnId);
      },
      { refreshOptions: buildActivePageSearchRefreshOptions({ preserveIndex: true, reveal: false }) },
    );
    if (!changed) return false;
    const restore = () => restoreCapturedTurnToggleScrollAnchor(anchor);
    renderOrRequestAfterCurrent(restore);
    return true;
  }

  function captureTurnToggleScrollAnchor(turnId, runKey) {
    const root = getScrollRoot();
    if (!(root instanceof HTMLElement)) return null;
    const normalizedTurnId = normalizeTurnId(turnId);
    if (!normalizedTurnId || !(timelineEl instanceof HTMLElement)) return null;
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    const runSelector = normalizedRunKey ? `[data-turn-run-key="${cssEscape(normalizedRunKey)}"]` : "";
    const marker = timelineEl.querySelector(
      `.turnStartMarker[data-turn-id="${cssEscape(normalizedTurnId)}"]${runSelector}, .turnCollapsedSummaryMarker[data-turn-id="${cssEscape(normalizedTurnId)}"]${runSelector}`,
    );
    if (!(marker instanceof HTMLElement)) return null;
    const rootRect = root.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    return {
      turnId: normalizedTurnId,
      runKey: normalizedRunKey,
      offsetTop: markerRect.top - rootRect.top,
    };
  }

  function restoreCapturedTurnToggleScrollAnchor(anchor) {
    if (!anchor || !anchor.turnId) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const root = getScrollRoot();
        if (!(root instanceof HTMLElement) || !(timelineEl instanceof HTMLElement)) return;
        const normalizedRunKey = normalizeTurnRunKey(anchor.runKey);
        const runSelector = normalizedRunKey ? `[data-turn-run-key="${cssEscape(normalizedRunKey)}"]` : "";
        const marker = timelineEl.querySelector(
          `.turnStartMarker[data-turn-id="${cssEscape(anchor.turnId)}"]${runSelector}, .turnCollapsedSummaryMarker[data-turn-id="${cssEscape(anchor.turnId)}"]${runSelector}`,
        );
        if (!(marker instanceof HTMLElement)) return;
        const rootRect = root.getBoundingClientRect();
        const markerRect = marker.getBoundingClientRect();
        const nextOffsetTop = markerRect.top - rootRect.top;
        const delta = nextOffsetTop - anchor.offsetTop;
        if (Number.isFinite(delta) && Math.abs(delta) > 0.5) {
          root.scrollTop += delta;
        }
      });
    });
  }

  function ensureTurnExpandedForReveal(turnId, options = {}) {
    if (!isTurnTimelineEnabled()) return false;
    const normalizedTurnId = normalizeTurnId(turnId);
    if (!normalizedTurnId || !collapsedTurnIds.has(normalizedTurnId)) return false;
    const turn = getTurnSummaryById(normalizedTurnId);
    if (!canCollapseTurn(turn, normalizedTurnId)) {
      collapsedTurnIds.delete(normalizedTurnId);
      return false;
    }
    collapsedTurnIds.delete(normalizedTurnId);
    if (options.render !== false) render();
    return true;
  }

  function getTurnIdForItemIndex(itemIndex) {
    const safeIndex = Number.isFinite(Number(itemIndex)) ? Math.max(0, Math.floor(Number(itemIndex))) : -1;
    const items = model && Array.isArray(model.items) ? model.items : [];
    return safeIndex >= 0 ? getTimelineItemTurnId(items[safeIndex]) : "";
  }

  function getTurnIdForMessageIndex(messageIndex) {
    const safeMessageIndex = Number.isFinite(Number(messageIndex)) ? Math.max(0, Math.floor(Number(messageIndex))) : -1;
    if (safeMessageIndex < 0 || !model || !Array.isArray(model.items)) return "";
    for (const item of model.items) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "message" && item.messageIndex === safeMessageIndex) return getTimelineItemTurnId(item);
    }
    return "";
  }

  function getTurnIdForPatchEntryId(entryId) {
    const normalizedEntryId = typeof entryId === "string" ? entryId.trim() : "";
    if (!normalizedEntryId || !model || !Array.isArray(model.items)) return "";
    for (const item of model.items) {
      if (!item || item.type !== "patchGroup" || !Array.isArray(item.entries)) continue;
      const hasEntry = item.entries.some((entry) => entry && entry.id === normalizedEntryId);
      if (hasEntry) return getTimelineItemTurnId(item);
    }
    return "";
  }

  function getTurnIdForPatchRevealTarget(target) {
    if (!target || !model || !Array.isArray(model.items)) return "";
    const entryTurnId = getTurnIdForPatchEntryId(typeof target.entryId === "string" ? target.entryId : "");
    if (entryTurnId) return entryTurnId;
    if (typeof target.messageIndex === "number") {
      const turnId = getTurnIdForMessageIndex(target.messageIndex);
      if (turnId) return turnId;
    }
    const wantedPaths = [target.filePath, target.movePath].filter((value) => typeof value === "string" && value.trim());
    if (wantedPaths.length === 0) return "";
    for (const item of model.items) {
      if (!item || item.type !== "patchGroup" || !Array.isArray(item.entries)) continue;
      const hasPath = item.entries.some((entry) => {
        const paths = [entry && entry.path, entry && entry.movePath, entry && entry.displayPath, entry && entry.moveDisplayPath];
        return paths.some((pathValue) =>
          wantedPaths.some((wantedPath) => pathMatchesRevealTarget(pathValue || "", wantedPath)),
        );
      });
      if (hasPath) return getTimelineItemTurnId(item);
    }
    return "";
  }

  function getTurnIdForElement(element) {
    if (!(element instanceof Element)) return "";
    const carrier = element.closest("[data-turn-id]");
    return carrier instanceof HTMLElement ? normalizeTurnId(carrier.dataset.turnId) : "";
  }

  function resolveTurnIdForAnchor(anchor) {
    if (!anchor || typeof anchor !== "object" || !model || !Array.isArray(model.items)) return "";
    const directTurnId = normalizeTurnId(anchor.turnId);
    if (isTimelineMarkerScrollAnchor(anchor) && directTurnId) return directTurnId;
    const cardKey = typeof anchor.cardKey === "string" ? anchor.cardKey : "";
    if (cardKey) {
      for (const [itemIndex, item] of model.items.entries()) {
        if (buildTimelineCardKey(item, itemIndex) === cardKey) return getTimelineItemTurnId(item);
      }
    }
    return getTurnIdForItemIndex(anchor.itemIndex) || directTurnId;
  }

  function getNextRenderedTurnId(entries, entryIndex) {
    if (!Array.isArray(entries)) return "";
    for (let i = entryIndex + 1; i < entries.length; i += 1) {
      const next = entries[i];
      if (!next) continue;
      return normalizeTurnId(next.turnId);
    }
    return "";
  }

  function appendTurnEndMarkerIfNeeded(container, turn, fallbackTurnId, nextTurnId, runKey) {
    if (!(container instanceof HTMLElement)) return false;
    const turnEndMarker = renderTurnEndMarkerIfNeeded(turn, fallbackTurnId, nextTurnId, runKey);
    if (!(turnEndMarker instanceof HTMLElement)) return false;
    container.appendChild(turnEndMarker);
    return true;
  }

  function appendMinimalRunningTurnBlock(turn, fallbackTurnId, activityState) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!turnId || !(timelineEl instanceof HTMLElement)) return false;
    const minimalRunKey = "run-live";
    const minimalBlock = createTurnBlock(turn, turnId, minimalRunKey);
    minimalBlock.appendChild(renderTurnStartMarker(turn, turnId, minimalRunKey));
    const anchorRow = renderRunningTurnAnchorRow(turn, turnId, "independent", activityState, minimalRunKey);
    if (anchorRow instanceof HTMLElement) minimalBlock.appendChild(anchorRow);
    timelineEl.appendChild(minimalBlock);
    return true;
  }

  function createTurnBlock(turn, fallbackTurnId, runKey) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    const status = normalizeTurnDisplayStatus(turn && (turn.displayStatus || turn.status));
    const collapsible = canCollapseTurn(turn, turnId);
    const collapsed = isTurnCollapsed(turn, turnId);
    const block = el("div", {
      className: `turnBlock turnBlock-${status}${collapsed ? " turnBlock-collapsed" : ""}`,
    });
    if (turnId) block.dataset.turnId = turnId;
    if (normalizedRunKey) block.dataset.turnRunKey = normalizedRunKey;
    if (turnId) block.id = buildTurnBodyRegionId(turnId, normalizedRunKey);
    block.dataset.turnStatus = status;
    if (collapsible) block.dataset.turnCollapsible = "true";
    if (collapsed) block.dataset.turnCollapsed = "true";
    return block;
  }

  function renderTurnStartMarker(turn, fallbackTurnId, runKey) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    const status = normalizeTurnDisplayStatus(turn && (turn.displayStatus || turn.status));
    const collapsed = isTurnCollapsed(turn, turnId);
    const row = el("div", {
      className: `turnMarker turnStartMarker turnMarker-${status}${collapsed ? " turnCollapsedSummaryMarker" : ""}`,
    });
    if (turnId) row.dataset.turnId = turnId;
    if (normalizedRunKey) row.dataset.turnRunKey = normalizedRunKey;
    row.dataset.turnBoundary = "start";

    const line = el("div", { className: "turnMarkerLine" });
    const main = el("div", { className: `turnMarkerMain${collapsed ? " turnCollapsedSummaryMain" : ""}` });
    let collapsedCountsEl = null;
    main.appendChild(renderTurnControlSlot(turn, turnId, "start"));
    const title = el("span", { className: "turnMarkerTitle" });
    title.textContent = buildTurnNumberLabel(turn, turnId);
    main.appendChild(title);

    const badge = el("span", { className: "turnMarkerBadge turnMarkerBadge-start" });
    badge.textContent = getSafeUiText(i18n.turnStart, localization.defaults.turnStart);
    main.appendChild(badge);

    const startText = buildTurnStartTimestampText(turn);
    if (startText) main.appendChild(el("span", { className: "turnMarkerMeta", textContent: startText }));
    if (collapsed) {
      const endBadge = el("span", { className: "turnMarkerBadge turnMarkerBadge-end" });
      endBadge.textContent = getSafeUiText(i18n.turnEnd, localization.defaults.turnEnd);
      main.appendChild(endBadge);

      const endText = buildTurnEndTimestampText(turn);
      if (endText) main.appendChild(el("span", { className: "turnMarkerMeta", textContent: endText }));

      const durationText = buildTurnCompletedDurationText(turn);
      if (durationText) main.appendChild(el("span", { className: "turnMarkerMeta", textContent: durationText }));

      collapsedCountsEl = renderTurnCounts(turn, turnId, "turnCollapsedSummaryCounts", row, true);
    } else {
      appendTurnCollapseStateBadge(main, turn, turnId);
    }
    line.appendChild(main);
    if (collapsedCountsEl) {
      line.appendChild(collapsedCountsEl);
      line.classList.toggle("turnMarkerLine-hasQuota", collapsedCountsEl.classList.contains("turnMarkerCounts-hasQuota"));
    }
    row.appendChild(line);
    configureTurnMarkerToggle(row, turn, turnId, normalizedRunKey);
    return row;
  }

  function renderTurnEndMarkerIfNeeded(turn, fallbackTurnId, nextTurnId, runKey) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!turnId || nextTurnId === turnId) return null;
    return renderTurnEndMarker(turn, turnId, runKey);
  }

  function renderTurnEndMarker(turn, fallbackTurnId, runKey) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    const status = getTurnEndStatus(turn);
    if (!turnId || !status) return null;
    const row = el("div", { className: `turnMarker turnEndMarker turnMarker-${status}` });
    row.dataset.turnId = turnId;
    if (normalizedRunKey) row.dataset.turnRunKey = normalizedRunKey;
    row.dataset.turnBoundary = "end";

    const line = el("div", { className: "turnMarkerLine" });
    const main = el("div", { className: "turnMarkerMain" });
    main.appendChild(renderTurnControlSlot(turn, turnId, "end"));
    const title = el("span", { className: "turnMarkerTitle" });
    title.textContent = buildTurnNumberLabel(turn, turnId);
    main.appendChild(title);

    const badge = el("span", { className: `turnMarkerBadge turnMarkerBadge-${status}` });
    badge.textContent = getTurnStatusLabel(status);
    main.appendChild(badge);

    const meta = buildTurnEndText(turn);
    if (meta) main.appendChild(el("span", { className: "turnMarkerMeta", textContent: meta }));
    appendTurnCollapseStateBadge(main, turn, turnId);
    line.appendChild(main);

    const countsEl = renderTurnCounts(turn, turnId, "", row);
    if (countsEl) {
      line.appendChild(countsEl);
      line.classList.toggle("turnMarkerLine-hasQuota", countsEl.classList.contains("turnMarkerCounts-hasQuota"));
    }
    row.appendChild(line);
    return row;
  }

  function renderTurnControlSlot(turn, fallbackTurnId, boundary) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const slot = el("span", { className: "turnMarkerControlSlot" });
    slot.setAttribute("aria-hidden", "true");
    if (boundary === "start" && canCollapseTurn(turn, turnId)) {
      slot.appendChild(renderTurnCollapseIcon(turn, turnId));
      return slot;
    }
    slot.appendChild(el("span", { className: "turnMarkerControlSpacer" }));
    return slot;
  }

  function renderTurnCollapseIcon(turn, fallbackTurnId) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const visualCollapsed = isTurnCollapsed(turn, turnId);
    const icon = el("span", { className: "turnCollapseIcon" });
    icon.innerHTML = visualCollapsed ? NAV_RIGHT_ICON_SVG : NAV_DOWN_ICON_SVG;
    icon.setAttribute("aria-hidden", "true");
    return icon;
  }

  function configureTurnMarkerToggle(row, turn, fallbackTurnId, runKey) {
    if (!(row instanceof HTMLElement)) return;
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    if (!canCollapseTurn(turn, turnId)) return;
    const label = buildTurnCollapseActionLabel(turn, turnId);
    row.classList.add("turnMarker-toggle");
    row.dataset.turnToggle = "true";
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.setAttribute("aria-label", label);
    row.setAttribute("aria-expanded", isTurnCollapsed(turn, turnId) ? "false" : "true");
    row.setAttribute("aria-controls", buildTurnBodyRegionId(turnId, normalizedRunKey));
    row.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setTurnCollapsed(turnId, !isTurnManuallyCollapsed(turnId), { runKey: normalizedRunKey });
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
      event.preventDefault();
      event.stopPropagation();
      setTurnCollapsed(turnId, !isTurnManuallyCollapsed(turnId), { runKey: normalizedRunKey });
    });
  }

  function buildTurnCollapseActionLabel(turn, fallbackTurnId) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const manualCollapsed = isTurnManuallyCollapsed(turnId);
    const sequenceNumber = getTurnSequenceNumber(turn);
    const turnLabel = sequenceNumber > 0 ? String(sequenceNumber) : buildTurnNumberLabel(turn, turnId);
    return manualCollapsed
      ? formatTemplate(getSafeUiText(i18n.turnExpand, localization.defaults.turnExpand), turnLabel)
      : formatTemplate(getSafeUiText(i18n.turnCollapse, localization.defaults.turnCollapse), turnLabel);
  }

  function buildTurnBodyRegionId(turnId, runKey) {
    const normalizedTurnId = normalizeTurnId(turnId);
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    const safeTurnId = normalizedTurnId.replace(/[^A-Za-z0-9_-]/g, "-") || "unknown";
    const safeRunKey = normalizedRunKey.replace(/[^A-Za-z0-9_-]/g, "-");
    return `turn-body-${safeTurnId}${safeRunKey ? `-${safeRunKey}` : ""}`;
  }

  function appendTurnCollapseStateBadge(container, turn, fallbackTurnId) {
    if (!(container instanceof Element)) return;
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!canCollapseTurn(turn, turnId) || !isTurnManuallyCollapsed(turnId)) return;
    const temporary = isTurnTemporarilyExpandedForSearch(turnId);
    const text = temporary
      ? getSafeUiText(i18n.turnExpandedForSearch, localization.defaults.turnExpandedForSearch)
      : getSafeUiText(i18n.turnCollapsed, localization.defaults.turnCollapsed);
    container.appendChild(
      el("span", {
        className: `turnMarkerBadge turnCollapseStateBadge${temporary ? " turnCollapseStateBadge-search" : ""}`,
        textContent: text,
      }),
    );
  }

  function getTurnEndStatus(turn) {
    const displayStatus = normalizeTurnDisplayStatus(turn && turn.displayStatus);
    if (displayStatus === "running") return "";
    const status = normalizeTurnDisplayStatus((turn && turn.status) || displayStatus);
    return isTerminalTurnEndStatus(status) ? status : "";
  }

  function isTerminalTurnEndStatus(status) {
    return status === "completed" || status === "failed" || status === "interrupted" || status === "rolledBack";
  }

  function normalizeTurnDisplayStatus(value) {
    if (value === "running" || isTerminalTurnEndStatus(value)) return value;
    if (value === "incomplete" || value === "unknown") return value;
    return "unknown";
  }

  function getTurnStatusLabel(status) {
    if (status === "running") return getSafeUiText(i18n.turnRunning, localization.defaults.turnRunning);
    if (status === "completed") return getSafeUiText(i18n.turnCompleted, localization.defaults.turnCompleted);
    if (status === "failed") return getSafeUiText(i18n.turnFailed, localization.defaults.turnFailed);
    if (status === "interrupted") return getSafeUiText(i18n.turnInterrupted, localization.defaults.turnInterrupted);
    if (status === "rolledBack") return getSafeUiText(i18n.turnRolledBack, localization.defaults.turnRolledBack);
    if (status === "incomplete") return getSafeUiText(i18n.turnIncomplete, localization.defaults.turnIncomplete);
    return getSafeUiText(i18n.turnUnknown, localization.defaults.turnUnknown);
  }

  function getTurnSequenceNumber(turn) {
    const value = turn && typeof turn.sequenceNumber === "number" && Number.isFinite(turn.sequenceNumber)
      ? Math.floor(turn.sequenceNumber)
      : 0;
    return value > 0 ? value : 0;
  }

  function buildTurnNumberLabel(turn, fallbackTurnId) {
    const sequenceNumber = getTurnSequenceNumber(turn);
    if (sequenceNumber > 0) {
      return formatTemplate(getSafeUiText(i18n.turnNumberLabel, localization.defaults.turnNumberLabel), sequenceNumber);
    }
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    return turnId
      ? formatTemplate(getSafeUiText(i18n.turnNumberLabel || i18n.turnRangeLabel, localization.defaults.turnNumberLabel), "?")
      : getSafeUiText(i18n.turnLabel, localization.defaults.turnLabel);
  }

  function buildTurnStartTimestampText(turn) {
    const startedAt = typeof (turn && turn.startedAtIso) === "string" ? turn.startedAtIso : "";
    return startedAt ? formatIsoYmdHms(startedAt) : "";
  }

  function buildTurnEndText(turn) {
    const timestamp = buildTurnEndTimestampText(turn);
    const parts = [];
    if (timestamp) parts.push(timestamp);
    const durationText = buildTurnCompletedDurationText(turn);
    if (durationText) parts.push(durationText);
    return parts.join("  ");
  }

  function buildTurnEndTimestampText(turn) {
    const completedAt = typeof (turn && turn.completedAtIso) === "string" ? turn.completedAtIso : "";
    const updatedAt = typeof (turn && turn.updatedAtIso) === "string" ? turn.updatedAtIso : "";
    const timestamp = completedAt || updatedAt;
    return timestamp ? formatIsoYmdHms(timestamp) : "";
  }

  function buildTurnRunningLastActivityText(turn) {
    const updatedAt = typeof (turn && turn.updatedAtIso) === "string" ? turn.updatedAtIso : "";
    const startedAt = typeof (turn && turn.startedAtIso) === "string" ? turn.startedAtIso : "";
    const timestamp = updatedAt || startedAt;
    return timestamp
      ? formatTemplate(getSafeUiText(i18n.turnLastActivity, localization.defaults.turnLastActivity), formatIsoYmdHms(timestamp))
      : "";
  }

  function buildTurnCompletedDurationText(turn) {
    const status = normalizeTurnDisplayStatus(turn && turn.status);
    if (status !== "completed") return "";
    const durationText = buildDurationTextBetweenIso(turn && turn.startedAtIso, turn && turn.completedAtIso);
    return durationText ? formatTemplate(getSafeUiText(i18n.turnDuration, localization.defaults.turnDuration), durationText) : "";
  }

  function buildTurnElapsedText(turn, nowMs = Date.now()) {
    const durationText = buildDurationTextSinceIso(turn && turn.startedAtIso, nowMs);
    return durationText ? formatTemplate(getSafeUiText(i18n.turnElapsed, localization.defaults.turnElapsed), durationText) : "";
  }

  function buildDurationTextBetweenIso(startIso, endIso) {
    const startMs = parseTurnTimestampMs(startIso);
    const endMs = parseTurnTimestampMs(endIso);
    if (startMs === null || endMs === null || endMs < startMs) return "";
    return formatTurnDuration(endMs - startMs);
  }

  function buildDurationTextSinceIso(startIso, nowMs = Date.now()) {
    const startMs = parseTurnTimestampMs(startIso);
    const endMs = Number(nowMs);
    if (startMs === null || !Number.isFinite(endMs)) return "";
    if (endMs < startMs) return "";
    return formatTurnDuration(endMs - startMs);
  }

  function parseTurnTimestampMs(value) {
    if (typeof value !== "string" || !value.trim()) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  function formatTurnDuration(durationMs) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return "";
    const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
    if (totalSeconds < 60) {
      return formatTemplate(getSafeUiText(i18n.turnDurationSeconds, localization.defaults.turnDurationSeconds), totalSeconds);
    }
    const totalMinutes = Math.floor(totalSeconds / 60);
    if (totalMinutes < 60) {
      return formatTemplate(
        getSafeUiText(i18n.turnDurationMinutesSeconds, localization.defaults.turnDurationMinutesSeconds),
        totalMinutes,
        totalSeconds % 60,
      );
    }
    const hours = Math.floor(totalMinutes / 60);
    const minutes = String(totalMinutes % 60).padStart(2, "0");
    return formatTemplate(
      getSafeUiText(i18n.turnDurationHoursMinutesSeconds, localization.defaults.turnDurationHoursMinutesSeconds),
      hours,
      minutes,
      totalSeconds % 60,
    );
  }

  function isLiveRunningTurn(turn, fallbackTurnId) {
    if (!isTurnTimelineLive()) return false;
    const liveTurnId = normalizeTurnId(model && model.liveRunningTurnId);
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    return !!(
      liveTurnId &&
      turnId &&
      liveTurnId === turnId &&
      normalizeTurnDisplayStatus(turn && (turn.displayStatus || turn.status)) === "running"
    );
  }

  function findRunningTurnAnchorEntry(entries, liveRunningTurnId) {
    if (!isTurnTimelineLive()) return null;
    const turnId = normalizeTurnId(liveRunningTurnId);
    if (!turnId || !Array.isArray(entries)) return null;
    let meaningfulCandidate = null;
    let patchGroupCandidate = null;
    for (const entry of entries) {
      if (!entry || entry.turnId !== turnId) continue;
      if (!isRunningTurnAnchorCandidate(entry)) continue;
      if (isPatchGroupRunningTurnAnchorCandidate(entry)) {
        patchGroupCandidate = entry;
        continue;
      }
      meaningfulCandidate = entry;
    }
    return meaningfulCandidate || patchGroupCandidate;
  }

  function isRunningTurnAnchorCandidate(entry) {
    const item = entry && entry.item;
    if (!item || typeof item !== "object") return false;
    if (item.type === "environment") return false;
    return entry.rendered instanceof HTMLElement && entry.rendered.classList.contains("row");
  }

  function isPatchGroupRunningTurnAnchorCandidate(entry) {
    const item = entry && entry.item;
    if (item && item.type === "patchGroup") return true;
    const rendered = entry && entry.rendered;
    return rendered instanceof HTMLElement && rendered.dataset.itemType === "patchGroup";
  }

  function buildRunningTurnActivityState(turn, fallbackTurnId) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!isTurnTimelineLive() || prefersReducedMotion() || !turnId || !isLiveRunningTurn(turn, turnId)) {
      return { flash: false, signature: "", key: "" };
    }
    const key = buildRunningTurnActivityKey(turnId);
    const signature = buildRunningTurnActivitySignature(turn, turnId);
    const previous = runningTurnActivitySignatures.get(key) || "";
    return {
      flash: !!(previous && signature && previous !== signature),
      signature,
      key,
    };
  }

  function buildRunningTurnActivityKey(turnId) {
    const fsPath = model && typeof model.fsPath === "string" ? model.fsPath : "";
    return `${fsPath}\n${normalizeTurnId(turnId)}`;
  }

  function buildRunningTurnActivitySignature(turn, fallbackTurnId) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const updatedAt = typeof (turn && turn.updatedAtIso) === "string" ? turn.updatedAtIso.trim() : "";
    const lastItemIndex = normalizeActivityNumber(turn && turn.lastItemIndex);
    const itemCount = normalizeActivityNumber(turn && turn.itemCount);
    return [turnId, updatedAt, lastItemIndex, itemCount].join("|");
  }

  function normalizeActivityNumber(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? String(Math.max(0, Math.floor(numeric))) : "";
  }

  function trimRunningTurnActivitySignatures() {
    const maxEntries = 64;
    while (runningTurnActivitySignatures.size > maxEntries) {
      const firstKey = runningTurnActivitySignatures.keys().next().value;
      if (!firstKey) break;
      runningTurnActivitySignatures.delete(firstKey);
    }
  }

  function renderRunningTurnChip(turn, fallbackTurnId, placement, activityState) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!isTurnTimelineLive() || !isLiveRunningTurn(turn, turnId)) return null;
    const chip = el("span", { className: `runningTurnChip runningTurnChip-${placement || "anchored"}` });
    chip.dataset.turnId = turnId;
    appendRunningTurnChipContent(chip, turn, turnId);
    applyRunningTurnActivityState(chip, activityState);
    applyRunningTurnChipTooltip(chip, turn, turnId, { includeJumpLabel: false });
    return chip;
  }

  function appendRunningTurnChipContent(container, turn, fallbackTurnId, includeQuota = true) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    container.removeAttribute("aria-describedby");
    container.appendChild(el("span", { className: "runningTurnChipTitle", textContent: buildTurnNumberLabel(turn, turnId) }));
    container.appendChild(
      el("span", {
        className: "runningTurnChipBadge",
        textContent: getSafeUiText(i18n.turnRunning, localization.defaults.turnRunning),
      }),
    );
    const elapsedText = buildTurnElapsedText(turn);
    const startedAt = typeof (turn && turn.startedAtIso) === "string" ? turn.startedAtIso : "";
    if (startedAt) {
      const elapsed = el("span", {
        className: "runningTurnChipElapsed runningTurnChipTime",
        textContent: elapsedText,
      });
      elapsed.dataset.turnStartedAt = startedAt;
      elapsed.dataset.pageSearchIgnore = "true";
      elapsed.dataset.turnElapsedText = elapsedText || "";
      elapsed.dataset.turnElapsedHidden = elapsedText ? "false" : "true";
      if (!elapsedText) {
        elapsed.hidden = true;
        elapsed.setAttribute("aria-hidden", "true");
      }
      container.appendChild(elapsed);
    }
    const activityText = buildTurnRunningLastActivityText(turn);
    if (activityText) {
      container.appendChild(el("span", { className: "runningTurnChipLastActivity runningTurnChipTime", textContent: activityText }));
    }
    const quota = includeQuota ? renderTurnQuotaGroup(turnId, container, container instanceof HTMLButtonElement) : null;
    if (quota) container.appendChild(quota);
    container.classList.toggle("runningTurnChip-hasQuota", !!quota);
  }

  function buildRunningTurnChipTooltip(turn, fallbackTurnId, options = {}) {
    return options.includeJumpLabel ? getSafeUiText(i18n.turnJumpToRunning, localization.defaults.turnJumpToRunning) : "";
  }

  function applyRunningTurnChipTooltip(element, turn, fallbackTurnId, options = {}) {
    if (!(element instanceof HTMLElement)) return;
    element.removeAttribute("title");
    const tooltip = buildRunningTurnChipTooltip(turn, fallbackTurnId, options);
    if (tooltip) element.setAttribute("aria-label", tooltip);
    else element.removeAttribute("aria-label");
  }

  function applyRunningTurnActivityState(element, activityState) {
    if (!(element instanceof HTMLElement)) return;
    if (activityState && activityState.signature) element.dataset.activitySignature = activityState.signature;
    else delete element.dataset.activitySignature;
    restartRunningTurnActivityFlash(element, !!(activityState && activityState.flash));
    if (activityState && activityState.key && activityState.signature) {
      runningTurnActivitySignatures.set(activityState.key, activityState.signature);
      trimRunningTurnActivitySignatures();
    }
  }

  function restartRunningTurnActivityFlash(element, shouldFlash) {
    if (!(element instanceof HTMLElement)) return;
    const hadFlashClass = element.classList.contains("runningTurnChip-flash");
    element.classList.remove("runningTurnChip-flash");
    if (!shouldFlash) return;
    if (hadFlashClass) void element.offsetWidth;
    element.classList.add("runningTurnChip-flash");
  }

  function renderRunningTurnAnchorRow(turn, fallbackTurnId, placement, activityState, runKey) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    const normalizedRunKey = normalizeTurnRunKey(runKey);
    const safePlacement = placement === "independent" ? "independent" : "anchored";
    const chip = renderRunningTurnChip(turn, turnId, safePlacement, activityState);
    if (!(chip instanceof HTMLElement)) return;
    const row = el("div", { className: `runningTurnAnchorRow runningTurnAnchorRow-${safePlacement}` });
    if (turnId) {
      row.dataset.turnId = turnId;
      row.dataset.runningTurnAnchor = "true";
    }
    if (normalizedRunKey) row.dataset.turnRunKey = normalizedRunKey;
    row.appendChild(chip);
    runningTurnAnchorEl = row;
    return row;
  }

  function appendRunningTurnAnchorAfterEntry(parent, entry, runningAnchorEntry, inserted, activityState) {
    if (!isTurnTimelineLive() || inserted || !runningAnchorEntry || entry !== runningAnchorEntry) return inserted;
    if (!(parent instanceof HTMLElement)) return inserted;
    const anchorRow = renderRunningTurnAnchorRow(entry.turn, entry.turnId, "anchored", activityState, entry.turnRunKey);
    if (!(anchorRow instanceof HTMLElement)) return inserted;
    parent.appendChild(anchorRow);
    return true;
  }

  function appendIndependentRunningTurnAnchorIfNeeded(
    parent,
    entry,
    liveRunningTurnId,
    runningAnchorEntry,
    inserted,
    nextTurnId,
    activityState,
  ) {
    if (!isTurnTimelineLive() || inserted || runningAnchorEntry || !(parent instanceof HTMLElement)) return inserted;
    const turnId = normalizeTurnId(entry && entry.turnId);
    if (!turnId || turnId !== normalizeTurnId(liveRunningTurnId) || nextTurnId === turnId) return inserted;
    const anchorRow = renderRunningTurnAnchorRow(entry.turn, turnId, "independent", activityState, entry.turnRunKey);
    if (!(anchorRow instanceof HTMLElement)) return inserted;
    parent.appendChild(anchorRow);
    return true;
  }

  function ensureRunningTurnFallbackChip() {
    if (runningTurnFallbackEl instanceof HTMLButtonElement) return runningTurnFallbackEl;
    const button = el("button", { type: "button", className: "runningTurnFallbackChip runningTurnChip" });
    button.dataset.pageSearchIgnore = "true";
    button.tabIndex = -1;
    button.setAttribute("aria-hidden", "true");
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      scrollToRunningTurnAnchor();
    });
    document.body.appendChild(button);
    runningTurnFallbackEl = button;
    return button;
  }

  function syncRunningTurnFallbackChip(turn, fallbackTurnId, activityState) {
    const turnId = normalizeTurnId((turn && turn.id) || fallbackTurnId);
    if (!isTurnTimelineLive() || !turnId || !isLiveRunningTurn(turn, turnId) || !(runningTurnAnchorEl instanceof HTMLElement)) {
      hideRunningTurnFallbackChip();
      return;
    }
    const button = ensureRunningTurnFallbackChip();
    button.textContent = "";
    // Keep the floating locator focused on the running turn and its jump action.
    appendRunningTurnChipContent(button, turn, turnId, false);
    applyRunningTurnActivityState(button, activityState);
    button.dataset.turnId = turnId;
    applyRunningTurnChipTooltip(button, turn, turnId, { includeJumpLabel: true });
    scheduleRunningTurnFallbackUpdate();
  }

  function hideRunningTurnFallbackChip() {
    if (!(runningTurnFallbackEl instanceof HTMLElement)) return;
    runningTurnFallbackEl.classList.remove("runningTurnFallbackChip-visible");
    runningTurnFallbackEl.tabIndex = -1;
    runningTurnFallbackEl.setAttribute("aria-hidden", "true");
  }

  function resetRunningTurnIndicators(options = {}) {
    runningTurnAnchorEl = null;
    if (runningTurnFallbackFrame) {
      cancelAnimationFrame(runningTurnFallbackFrame);
      runningTurnFallbackFrame = 0;
    }
    if (options.keepFallback === true) {
      hideRunningTurnFallbackChip();
    } else if (runningTurnFallbackEl instanceof HTMLElement) {
      runningTurnFallbackEl.remove();
      runningTurnFallbackEl = null;
    }
    stopRunningTurnElapsedTimer();
  }

  function scheduleRunningTurnFallbackUpdate() {
    if (!isTurnTimelineLive()) {
      hideRunningTurnFallbackChip();
      return;
    }
    if (runningTurnFallbackFrame) cancelAnimationFrame(runningTurnFallbackFrame);
    runningTurnFallbackFrame = requestAnimationFrame(() => {
      runningTurnFallbackFrame = 0;
      updateRunningTurnFallbackVisibility();
    });
  }

  function updateRunningTurnFallbackVisibility() {
    if (!isTurnTimelineLive()) {
      hideRunningTurnFallbackChip();
      return;
    }
    const button = runningTurnFallbackEl;
    const anchor = runningTurnAnchorEl;
    if (!(button instanceof HTMLElement) || !(anchor instanceof HTMLElement) || !document.body.contains(anchor)) {
      hideRunningTurnFallbackChip();
      return;
    }
    const shouldShow =
      !isElementVisibleInScrollViewport(anchor) &&
      !isRunningTurnFallbackBlockedByPageSearch() &&
      !isRunningTurnFallbackBlockedByModal();
    button.classList.toggle("runningTurnFallbackChip-visible", shouldShow);
    button.tabIndex = shouldShow ? 0 : -1;
    button.setAttribute("aria-hidden", shouldShow ? "false" : "true");
    if (shouldShow) updateRunningTurnElapsedTexts();
  }

  function isElementVisibleInScrollViewport(element) {
    if (!(element instanceof HTMLElement) || element.offsetParent === null) return false;
    const root = getScrollRoot();
    const rootRect = root.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return rect.bottom > rootRect.top && rect.top < rootRect.bottom && rect.right > rootRect.left && rect.left < rootRect.right;
  }

  function isRunningTurnFallbackBlockedByPageSearch() {
    if (!isPageSearchOpen() || !(pageSearchBarEl instanceof HTMLElement)) return false;
    const rect = pageSearchBarEl.getBoundingClientRect();
    return rect.left <= 180 && rect.bottom >= window.innerHeight - 88;
  }

  function isRunningTurnFallbackBlockedByModal() {
    return !!(imagePreview || isImagePreviewOpen());
  }

  function syncRunningTurnElapsedTimer() {
    if (!isTurnTimelineLive()) {
      stopRunningTurnElapsedTimer();
      return;
    }
    updateRunningTurnElapsedTexts();
    if (document.visibilityState === "hidden" || !hasRunningTurnElapsedSource()) {
      stopRunningTurnElapsedTimer();
      return;
    }
    const intervalMs = 1000;
    if (runningTurnElapsedTimer && runningTurnElapsedTimerIntervalMs === intervalMs) return;
    stopRunningTurnElapsedTimer();
    runningTurnElapsedTimer = window.setInterval(() => {
      updateRunningTurnElapsedTexts();
      if (document.visibilityState === "hidden" || !hasRunningTurnElapsedSource()) {
        stopRunningTurnElapsedTimer();
      }
    }, intervalMs);
    runningTurnElapsedTimerIntervalMs = intervalMs;
  }

  function stopRunningTurnElapsedTimer() {
    if (!runningTurnElapsedTimer) return;
    window.clearInterval(runningTurnElapsedTimer);
    runningTurnElapsedTimer = 0;
    runningTurnElapsedTimerIntervalMs = 0;
  }

  function hasRunningTurnElapsedSource() {
    if (!isTurnTimelineLive()) return false;
    const liveTurnId = normalizeTurnId(model && model.liveRunningTurnId);
    const turn = getTurnSummaryById(liveTurnId);
    return !!(turn && typeof turn.startedAtIso === "string" && turn.startedAtIso.trim());
  }

  function updateRunningTurnElapsedTexts() {
    if (document.visibilityState === "hidden") return;
    const nowMs = Date.now();
    for (const target of getRunningTurnElapsedTargets()) {
      const startedAt = target.dataset.turnStartedAt || "";
      const durationText = buildDurationTextSinceIso(startedAt, nowMs);
      const nextText = durationText ? formatTemplate(getSafeUiText(i18n.turnElapsed, localization.defaults.turnElapsed), durationText) : "";
      if (!durationText) {
        if (target.textContent !== "") target.textContent = "";
        if (!target.hidden) target.hidden = true;
        target.setAttribute("aria-hidden", "true");
        target.dataset.turnElapsedText = "";
        target.dataset.turnElapsedHidden = "true";
        continue;
      }
      if (target.hidden) target.hidden = false;
      target.removeAttribute("aria-hidden");
      if (target.textContent !== nextText) target.textContent = nextText;
      target.dataset.turnElapsedText = nextText;
      target.dataset.turnElapsedHidden = "false";
    }
  }

  function getRunningTurnElapsedTargets() {
    if (!isTurnTimelineLive()) return [];
    const liveTurnId = normalizeTurnId(model && model.liveRunningTurnId);
    if (!liveTurnId || !(document.body instanceof HTMLElement)) return [];
    const roots = [];
    if (timelineEl instanceof HTMLElement) roots.push(timelineEl);
    if (
      runningTurnFallbackEl instanceof HTMLElement &&
      runningTurnFallbackEl.classList.contains("runningTurnFallbackChip-visible")
    ) {
      roots.push(runningTurnFallbackEl);
    }
    const seen = new Set();
    const targets = [];
    for (const root of roots) {
      for (const element of Array.from(root.querySelectorAll(".runningTurnChipElapsed[data-turn-started-at]"))) {
        if (!(element instanceof HTMLElement) || seen.has(element) || !document.body.contains(element)) continue;
        const chip = element.closest(".runningTurnChip[data-turn-id]");
        if (!(chip instanceof HTMLElement) || normalizeTurnId(chip.dataset.turnId) !== liveTurnId) continue;
        if (chip.classList.contains("runningTurnFallbackChip") && !chip.classList.contains("runningTurnFallbackChip-visible")) {
          continue;
        }
        seen.add(element);
        targets.push(element);
      }
    }
    return targets;
  }

  function scrollToRunningTurnAnchor() {
    const anchor = runningTurnAnchorEl instanceof HTMLElement && document.body.contains(runningTurnAnchorEl)
      ? runningTurnAnchorEl
      : findRunningTurnFallbackScrollTarget();
    if (!(anchor instanceof HTMLElement)) return;
    scrollElementIntoRootView(anchor, { behavior: "smooth", block: "center" });
  }

  function findRunningTurnFallbackScrollTarget() {
    const turnId = normalizeTurnId(model && model.liveRunningTurnId);
    if (!turnId || !(timelineEl instanceof HTMLElement)) return null;
    const directAnchor = timelineEl.querySelector(`[data-running-turn-anchor="true"][data-turn-id="${cssEscape(turnId)}"]`);
    if (directAnchor instanceof HTMLElement) return directAnchor;
    const userCard = timelineEl.querySelector(`.row.user[data-turn-id="${cssEscape(turnId)}"]`);
    if (userCard instanceof HTMLElement) return userCard;
    const turnCards = getRenderedTimelineRows().filter((card) => card instanceof HTMLElement && card.dataset.turnId === turnId);
    return getLatestMeaningfulTimelineCard(turnCards);
  }

  function bindTurnQuotaTooltip(anchor, sections, options = {}) {
    if (!(anchor instanceof HTMLElement)) return;
    const content = Array.isArray(sections) && sections.length <= 3
      ? sections.map((section) => ({
          heading: typeof section?.heading === "string" ? section.heading : "",
          rows: Array.isArray(section?.rows) ? section.rows.slice(0, 2).filter((row) =>
            row && typeof row.label === "string" && row.label.length > 0 && row.label.length <= 128 &&
            typeof row.value === "string" && row.value.length > 0 && row.value.length <= 256,
          ).map((row) => ({ label: row.label, value: row.value })) : [],
        })).filter((section) => section.heading.length <= 320 && section.rows.length > 0)
      : [];
    const previous = turnQuotaTooltipState.bindings.get(anchor);
    if (content.length === 0) {
      if (previous) {
        turnQuotaTooltipState.bindings.set(anchor, {
          anchor, sections: [], hover: false, focus: false, focusOwner: null, showHeadings: false,
        });
        if ([turnQuotaTooltipState.activeBinding, turnQuotaTooltipState.hoveredBinding, turnQuotaTooltipState.focusedBinding]
          .some((binding) => binding?.anchor === anchor)) hideTurnQuotaTooltip();
      }
      return;
    }
    const settings = options && typeof options === "object" ? options : {};
    const binding = {
      anchor,
      sections: content,
      hover: settings.hover === true,
      focus: settings.focus === true,
      focusOwner: settings.focusOwner instanceof HTMLElement ? settings.focusOwner : null,
      showHeadings: settings.showHeadings === true,
    };
    turnQuotaTooltipState.bindings.set(anchor, binding);
    if (previous) {
      if ([turnQuotaTooltipState.activeBinding, turnQuotaTooltipState.hoveredBinding, turnQuotaTooltipState.focusedBinding]
        .includes(previous)) hideTurnQuotaTooltip();
      return;
    }
    anchor.addEventListener("pointerenter", handleTurnQuotaTooltipPointerEnter);
    anchor.addEventListener("pointerleave", handleTurnQuotaTooltipPointerLeave);
    anchor.addEventListener("focus", handleTurnQuotaTooltipFocus);
    anchor.addEventListener("blur", handleTurnQuotaTooltipBlur);
  }

  function isTurnQuotaTooltipBindingVisible(binding) {
    if (turnQuotaWindows.length === 0 || !binding || !(binding.anchor instanceof HTMLElement) || !binding.anchor.isConnected ||
      isDeferredRenderPaused() || agentRunsOverlayOpen || branchOverlayOpen ||
      isImagePreviewOpen() || isMermaidPaneOpen() ||
      branchChoiceMenuEl instanceof HTMLElement || branchChoicePreviewEl instanceof HTMLElement) return false;
    const anchor = binding.anchor;
    const style = window.getComputedStyle(anchor);
    if (style.visibility === "hidden" || style.visibility === "collapse" || anchor.getClientRects().length === 0) return false;
    const rect = anchor.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 &&
      rect.left < window.innerWidth && rect.top < window.innerHeight;
  }

  function isTurnQuotaTooltipBindingFocused(binding) {
    if (!binding) return false;
    const owner = binding.focusOwner instanceof HTMLElement && binding.focusOwner.contains(binding.anchor)
      ? binding.focusOwner : binding.anchor;
    return owner instanceof HTMLElement && owner.isConnected && owner.contains(document.activeElement);
  }

  function handleTurnQuotaTooltipPointerEnter(event) {
    const binding = turnQuotaTooltipState.bindings.get(event.currentTarget);
    if (!binding?.hover || event.pointerType === "touch") return;
    turnQuotaTooltipState.hoveredBinding = binding;
    turnQuotaTooltipState.focusedBinding = getFocusedTurnQuotaTooltipBinding();
    cancelTurnQuotaTooltipClose();
    cancelTurnQuotaTooltipShow();
    addTurnQuotaTooltipListeners();
    if (turnQuotaTooltipState.activeBinding === binding) return;
    turnQuotaTooltipState.showTimer = window.setTimeout(() => {
      turnQuotaTooltipState.showTimer = 0;
      if (turnQuotaTooltipState.hoveredBinding === binding) showTurnQuotaTooltip(binding);
    }, 220);
  }

  function handleTurnQuotaTooltipPointerLeave(event) {
    const binding = turnQuotaTooltipState.bindings.get(event.currentTarget);
    if (!binding || turnQuotaTooltipState.hoveredBinding !== binding) return;
    turnQuotaTooltipState.hoveredBinding = null;
    cancelTurnQuotaTooltipShow();
    scheduleTurnQuotaTooltipClose();
  }

  function handleTurnQuotaTooltipFocus(event) {
    const binding = turnQuotaTooltipState.bindings.get(event.currentTarget);
    if (!binding?.focus) return;
    turnQuotaTooltipState.focusedBinding = binding;
    cancelTurnQuotaTooltipShow();
    cancelTurnQuotaTooltipClose();
    showTurnQuotaTooltip(binding);
  }

  function handleTurnQuotaTooltipBlur(event) {
    const binding = turnQuotaTooltipState.bindings.get(event.currentTarget);
    if (!binding || turnQuotaTooltipState.focusedBinding !== binding) return;
    turnQuotaTooltipState.focusedBinding = null;
    scheduleTurnQuotaTooltipClose();
  }

  function cancelTurnQuotaTooltipShow() {
    if (turnQuotaTooltipState.showTimer) window.clearTimeout(turnQuotaTooltipState.showTimer);
    turnQuotaTooltipState.showTimer = 0;
  }

  function getFocusedTurnQuotaTooltipBinding() {
    const binding = turnQuotaTooltipState.bindings.get(document.activeElement);
    return binding?.focus && isTurnQuotaTooltipBindingFocused(binding) ? binding : null;
  }

  function cancelTurnQuotaTooltipClose() {
    if (turnQuotaTooltipState.closeTimer) window.clearTimeout(turnQuotaTooltipState.closeTimer);
    turnQuotaTooltipState.closeTimer = 0;
  }

  function scheduleTurnQuotaTooltipClose() {
    cancelTurnQuotaTooltipClose();
    turnQuotaTooltipState.closeTimer = window.setTimeout(() => {
      turnQuotaTooltipState.closeTimer = 0;
      const state = turnQuotaTooltipState;
      if (state.pointerWithin && isTurnQuotaTooltipBindingVisible(state.activeBinding)) return;
      if (state.showTimer) return;
      const hovered = isTurnQuotaTooltipBindingVisible(state.hoveredBinding) ? state.hoveredBinding : null;
      state.focusedBinding = getFocusedTurnQuotaTooltipBinding();
      const focused = isTurnQuotaTooltipBindingFocused(state.focusedBinding) &&
        isTurnQuotaTooltipBindingVisible(state.focusedBinding) ? state.focusedBinding : null;
      if (hovered || focused) showTurnQuotaTooltip(hovered || focused);
      else hideTurnQuotaTooltip();
    }, 180);
  }

  function showTurnQuotaTooltip(binding) {
    if (!isTurnQuotaTooltipBindingVisible(binding)) {
      hideTurnQuotaTooltip();
      return;
    }
    const state = turnQuotaTooltipState;
    cancelTurnQuotaTooltipShow();
    cancelTurnQuotaTooltipClose();
    if (state.activeBinding === binding && state.element instanceof HTMLElement) return;
    if (state.positionFrame) cancelAnimationFrame(state.positionFrame);
    state.positionFrame = 0;
    let popup = state.element;
    if (!(popup instanceof HTMLElement)) {
      popup = el("div", { id: "turnQuotaTooltip", className: "turnQuotaTooltip", role: "tooltip" });
      // The anchors provide complete static descriptions; this portal is their visual equivalent.
      popup.setAttribute("aria-hidden", "true");
      popup.tabIndex = -1;
      // Keep pointer interaction from moving focus into the hidden visual duplicate.
      popup.addEventListener("mousedown", (event) => event.preventDefault());
      popup.addEventListener("pointerenter", () => {
        if (turnQuotaTooltipState.element !== popup) return;
        turnQuotaTooltipState.pointerWithin = true;
        cancelTurnQuotaTooltipClose();
      });
      popup.addEventListener("pointerleave", () => {
        if (turnQuotaTooltipState.element !== popup) return;
        turnQuotaTooltipState.pointerWithin = false;
        scheduleTurnQuotaTooltipClose();
      });
      document.body.appendChild(popup);
      state.element = popup;
    }
    popup.replaceChildren();
    popup.hidden = false;
    popup.style.visibility = "hidden";
    state.pointerWithin = false;
    for (const section of binding.sections) {
      if (binding.showHeadings && section.heading) {
        popup.appendChild(el("div", { className: "turnQuotaTooltipHeading", textContent: section.heading }));
      }
      for (const row of section.rows) {
        const line = el("div", { className: "turnQuotaTooltipRow" });
        line.append(el("span", { className: "turnQuotaTooltipLabel", textContent: row.label }),
          el("span", { className: "turnQuotaTooltipValue", textContent: row.value }));
        popup.appendChild(line);
      }
    }
    state.activeBinding = binding;
    addTurnQuotaTooltipListeners();
    state.positionFrame = requestAnimationFrame(() => {
      state.positionFrame = 0;
      if (state.element !== popup || state.activeBinding !== binding) return;
      if (!isTurnQuotaTooltipBindingVisible(binding)) {
        hideTurnQuotaTooltip();
        return;
      }
      const rect = binding.anchor.getBoundingClientRect();
      const margin = 8;
      const left = Math.min(Math.max(margin, rect.right - popup.offsetWidth),
        Math.max(margin, window.innerWidth - popup.offsetWidth - margin));
      const below = rect.bottom + 5;
      const top = below + popup.offsetHeight <= window.innerHeight - margin
        ? below : Math.max(margin, rect.top - popup.offsetHeight - 5);
      popup.style.left = left + "px";
      popup.style.top = top + "px";
      popup.style.visibility = "";
    });
  }

  function addTurnQuotaTooltipListeners() {
    if (turnQuotaTooltipState.listening) return;
    turnQuotaTooltipState.listening = true;
    document.addEventListener("scroll", handleTurnQuotaTooltipScroll, true);
    document.addEventListener("pointerdown", handleTurnQuotaTooltipOutside, true);
    window.addEventListener("keydown", handleTurnQuotaTooltipKeydown, true);
  }

  function handleTurnQuotaTooltipScroll(event) {
    const popup = turnQuotaTooltipState.element;
    if (popup instanceof HTMLElement && event.target instanceof Node && popup.contains(event.target)) return;
    hideTurnQuotaTooltip();
  }

  function handleTurnQuotaTooltipOutside(event) {
    const state = turnQuotaTooltipState;
    if (event.target instanceof Node && ((state.element instanceof HTMLElement && state.element.contains(event.target)) ||
      state.activeBinding?.anchor.contains(event.target))) return;
    hideTurnQuotaTooltip();
  }

  function handleTurnQuotaTooltipKeydown(event) {
    if (event.key !== "Escape") return;
    const popup = turnQuotaTooltipState.element;
    const visible = popup instanceof HTMLElement && !popup.hidden && popup.style.visibility !== "hidden";
    hideTurnQuotaTooltip();
    if (!visible) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function hideTurnQuotaTooltip() {
    const state = turnQuotaTooltipState;
    cancelTurnQuotaTooltipShow();
    cancelTurnQuotaTooltipClose();
    if (state.positionFrame) cancelAnimationFrame(state.positionFrame);
    state.positionFrame = 0;
    if (state.listening) {
      document.removeEventListener("scroll", handleTurnQuotaTooltipScroll, true);
      document.removeEventListener("pointerdown", handleTurnQuotaTooltipOutside, true);
      window.removeEventListener("keydown", handleTurnQuotaTooltipKeydown, true);
    }
    state.listening = false;
    const popup = state.element;
    state.element = null;
    state.activeBinding = null;
    state.hoveredBinding = null;
    state.focusedBinding = null;
    state.pointerWithin = false;
    if (popup instanceof HTMLElement) {
      popup.hidden = true;
      popup.replaceChildren();
      popup.remove();
    }
  }

  function buildTurnEndCounts(turn) {
    if (!turn || typeof turn !== "object") return { text: "", tooltip: "" };
    const tokenValue = (key, value) => turn.tokenAvailability?.[key] === "unavailable" ? "—"
      : `${turn.tokenAvailability?.[key] === "partial" ? "≥ " : ""}${getUsageNumber(value)}`;
    const itemCount = normalizeCount(turn.itemCount);
    const toolCount = normalizeCount(turn.toolCount);
    const patchEntryCount = normalizeCount(turn.patchEntryCount);
    const usageRecordCount = normalizeCount(turn.usageRecordCount);
    const inputTokens = turn.tokenAvailability?.inputTokens === "unavailable" ? 0 : normalizeCount(turn.inputTokens);
    const outputTokens = turn.tokenAvailability?.outputTokens === "unavailable" ? 0 : normalizeCount(turn.outputTokens);
    const totalAvailability = turn.tokenAvailability?.totalTokens;
    const totalTokens = totalAvailability === "unavailable" ? 0 : normalizeCount(turn.totalTokens);
    const parts = [];
    let hasTokenParts = false;
    if (itemCount > 0) parts.push(formatTemplate(getSafeUiText(i18n.turnItemCount, localization.defaults.turnItemCount), itemCount));
    if (toolCount > 0) parts.push(formatTemplate(getSafeUiText(i18n.turnToolCount, localization.defaults.turnToolCount), toolCount));
    if (turn.antigravityChangedFiles) {
      parts.push(getAntigravityChangedFileCountText(turn.antigravityChangedFiles.count, turn.antigravityChangedFiles.incomplete));
    } else if (patchEntryCount > 0) {
      parts.push(formatTemplate(getSafeUiText(i18n.turnPatchCount, localization.defaults.turnPatchCount), patchEntryCount));
    }
    if (inputTokens > 0 || turn.tokenAvailability) {
      parts.push(formatTemplate(getSafeUiText(i18n.turnTokenInput, localization.defaults.turnTokenInput), tokenValue("inputTokens", inputTokens)));
      hasTokenParts = true;
    }
    if (outputTokens > 0 || turn.tokenAvailability) {
      parts.push(formatTemplate(getSafeUiText(i18n.turnTokenOutput, localization.defaults.turnTokenOutput), tokenValue("outputTokens", outputTokens)));
      hasTokenParts = true;
    }
    const totalAddsInformation = totalTokens > 0 && inputTokens + outputTokens !== totalTokens;
    if (totalAddsInformation || totalAvailability === "partial" || totalAvailability === "unavailable") {
      parts.push(formatTemplate(getSafeUiText(i18n.turnTokenTotal, localization.defaults.turnTokenTotal), tokenValue("totalTokens", totalTokens)));
      hasTokenParts = true;
    }
    if (!hasTokenParts && usageRecordCount > 0) {
      parts.push(formatTemplate(getSafeUiText(i18n.turnUsageRecords, localization.defaults.turnUsageRecords), usageRecordCount));
    }
    return {
      text: parts.join(" / "),
      tooltip: turn.tokenAvailability && Object.values(turn.tokenAvailability).some(quality => quality !== "available")
        ? getSafeUiText(i18n.turnTokenQuality, localization.defaults.turnTokenQuality) : "",
    };
  }

  // Keep each turn's credits separate from the latest complete entries for each window.
  function buildTurnQuotaMap(items, turns) {
    const latest = new Map();
    if (!Array.isArray(items) || !(turns instanceof Map)) return latest;
    for (const [turnId, turn] of turns) {
      const entry = formatTurnCreditEntry(turn?.creditBalance);
      if (entry) latest.set(turnId, [entry]);
    }
    for (const item of items) {
      if (!item || item.type !== "usage") continue;
      const turnId = normalizeTurnId(item.turnId);
      if (!turnId || !turns.has(turnId)) continue;
      const entries = [...(latest.get(turnId) || [])];
      const seen = new Set();
      for (const entry of formatTurnQuotaEntries(item)) {
        const minutes = entry.windowMinutes;
        if ((minutes !== 300 && minutes !== 10080) || seen.has(minutes)) continue;
        seen.add(minutes);
        const index = entries.findIndex((previous) => previous.windowMinutes === minutes);
        if (index < 0) entries.push(entry);
        else entries[index] = entry;
      }
      latest.set(turnId, entries);
    }
    return latest;
  }

  function formatTurnCreditEntry(balance) {
    if (!balance || typeof balance !== "object" || Array.isArray(balance) ||
      !Number.isSafeInteger(balance.remaining) || balance.remaining < 0) return null;
    return {
      kind: "credits",
      label: formatTurnQuotaLabel(getSafeUiText(i18n.quotaCredits, localization.defaults.quotaCredits)),
      remainingText: formatTemplate(getSafeUiText(i18n.quotaCreditsRemaining, localization.defaults.quotaCreditsRemaining),
        getUsageNumber(balance.remaining)),
      recordedValue: formatTurnQuotaRecorded(balance.recordedAtIso),
    };
  }

  function normalizeQuotaText(value) {
    return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 80) : "";
  }

  function formatTurnQuotaLabel(window) {
    // Preserve separator spacing from the locale, including English trailing spaces.
    const template = typeof i18n.quotaWindowLabel === "string" && i18n.quotaWindowLabel.trim()
      ? i18n.quotaWindowLabel : localization.defaults.quotaWindowLabel;
    return formatTemplate(template, window);
  }

  function formatTurnQuotaEntries(item) {
    const limits = item?.rateLimits;
    if (!limits || typeof limits !== "object" || Array.isArray(limits)) return [];
    const entries = [];
    const bucketId = normalizeQuotaText(limits.limitId);
    const bucket = bucketId && bucketId !== "codex" ? normalizeQuotaText(limits.limitName) || bucketId : "";
    let recordedValue = null;
    for (const [index, name] of ["primary", "secondary"].entries()) {
      const limit = limits[name];
      const used = limit?.usedPercent;
      if (!limit || typeof limit !== "object" || Array.isArray(limit) ||
        typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > Number.MAX_SAFE_INTEGER) continue;
      const minutes = limit.windowMinutes;
      const validMinutes = Number.isSafeInteger(minutes) && minutes > 0;
      let label = minutes === 10080
        ? getSafeUiText(i18n.quotaWeeklyWindow, localization.defaults.quotaWeeklyWindow)
        : validMinutes && minutes % 1440 === 0
          ? formatTemplate(getSafeUiText(i18n.quotaDaysWindow, localization.defaults.quotaDaysWindow), getUsageNumber(minutes / 1440))
          : validMinutes && minutes % 60 === 0 && minutes < 1440
            ? formatTemplate(getSafeUiText(i18n.quotaHoursWindow, localization.defaults.quotaHoursWindow), getUsageNumber(minutes / 60))
            : validMinutes
              ? formatTemplate(getSafeUiText(i18n.quotaMinutesWindow, localization.defaults.quotaMinutesWindow), getUsageNumber(minutes))
              : formatTemplate(getSafeUiText(i18n.quotaUnknownWindow, localization.defaults.quotaUnknownWindow), index + 1);
      if (bucket) label = formatTemplate(getSafeUiText(i18n.quotaBucketWindow, localization.defaults.quotaBucketWindow), bucket, label);
      const remaining = Math.max(0, 100 - used);
      // Preserve true zero/full boundaries while displaying only integer percentages.
      const remainingText = used > 99 && used < 100
        ? getSafeUiText(i18n.quotaRemainingBelow, localization.defaults.quotaRemainingBelow)
        : used > 0 && used < 1
          ? getSafeUiText(i18n.quotaRemainingAbove, localization.defaults.quotaRemainingAbove)
          : formatTemplate(getSafeUiText(i18n.quotaRemaining, localization.defaults.quotaRemaining),
            remaining.toLocaleString(undefined, { maximumFractionDigits: 0 }));
      if (recordedValue === null) recordedValue = formatTurnQuotaRecorded(item.timestampIso);
      entries.push({
        label,
        windowMinutes: validMinutes ? minutes : null,
        remainingText,
        recordedValue,
        resetValue: formatTurnQuotaReset(limit, item.timestampIso),
      });
    }
    if (entries.length === 2 && entries[0].label === entries[1].label) {
      for (const [index, entry] of entries.entries()) {
        entry.label = formatTemplate(getSafeUiText(i18n.quotaDuplicateWindow, localization.defaults.quotaDuplicateWindow), entry.label, index + 1);
      }
    }
    for (const entry of entries) {
      entry.label = formatTurnQuotaLabel(entry.label);
    }
    return entries;
  }

  function selectTurnQuotaEntries(entries, windows) {
    const selected = normalizeTurnQuotaWindows(windows);
    const available = Array.isArray(entries) ? entries : [];
    // Credits follow both periods regardless of selection or source-record order.
    return [["fiveHour", 300], ["weekly", 10080], ["credits", "credits"]]
      .filter(([selection]) => selected.includes(selection))
      .map(([, key]) => available.find((entry) => key === "credits"
        ? entry?.kind === "credits" : entry?.windowMinutes === key) || createTurnQuotaPlaceholder(key));
  }

  function createTurnQuotaPlaceholder(minutes) {
    const credits = minutes === "credits";
    const window = credits
      ? getSafeUiText(i18n.quotaCredits, localization.defaults.quotaCredits)
      : minutes === 10080
      ? getSafeUiText(i18n.quotaWeeklyWindow, localization.defaults.quotaWeeklyWindow)
      : formatTemplate(getSafeUiText(i18n.quotaHoursWindow, localization.defaults.quotaHoursWindow), getUsageNumber(5));
    return {
      label: formatTurnQuotaLabel(window),
      ...(credits ? { kind: "credits" } : { windowMinutes: minutes }),
      remainingText: getSafeUiText(i18n.quotaRemainingUnavailable, localization.defaults.quotaRemainingUnavailable),
      unavailable: true,
      recordedValue: "",
      resetValue: "",
    };
  }

  // Normalize only valid recorded timestamps; never substitute the viewing time.
  function parseTurnQuotaTimestamp(timestampIso) {
    if (typeof timestampIso !== "string" || timestampIso.length > 128) return null;
    const value = timestampIso.trim();
    if (!value) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  function formatTurnQuotaRecorded(timestampIso) {
    const ms = parseTurnQuotaTimestamp(timestampIso);
    return ms === null ? "" : formatIsoYmdHms(new Date(ms).toISOString());
  }

  function formatTurnQuotaReset(limit, timestampIso) {
    if (!limit || typeof limit !== "object" || Array.isArray(limit)) return "";
    let ms = null;
    if (Number.isSafeInteger(limit.resetsAt) && limit.resetsAt >= 0) {
      const absolute = limit.resetsAt * 1000;
      if (Number.isFinite(new Date(absolute).getTime())) ms = absolute;
    }
    if (ms === null && Number.isSafeInteger(limit.resetsInSeconds) && limit.resetsInSeconds >= 0) {
      const recordedMs = parseTurnQuotaTimestamp(timestampIso);
      if (recordedMs !== null) {
        const relative = recordedMs + limit.resetsInSeconds * 1000;
        if (Number.isFinite(new Date(relative).getTime())) ms = relative;
      }
    }
    if (ms === null) return "";
    return formatIsoYmdHms(new Date(ms).toISOString());
  }

  function buildTurnQuotaTooltipSections(entries) {
    if (!Array.isArray(entries)) return [];
    const recordedLabel = getSafeUiText(i18n.quotaRecordedAt, localization.defaults.quotaRecordedAt);
    const resetLabel = getSafeUiText(i18n.quotaResetAt, localization.defaults.quotaResetAt);
    const unavailableValue = getSafeUiText(i18n.quotaUnavailableValue, localization.defaults.quotaUnavailableValue);
    const unavailableDescription = getSafeUiText(i18n.quotaUnavailable, localization.defaults.quotaUnavailable);
    return entries.map((entry) => ({
      heading: entry.label + (entry.unavailable ? unavailableDescription : entry.remainingText),
      rows: [
        { label: recordedLabel, value: entry.recordedValue || unavailableValue,
          descriptionValue: entry.recordedValue || unavailableDescription },
        ...(entry.kind === "credits" ? [] : [
          { label: resetLabel, value: entry.resetValue || unavailableValue,
            descriptionValue: entry.resetValue || unavailableDescription },
        ]),
      ],
    }));
  }

  function renderTurnQuotaGroup(turnId, descriptionOwner, ownerFocusable) {
    if (turnQuotaWindows.length === 0 || !isTurnTimelineEnabled() || model?.meta?.historySource !== "codex" ||
      !currentTurnSummaryById.has(turnId)) return null;
    const allEntries = currentTurnQuotaById.get(turnId);
    const entries = selectTurnQuotaEntries(allEntries, turnQuotaWindows);
    if (entries.length === 0) return null;
    const group = el("span", { className: "turnQuotaGroup" +
      (entries.some((entry) => entry.kind === "credits") ? " turnQuotaGroup-hasCredits" : "") });
    const sections = buildTurnQuotaTooltipSections(entries);
    const descriptionJoin = getSafeUiText(i18n.quotaDescriptionJoin, localization.defaults.quotaDescriptionJoin);
    const joinDescriptions = (parts) => parts.reduce((text, part, index) =>
      index === 0 ? part : formatTemplate(descriptionJoin, text, part), "");
    const focusOwner = ownerFocusable && descriptionOwner instanceof HTMLElement ? descriptionOwner : null;
    const descriptions = sections.map((section) => joinDescriptions([section.heading,
      ...section.rows.map((row) => row.label + " " + row.descriptionValue)]));
    for (const [index, entry] of entries.entries()) {
      const spanSections = [sections[index]];
      const section = spanSections[0];
      const span = el("span", { className: "turnQuota" });
      span.append(el("span", { className: "turnQuotaWindow", textContent: entry.label }),
        el("span", { className: "turnQuotaRemaining", textContent: entry.remainingText }));
      // Keep decorative separators with the preceding item when the group wraps.
      if (index < entries.length - 1) {
        const separator = el("span", { className: "turnQuotaSeparator", textContent: " / " });
        separator.setAttribute("aria-hidden", "true");
        span.appendChild(separator);
      }
      span.setAttribute("role", "group");
      span.setAttribute("aria-label", section.heading);
      const id = "turn-quota-description-" + (++turnQuotaDescriptionSequence);
      const description = el("span", { className: "turnQuotaDescription", id,
        textContent: joinDescriptions(spanSections.map((part) => joinDescriptions([
          ...(spanSections.length > 1 ? [part.heading] : []),
          ...part.rows.map((row) => row.label + " " + row.descriptionValue),
        ]))) });
      span.setAttribute("aria-describedby", id);
      if (!focusOwner) span.tabIndex = 0;
      group.appendChild(span);
      group.appendChild(description);
      bindTurnQuotaTooltip(span, spanSections, { hover: true, focus: !focusOwner, focusOwner, showHeadings: spanSections.length > 1 });
    }
    if (focusOwner) {
      const id = "turn-quota-description-" + (++turnQuotaDescriptionSequence);
      const description = el("span", { className: "turnQuotaDescription", id,
        textContent: joinDescriptions(descriptions) });
      group.appendChild(description);
      const existing = (focusOwner.getAttribute("aria-describedby") || "").trim().split(/\s+/u).filter(Boolean);
      focusOwner.setAttribute("aria-describedby", [...new Set([...existing, id])].join(" "));
      bindTurnQuotaTooltip(focusOwner, sections, { hover: false, focus: true, showHeadings: sections.length > 1 });
    }
    return group;
  }

  function renderTurnCounts(turn, turnId, extraClass, descriptionOwner, ownerFocusable = false) {
    const counts = buildTurnEndCounts(turn);
    const completed = normalizeTurnDisplayStatus(turn?.status) === "completed";
    const quota = completed ? renderTurnQuotaGroup(turnId, descriptionOwner, ownerFocusable && canCollapseTurn(turn, turnId)) : null;
    if (!counts.text && !quota) return null;
    const countsEl = el("div", { className: "turnMarkerCounts" + (extraClass ? " " + extraClass : "") });
    if (counts.tooltip) {
      countsEl.title = counts.tooltip;
      countsEl.setAttribute("aria-label", `${counts.text}. ${counts.tooltip}`);
    }
    if (!quota) {
      countsEl.textContent = counts.text;
      return countsEl;
    }
    countsEl.classList.add("turnMarkerCounts-hasQuota");
    if (counts.text) {
      countsEl.appendChild(el("span", { className: "turnMarkerCountsText", textContent: counts.text }));
      countsEl.appendChild(el("span", { className: "turnMarkerQuotaSeparator", textContent: " / " }));
    }
    countsEl.appendChild(quota);
    return countsEl;
  }

  function normalizeCount(value) {
    return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  }

  function renderAnnotationHeader(annotation) {
    if (!annotationEl) return;
    const tags = Array.isArray(annotation && annotation.tags)
      ? annotation.tags.map((x) => String(x || "").trim()).filter((x) => x.length > 0)
      : [];
    const note = typeof (annotation && annotation.note) === "string" ? annotation.note.trim() : "";
    const nextPresentationKey = buildSessionAnnotationPresentationKey(tags, note);
    if (nextPresentationKey && nextPresentationKey === sessionAnnotationPresentationKey) return;
    annotationEl.textContent = "";
    sessionAnnotationPresentationKey = "";

    const wrap = el("div", { className: "sessionHeader" });

    const tagsRow = el("div", { className: "sessionHeaderRow" });
    const tagsLabel = el("span", { className: "sessionHeaderLabel" });
    tagsLabel.textContent = `${i18n.annotationTags || localization.defaults.annotationTags}:`;
    tagsRow.appendChild(tagsLabel);

    const tagsBody = el("div", { className: "sessionTagList" });
    if (tags.length === 0) {
      const none = el("span", { className: "sessionHeaderNone" });
      none.textContent = i18n.annotationNone || localization.defaults.annotationNone;
      tagsBody.appendChild(none);
    } else {
      for (const tag of tags) {
        const chip = el("span", { className: "sessionTagChipGroup" });

        const filterBtn = el("button", { type: "button", className: "sessionTagChip" });
        filterBtn.textContent = `#${tag}`;
        const filterLabel = i18n.annotationFilterTag || localization.defaults.annotationFilterTag;
        filterBtn.title = filterLabel;
        filterBtn.setAttribute("aria-label", `${filterLabel}: ${tag}`);
        filterBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          vscode.postMessage({ type: "filterByTag", tag });
        });
        chip.appendChild(filterBtn);

        const removeBtn = el("button", { type: "button", className: "sessionTagRemove" });
        removeBtn.textContent = "×";
        const removeLabel = i18n.annotationRemoveTag || localization.defaults.annotationRemoveTag;
        removeBtn.title = removeLabel;
        removeBtn.setAttribute("aria-label", `${removeLabel}: ${tag}`);
        removeBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          vscode.postMessage({ type: "removeTag", tag });
        });
        chip.appendChild(removeBtn);

        tagsBody.appendChild(chip);
      }
    }
    tagsRow.appendChild(tagsBody);

    const editBtn = el("button", { type: "button", className: "sessionHeaderEditBtn" });
    const editLabel = i18n.annotationEdit || localization.defaults.annotationEdit;
    editBtn.textContent = editLabel;
    editBtn.title = editLabel;
    editBtn.setAttribute("aria-label", editLabel);
    editBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      vscode.postMessage({ type: "editAnnotation" });
    });
    tagsRow.appendChild(editBtn);
    wrap.appendChild(tagsRow);

    const noteRow = el("div", { className: "sessionHeaderRow" });
    const noteLabel = el("span", { className: "sessionHeaderLabel" });
    noteLabel.textContent = `${i18n.annotationNote || localization.defaults.annotationNote}:`;
    noteRow.appendChild(noteLabel);
    const noteBody = el("div", { className: "sessionNoteWrap" });
    const noteText = el("div", { className: "sessionNoteText" });
    noteText.textContent = note || i18n.annotationNone || localization.defaults["annotationNone"];
    noteBody.appendChild(noteText);

    if (note.length > 220) {
      noteText.classList.toggle("clamped", !expandedNote);
      const toggleBtn = el("button", { type: "button", className: "sessionNoteToggleBtn" });
      const applyToggleLabel = () => {
        toggleBtn.textContent = expandedNote ? (i18n.annotationShowLess || localization.defaults.annotationShowLess) : (i18n.annotationShowMore || localization.defaults.annotationShowMore);
      };
      applyToggleLabel();
      toggleBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        expandedNote = !expandedNote;
        noteText.classList.toggle("clamped", !expandedNote);
        applyToggleLabel();
        sessionAnnotationPresentationKey = buildSessionAnnotationPresentationKey(tags, note);
      });
      noteBody.appendChild(toggleBtn);
    }

    noteRow.appendChild(noteBody);
    wrap.appendChild(noteRow);
    annotationEl.appendChild(wrap);
    sessionAnnotationPresentationKey = nextPresentationKey;
  }

  function buildSessionAnnotationPresentationKey(tags, note) {
    try {
      return JSON.stringify({
        version: 1,
        tags,
        note,
        expandedNote,
        labels: {
          tags: i18n.annotationTags,
          note: i18n.annotationNote,
          none: i18n.annotationNone,
          filterTag: i18n.annotationFilterTag,
          removeTag: i18n.annotationRemoveTag,
          edit: i18n.annotationEdit,
          showLess: i18n.annotationShowLess,
          showMore: i18n.annotationShowMore,
        },
      });
    } catch (_error) {
      // Invalid annotation inputs safely fall back to rebuilding the header.
      return "";
    }
  }

  function clearSessionAnnotationHeader() {
    if (annotationEl instanceof HTMLElement && annotationEl.childNodes.length > 0) {
      annotationEl.textContent = "";
    }
    sessionAnnotationPresentationKey = "";
  }

  function createChatTurnSection(kind) {
    const section = el("section", { className: `chatTurn chatTurn-${kind}` });
    return section;
  }

  function isStickyUserTurnStart(item) {
    return item && item.type === "message" && getMessageRole(item) === "user";
  }

  function isUserMessageIndex(messageIndex) {
    if (!model || !Array.isArray(model.items) || typeof messageIndex !== "number") return false;
    const safeIndex = Math.max(0, Math.floor(messageIndex));
    return model.items.some(
      (item) => item && item.type === "message" && item.messageIndex === safeIndex && getMessageRole(item) === "user",
    );
  }

  function isUserTimelineElement(element) {
    if (!(element instanceof HTMLElement) || !model || !Array.isArray(model.items)) return false;
    const row = element.classList.contains("row") ? element : element.closest(".row[data-item-index]");
    if (!(row instanceof HTMLElement)) return false;
    if (row.classList.contains("user")) return true;
    const itemIndex = Number(row.dataset.itemIndex);
    const item = Number.isFinite(itemIndex) ? model.items[itemIndex] : null;
    return isStickyUserTurnStart(item);
  }

  function ensureStickyUserOverlay() {
    if (stickyUserOverlayEl instanceof HTMLElement) return stickyUserOverlayEl;
    const overlay = el("div", { className: "userStickyOverlay" });
    overlay.id = "userStickyOverlay";
    overlay.hidden = true;
    overlay.dataset.pageSearchIgnore = "true";
    document.body.appendChild(overlay);
    stickyUserOverlayEl = overlay;
    return overlay;
  }

  function hideStickyUserOverlay() {
    if (stickyUserUpdateFrame) {
      cancelAnimationFrame(stickyUserUpdateFrame);
      stickyUserUpdateFrame = 0;
    }
    activeStickyUserKey = null;
    if (stickyUserOverlayEl instanceof HTMLElement) {
      stickyUserOverlayEl.hidden = true;
      stickyUserOverlayEl.textContent = "";
    }
  }

  function refreshStickyUserRows() {
    if (!stickyUserPromptEnabled || !(timelineEl instanceof HTMLElement) || !model || !Array.isArray(model.items)) {
      stickyUserRows = [];
      return;
    }
    stickyUserRows = Array.from(timelineEl.querySelectorAll(".row.user[data-item-index]"))
      .filter((element) => element instanceof HTMLElement && element.offsetParent !== null)
      .map((element) => {
        const itemIndex = Number(element.dataset.itemIndex);
        const item = Number.isFinite(itemIndex) ? model.items[itemIndex] : null;
        if (!isStickyUserTurnStart(item) || isClaudeCompactSummary(item)) return null;
        const messageIndex = getStickyUserMessageIndex(item);
        const stickyKey = getStickyUserKey(item, itemIndex);
        return { element, item, itemIndex, messageIndex, stickyKey };
      })
      .filter(Boolean);
  }

  function getStickyUserMessageIndex(item) {
    if (!item || typeof item.messageIndex !== "number" || !Number.isFinite(item.messageIndex)) return null;
    return Math.max(0, Math.floor(item.messageIndex));
  }

  function getStickyUserKey(item, itemIndex) {
    const messageIndex = getStickyUserMessageIndex(item);
    if (typeof messageIndex === "number") return `message:${messageIndex}`;
    const safeItemIndex = Number.isFinite(itemIndex) ? Math.max(0, Math.floor(itemIndex)) : 0;
    return `item:${safeItemIndex}`;
  }

  function getStickyUserSafeDomKey(stickyKey) {
    return String(stickyKey || "unknown").replace(/[^A-Za-z0-9_-]+/g, "-");
  }

  function scheduleStickyUserOverlayUpdate(options = {}) {
    if (stickyUserUpdateFrame) cancelAnimationFrame(stickyUserUpdateFrame);
    stickyUserUpdateFrame = requestAnimationFrame(() => {
      stickyUserUpdateFrame = 0;
      if (options.rebuildRows) refreshStickyUserRows();
      updateStickyUserOverlay();
    });
  }

  function getStickyUserThreshold() {
    const toolbarBottom = toolbarEl instanceof HTMLElement ? toolbarEl.getBoundingClientRect().bottom : 0;
    return toolbarBottom;
  }

  function resolveStickyUserActiveIndex(rowBounds, threshold, tolerance) {
    if (!Array.isArray(rowBounds) || rowBounds.length === 0 || !Number.isFinite(threshold)) return -1;
    const safeTolerance = Number.isFinite(tolerance) ? Math.max(0, tolerance) : 0;
    const boundary = threshold + safeTolerance;
    for (let index = 0; index < rowBounds.length; index += 1) {
      const current = rowBounds[index];
      if (
        !current ||
        !Number.isFinite(current.top) ||
        !Number.isFinite(current.bottom) ||
        current.bottom > boundary
      ) {
        return -1;
      }
      const next = rowBounds[index + 1];
      if (!next) return index;
      if (!Number.isFinite(next.top) || !Number.isFinite(next.bottom)) return -1;
      if (next.top <= boundary) continue;
      return index;
    }
    return -1;
  }

  function updateStickyUserOverlay() {
    if (!stickyUserPromptEnabled || !model || stickyUserRows.length === 0) {
      hideStickyUserOverlay();
      return;
    }
    if (stickyUserSuppressedUntilUserScroll) {
      hideStickyUserOverlay();
      return;
    }

    const threshold = getStickyUserThreshold();
    const visibleRows = stickyUserRows.filter(
      (row) => row && row.element instanceof HTMLElement && row.element.offsetParent !== null,
    );
    const rowBounds = visibleRows.map((row) => {
      const rect = row.element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
    const activeIndex = resolveStickyUserActiveIndex(
      rowBounds,
      threshold,
      STICKY_USER_BOUNDARY_TOLERANCE_PX,
    );
    const active = activeIndex >= 0 ? visibleRows[activeIndex] : null;

    if (!active) {
      hideStickyUserOverlay();
      return;
    }
    const overlay = ensureStickyUserOverlay();
    if (activeStickyUserKey !== active.stickyKey || overlay.childElementCount === 0) {
      overlay.textContent = "";
      overlay.appendChild(renderStickyUserHeader(active));
      activeStickyUserKey = active.stickyKey;
    }
    overlay.hidden = false;
  }

  function renderStickyUserHeader(rowInfo) {
    const item = rowInfo?.item;
    const messageIndex = rowInfo?.messageIndex ?? null;
    const stickyKey = rowInfo?.stickyKey || getStickyUserKey(item, rowInfo?.itemIndex);
    const fullText = String(getMessageTextToRender(item, "user") || "").trim();
    const oneLineText = fullText.replace(/\s+/g, " ").trim();
    const attachments = getMessageAttachments(item);
    const attachmentOnly = formatTemplate(
      i18n.stickyUserAttachmentOnly || localization.defaults.stickyUserAttachmentOnly,
      attachments.length,
    );
    const summarySource = oneLineText || (attachments.length > 0 ? attachmentOnly : getSafeUiText(i18n.roleUser, localization.defaults.roleUser));
    const summary = truncatePlainText(summarySource, STICKY_USER_SUMMARY_LIMIT);
    const summaryTitle = truncatePlainText(summarySource, STICKY_USER_PREVIEW_LIMIT);
    const previewText = truncatePlainText(fullText || summarySource, STICKY_USER_PREVIEW_LIMIT);
    const canExpand = !!fullText && (fullText.includes("\n") || fullText.length > STICKY_USER_SUMMARY_LIMIT);
    const expanded = canExpand && expandedStickyUserKeys.has(stickyKey);
    const previewId = `sticky-user-preview-${getStickyUserSafeDomKey(stickyKey)}`;

    const root = el("div", { className: "userStickyHeader" });
    root.dataset.pageSearchIgnore = "true";
    root.classList.toggle("userStickyHeader-expanded", expanded);

    const row = el("div", { className: "userStickyHeaderRow" });
    const main = el("button", { type: "button", className: "userStickyHeaderMain" });
    const ariaSummary = summaryTitle || getSafeUiText(i18n.roleUser, localization.defaults.roleUser);
    const promptLabel = formatTemplate(i18n.stickyUserAriaLabel || localization.defaults.stickyUserAriaLabel, ariaSummary);
    const openOriginalLabel = getSafeUiText(i18n.stickyUserOpenOriginal, localization.defaults.stickyUserOpenOriginal);
    main.setAttribute(
      "aria-label",
      [promptLabel, openOriginalLabel].filter(Boolean).join(" · "),
    );
    main.title = summaryTitle;
    if (typeof messageIndex === "number" && document.getElementById(`msg-${messageIndex}`)) {
      main.setAttribute("aria-controls", `msg-${messageIndex}`);
    }
    main.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      scrollToOriginalUserPrompt(rowInfo);
    });

    const role = el("span", { className: "userStickyHeaderRole" });
    role.textContent = getSafeUiText(i18n.roleUser, localization.defaults.roleUser);
    main.appendChild(role);
    if (typeof messageIndex === "number") {
      const index = el("span", { className: "userStickyHeaderIndex" });
      index.textContent = `#${messageIndex}`;
      main.appendChild(index);
    }
    const text = el("span", { className: "userStickyHeaderText" });
    text.textContent = summary;
    main.appendChild(text);
    row.appendChild(main);

    let toggle = null;
    let preview = null;
    if (canExpand) {
      toggle = el("button", { type: "button", className: "userStickyHeaderToggle" });
      toggle.setAttribute("aria-controls", previewId);
      syncStickyUserToggle(toggle, expanded);
      row.appendChild(toggle);
    }
    root.appendChild(row);

    if (canExpand) {
      preview = el("div", { className: "userStickyHeaderPreview", id: previewId });
      preview.textContent = previewText;
      preview.hidden = !expanded;
      root.appendChild(preview);
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const nextExpanded = !expandedStickyUserKeys.has(stickyKey);
        if (nextExpanded) expandedStickyUserKeys.add(stickyKey);
        else expandedStickyUserKeys.delete(stickyKey);
        root.classList.toggle("userStickyHeader-expanded", nextExpanded);
        preview.hidden = !nextExpanded;
        syncStickyUserToggle(toggle, nextExpanded);
      });
    }

    return root;
  }

  function syncStickyUserToggle(button, expanded) {
    if (!(button instanceof HTMLButtonElement)) return;
    button.textContent = expanded ? i18n.showLess || localization.defaults.showLess : i18n.showMore || localization.defaults.showMore;
    button.setAttribute("aria-expanded", expanded ? "true" : "false");
  }

  function scrollToOriginalUserPrompt(rowInfo) {
    const safeIndex = rowInfo && typeof rowInfo.messageIndex === "number" ? rowInfo.messageIndex : null;
    const target =
      typeof safeIndex === "number" ? document.getElementById(`msg-${safeIndex}`) : rowInfo?.element ?? null;
    if (!(target instanceof HTMLElement)) return;
    suppressStickyUserUntilUserScroll();
    if (typeof safeIndex === "number") selectedMessageIndex = safeIndex;
    clearHighlights();
    target.classList.add("highlight");
    scrollElementIntoRootView(target, { behavior: "smooth", block: "start" });
    window.setTimeout(() => {
      target.classList.remove("highlight");
    }, 1800);
  }

  function truncatePlainText(value, limit) {
    const text = String(value || "");
    const max = Math.max(1, Math.floor(Number(limit) || 1));
    if (text.length <= max) return text;
    return `${text.slice(0, Math.max(0, max - 3))}...`;
  }

  function appendEmptyTimelineCard(notice) {
    const card = el("div", { className: "timelineEmptyCard" });
    card.dataset.pageSearchIgnore = "true";
    const message = el("div", { className: "timelineEmptyCardMessage" });
    message.setAttribute("role", "status");
    const messageKey = notice?.headingKey ?? "timelineNoInfo";
    message.appendChild(el(notice ? "h2" : "p", {
      textContent: getSafeUiText(i18n[messageKey], localization.defaults[messageKey]),
    }));
    if (notice?.describeEnvironment) {
      message.appendChild(el("p", {
        textContent: getSafeUiText(i18n.timelineEnvironmentHint, localization.defaults.timelineEnvironmentHint),
      }));
    }
    card.appendChild(message);
    if (notice) {
      const button = el("button", {
        className: "timelineEmptyCardButton",
        type: "button",
        textContent: getSafeUiText(i18n.detailsOff, localization.defaults.detailsOff),
      });
      button.addEventListener("click", () => {
        // Keep keyboard focus on the details control when this card disappears.
        btnToggleDetails.focus({ preventScroll: true });
        toggleDetails();
      });
      card.appendChild(button);
    }
    timelineEl.appendChild(card);
  }

  function getDetailsOnlyTimelineNotice(items) {
    let headingKey;
    let describeEnvironment = false;
    for (const item of items) {
      const nextHeadingKey = getDetailsOnlyTimelineHeading(item);
      if (!nextHeadingKey) continue;
      if (nextHeadingKey === "timelineDetailsHeading" || (headingKey && headingKey !== nextHeadingKey)) {
        return { headingKey: "timelineDetailsHeading" };
      }
      headingKey = nextHeadingKey;
      if (!describeEnvironment && item.type === "message" && item.isCodexEnvironmentContext === true && typeof item.text === "string") {
        const cwd = /<cwd>([^<]*)<\/cwd>/iu.exec(item.text)?.[1].trim();
        const shell = /<shell>([^<]*)<\/shell>/iu.exec(item.text)?.[1].trim();
        describeEnvironment = !!cwd && !!shell;
      }
    }
    return headingKey ? { headingKey, describeEnvironment } : null;
  }

  function getDetailsOnlyTimelineHeading(item) {
    // Inspect the summary model without rendering details or requesting their deferred payloads.
    switch (item?.type) {
      case "message": {
        if (canRenderMessage(item)) return null;
        const hasDetails = (
          item.codexAnswerRestricted === true ||
          (typeof item.text === "string" && item.text.trim().length > 0) ||
          getMessageAttachments(item).length > 0 ||
          (item.role === "user" && getCodexQuestionReplies(item).length > 0)
        );
        if (!hasDetails) return null;
        return item.isCodexEnvironmentContext === true ? "timelineEnvironmentHeading" : "timelineDetailsHeading";
      }
      case "tool":
        return !shouldRenderToolCard(item) && (item.hasDisplayableDetails === true ||
          [item.name, item.argumentsText, item.outputText].some(value => typeof value === "string" && value.trim().length > 0))
          ? "timelineToolHeading" : null;
      case "usage": {
        const { usage, totalUsage, rateLimits } = item;
        if (usage && typeof usage === "object" && !Array.isArray(usage) && Object.values(usage).some(Number.isFinite)) return "timelineUsageHeading";
        // Per-message usage can be unavailable while the cumulative usage or rate limit is still recorded.
        const hasDetails = [item.modelContextWindow, totalUsage?.inputTokens, totalUsage?.outputTokens, totalUsage?.totalTokens].some(Number.isFinite) ||
          [item.model, item.serviceTier, item.speed, item.stopReason, rateLimits?.planType, rateLimits?.reachedType].some(normalizeUsageText) ||
          !!(formatRateLimit(rateLimits?.primary, "hours") || formatRateLimit(rateLimits?.secondary, "days"));
        return hasDetails ? "timelineUsageHeading" : null;
      }
      case "environment":
        return typeof item.gitDirty === "boolean" || [item.cwd, item.gitBranch, item.gitCommit].some(normalizeUsageText)
          ? "timelineEnvironmentHeading" : null;
      case "note": {
        if (item.alwaysVisible === true) return null;
        const content = getNoteContent(item);
        const hasDetails = content && [content.title, content.text].some(value => typeof value === "string" && value.trim().length > 0);
        return hasDetails ? "timelineDetailsHeading" : null;
      }
      default:
        return null;
    }
  }

  function renderItem(item, itemIndex) {
    const cardKey = buildTimelineCardKey(item, itemIndex);
    const itemType = item && typeof item.type === "string" ? item.type : "note";
    let rendered = null;
    if (item.type === "message") rendered = renderMessage(item, cardKey, itemIndex);
    else if (item.type === "claudeProgress") rendered = renderClaudeProgress(item, cardKey, itemIndex);
    else if (item.type === "antigravityProgress") rendered = renderAntigravityProgress(item, cardKey, itemIndex);
    else if (item.type === "claudeQueuedInput") rendered = renderClaudeQueuedInput(item, cardKey);
    else if (item.type === "claudeVoiceCall") rendered = renderClaudeVoiceCall(item, cardKey);
    else if (item.type === "crossSessionMessage" || item.type === "taskNotification" || item.type === "systemReminder") rendered = renderCrossSessionMessage(item, cardKey);
    else if (item.type === "protocolContext") rendered = renderProtocolContext(item, cardKey);
    else if (item.type === "patchGroup") rendered = renderPatchGroup(item, itemIndex, cardKey);
    else if (item.type === "tool") rendered = shouldRenderToolCard(item) ? renderTool(item, cardKey) : null;
    else if (item.type === "systemEvent") rendered = renderSystemEvent(item, cardKey);
    else if (item.type === "usage") rendered = showDetails ? renderUsage(item, cardKey) : null;
    else if (item.type === "environment") rendered = showDetails ? renderEnvironment(item, cardKey) : null;
    else rendered = showDetails || item.alwaysVisible === true ? renderNote(item, cardKey) : null;

    if (rendered instanceof HTMLElement) {
      rendered.dataset.cardKey = cardKey;
      rendered.dataset.itemIndex = String(itemIndex);
      rendered.dataset.itemType = itemType;
      const turnId = getTimelineItemTurnId(item);
      if (turnId) rendered.dataset.turnId = turnId;
      else delete rendered.dataset.turnId;
    }
    return rendered;
  }

  function getTimeGuideTargetElement(rendered) {
    if (!(rendered instanceof HTMLElement)) return null;
    const bubble = rendered.querySelector(
      ".bubble, .crossSessionMessageCard, .protocolContextCard, .systemEventCard, .usageCard, .environmentCard",
    );
    return bubble instanceof HTMLElement ? bubble : rendered;
  }

  function getTimeGuideItems() {
    return timeGuideEnabled ? timeGuideItems : [];
  }

  function rebuildTimeGuideItems() {
    if (!timeGuideEnabled || !(timelineEl instanceof HTMLElement) || !model || !Array.isArray(model.items)) {
      timeGuideItems = [];
      return;
    }

    const startedAt = performance.now();
    timeGuideItems = Array.from(timelineEl.querySelectorAll("[data-item-index]:not(.antigravityTurnChangesRow)"))
      .filter((element) => element instanceof HTMLElement)
      .map((element, index) => {
        const itemIndex = Number(element.dataset.itemIndex);
        const item = Number.isFinite(itemIndex) ? model.items[itemIndex] : null;
        const timestampIso = item && typeof item.timestampIso === "string" ? item.timestampIso.trim() : "";
        const target = getTimeGuideTargetElement(element);
        if (!timestampIso || !(target instanceof HTMLElement)) return null;
        return {
          key: element.dataset.cardKey || `timeline-${index}`,
          itemIndex: Number.isFinite(itemIndex) ? itemIndex : index,
          timestampIso,
          title: [buildTimeGuideItemTitle(item, Number.isFinite(itemIndex) ? itemIndex : index),
            nativeBookmarkedKeys.has(getItemBookmarkKey(item)) ? getSafeUiText(i18n.nativeBookmarkTooltip, localization.defaults.nativeBookmarkTooltip) : ""].filter(Boolean).join(" · "),
          role: item?.type === "claudeQueuedInput" || item?.type === "antigravityProgress" && item.kind === "queuedInput" ? "user" : item && item.type === "message" ? getMessageRole(item) : "",
          attachmentKind: item && item.type === "message" ? getTimeGuideAttachmentKind(getMessageAttachments(item)) : "",
          bookmarked: isItemBookmarked(item),
          nativeBookmarked: nativeBookmarkedKeys.has(getItemBookmarkKey(item)),
          element: target,
        };
      })
      .filter((item) => item && item.element instanceof HTMLElement);
    debugWebview("timeGuide", "buildDone", {
      scope: "chat",
      items: timeGuideItems.length,
      totalMs: Math.round(performance.now() - startedAt),
    });
  }

  function ensureTimeGuide() {
    if (timeGuide) return timeGuide;
    if (!window.CodexHistoryTimeGuide || typeof window.CodexHistoryTimeGuide.create !== "function") return null;
    timeGuide = window.CodexHistoryTimeGuide.create({
      mode: "timeline",
      positionStrategy: "scroll",
      minItems: 2,
      requireScrollable: true,
      getHost: () => document.body,
      getScrollRoot,
      getContentElement: () => timelineEl,
      getTimeZone,
      getAriaLabel: () => getSafeUiText(i18n.timeGuideDates, localization.defaults.timeGuideDates),
      getItems: getTimeGuideItems,
      getPositionElement: getAntigravityEditPositionElement,
      onActivatePeriod: (period) => {
        if (period && period.role === "user") suppressStickyUserUntilUserScroll();
        setClaudeVoiceCallExpanded(period?.targetElement?.closest(".claudeVoiceCallCard")?.querySelector("details"), true);
        openAntigravityEditRecords(period?.targetElement);
      },
    });
    return timeGuide;
  }

  function prepareTimeGuideForTimelineRender() {
    cancelPendingTimeGuideUpdate();
    timeGuideUpdateNeedsRebuild = false;
    timeGuideItems = [];
    if (timeGuide) {
      timeGuide.dispose();
      timeGuide = null;
    }
  }

  function cancelPendingTimeGuideUpdate() {
    timeGuideUpdateGeneration += 1;
    if (timeGuideUpdateFrame) {
      cancelAnimationFrame(timeGuideUpdateFrame);
      timeGuideUpdateFrame = 0;
    }
    if (timeGuideUpdateTimer) {
      window.clearTimeout(timeGuideUpdateTimer);
      timeGuideUpdateTimer = 0;
    }
    if (timeGuideUpdateIdle) {
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(timeGuideUpdateIdle);
      timeGuideUpdateIdle = 0;
    }
  }

  function updateTimeGuide(options = {}) {
    if (!timeGuideEnabled) {
      cancelPendingTimeGuideUpdate();
      timeGuideUpdateNeedsRebuild = false;
      timeGuideItems = [];
      if (timeGuide) {
        timeGuide.dispose();
        timeGuide = null;
      }
      return;
    }

    timeGuideUpdateNeedsRebuild = timeGuideUpdateNeedsRebuild || options.rebuildItems === true;
    cancelPendingTimeGuideUpdate();
    const generation = timeGuideUpdateGeneration;
    const schedule = () => {
      if (generation !== timeGuideUpdateGeneration) return;
      const shouldRebuild = timeGuideUpdateNeedsRebuild;
      timeGuideUpdateNeedsRebuild = false;
      if (shouldRebuild) rebuildTimeGuideItems();
      if (!timeGuide && timeGuideItems.length === 0) return;
      const guide = ensureTimeGuide();
      if (guide) guide.scheduleUpdate();
    };

    if (options.afterPaint === true) {
      timeGuideUpdateFrame = requestAnimationFrame(() => {
        if (generation !== timeGuideUpdateGeneration) {
          timeGuideUpdateFrame = 0;
          return;
        }
        timeGuideUpdateFrame = requestAnimationFrame(() => {
          timeGuideUpdateFrame = 0;
          if (generation !== timeGuideUpdateGeneration) return;
          if (timeGuideUpdateNeedsRebuild && typeof window.requestIdleCallback === "function") {
            timeGuideUpdateIdle = window.requestIdleCallback(
              () => {
                timeGuideUpdateIdle = 0;
                schedule();
              },
              { timeout: TIME_GUIDE_REBUILD_IDLE_TIMEOUT_MS },
            );
            return;
          }
          timeGuideUpdateTimer = window.setTimeout(
            () => {
              timeGuideUpdateTimer = 0;
              schedule();
            },
            timeGuideUpdateNeedsRebuild ? TIME_GUIDE_REBUILD_FALLBACK_DELAY_MS : 0,
          );
        });
      });
      return;
    }

    schedule();
  }

  function buildTimeGuideItemTitle(item, itemIndex) {
    if (!item || typeof item !== "object") return "";
    if (item.type === "claudeProgress") return getClaudeProgressTitle(item);
    if (item.type === "antigravityProgress") return getAntigravityProgressTitle(item);
    if (item.type === "claudeQueuedInput") return i18n.claudeQueuedInput;
    if (item.type === "claudeVoiceCall") return i18n.claudeVoiceCallTitle;
    if (item.type === "message") {
      const role = item.role === "user" || item.role === "assistant" || item.role === "developer" ? item.role : "message";
      const messageIndex = typeof item.messageIndex === "number" ? `#${item.messageIndex}` : "";
      const attachmentSummary = buildTimeGuideAttachmentSummary(getMessageAttachments(item));
      const baseTitle = [role, messageIndex].filter(Boolean).join(" ");
      return attachmentSummary ? `${baseTitle} (${attachmentSummary})` : baseTitle;
    }
    if (item.type === "crossSessionMessage" || item.type === "taskNotification" || item.type === "systemReminder") {
      const messageIndex = typeof item.messageIndex === "number" ? `#${item.messageIndex}` : "";
      return [getInternalMessageTitle(item), messageIndex]
        .filter(Boolean)
        .join(" ");
    }
    if (item.type === "patchGroup") {
      return formatTemplate(i18n.patchGroupCount || localization.defaults.patchGroupCount, item.entryCount || 0);
    }
    if (item.type === "tool") {
      const presentation = resolveToolPresentation(item);
      const messageIndex = typeof item.messageIndex === "number" ? `#${item.messageIndex}` : "";
      return [presentation.title, messageIndex].filter(Boolean).join(" ");
    }
    if (item.type === "usage") return getSafeUiText(i18n.usage, localization.defaults.usage);
    if (item.type === "environment") return getSafeUiText(i18n.environment, localization.defaults.environment);
    if (item.type === "systemEvent") return getSystemEventBadgeText(item);
    if (item.type === "note" && typeof item.title === "string" && item.title.trim()) return item.title.trim();
    return `${getSafeUiText(i18n.roleMessage, localization.defaults.roleMessage)} #${itemIndex + 1}`;
  }

  function getInternalMessageTitle(item) {
    if (item.type === "taskNotification") return i18n.taskNotificationTitle;
    if (item.type === "systemReminder") return i18n.systemReminderTitle;
    return getSafeUiText(i18n.crossSessionMessageTitle, localization.defaults.crossSessionMessageTitle);
  }

  function normalizeClaudeProgressId(value) {
    return typeof value === "string" && /^cp-[a-f0-9]{32}$/.test(value) ? value : "";
  }

  function normalizeAntigravityProgressId(value) {
    return typeof value === "string" && /^ag-[a-f0-9]{32}$/.test(value) ? value : "";
  }

  function normalizeSourceProgressId(value) {
    return normalizeClaudeProgressId(value) || normalizeAntigravityProgressId(value) || normalizeClaudeTranscriptNoticeId(value);
  }

  function normalizeClaudeTranscriptNoticeId(value) {
    return typeof value === "string" && /^cn-[a-f0-9]{32}$/u.test(value) ? value : "";
  }

  function getAntigravityProgressTitle(item) {
    if (item.kind === "subagentLaunches") return formatTemplate(i18n.antigravitySubagentLaunches || localization.defaults.antigravitySubagentLaunches, item.launchCount);
    return item.kind === "queuedInput" ? i18n.antigravityProgressQueued
      : item.kind === "redactedThinking" ? i18n.antigravityProgressRedacted : i18n.antigravityProgressThinking;
  }

  function setAntigravityThinkingExpanded(details, expanded) {
    if (!(details instanceof HTMLDetailsElement) || !timelineEl.contains(details)) return false;
    const card = details.closest(".antigravityProgressCard");
    const id = normalizeAntigravityProgressId(card?.dataset.progressId);
    if (!id || card.dataset.sessionKey !== antigravityProgressSessionKey) return false;
    details.open = expanded;
    if (expandedAntigravityProgressIds.has(id) === expanded) return false;
    if (expanded) expandedAntigravityProgressIds.add(id); else expandedAntigravityProgressIds.delete(id);
    persistRestoreState(); return true;
  }

  function renderAntigravityProgress(item, cardKey, itemIndex) {
    const subagents = item.kind === "subagentLaunches";
    if (!normalizeAntigravityProgressId(item.progressId) || typeof item.body !== "string"
      || !["thinking", "redactedThinking", "queuedInput", "subagentLaunches"].includes(item.kind)
      || subagents && (!Number.isSafeInteger(item.launchCount) || item.launchCount < 1 || item.launchCount > 32)
      || !subagents && item.kind !== "redactedThinking" && !item.body.trim()) return null;
    const collapsible = item.kind === "thinking" || subagents && Boolean(item.body);
    const role = item.kind === "queuedInput" ? "user" : "assistant";
    const row = el("div", { className: `row ${role} antigravityProgress` });
    const card = el("div", { className: `bubble ${role} antigravityProgressCard`, role: "group" });
    const title = getAntigravityProgressTitle(item);
    card.dataset.progressId = item.progressId; card.dataset.sessionKey = antigravityProgressSessionKey;
    card.setAttribute("aria-label", title); applyTimelineCardWidthState(card, cardKey); applyBookmarkMetadata(card, item);
    const header = el("div", { className: "metaLine" }), tags = el("div", { className: "metaTags" });
    tags.dataset.pageSearchIgnore = "true";
    if (!collapsible) tags.appendChild(el("span", { className: "tag", textContent: title }));
    if (item.timestampIso) tags.appendChild(el("span", { className: "tag", textContent: formatIsoYmdHms(item.timestampIso) }));
    header.appendChild(tags);
    const actions = el("div", { className: "cardHeaderActions" }); appendBookmarkButton(actions, item);
    if (item.body) {
      const copy = el("button", { type: "button", className: "iconBtn", title: i18n.copyMessageTooltip });
      copy.setAttribute("aria-label", i18n.copyMessageTooltip); copy.innerHTML = COPY_ICON_SVG;
      copy.addEventListener("click", () => vscode.postMessage({ type: "copy", text: item.body })); actions.appendChild(copy);
    }
    actions.appendChild(createTimelineCardWidthButton(cardKey, card)); header.appendChild(actions); card.appendChild(header);
    const body = el("div", { className: "messageBodyContent antigravityProgressBody" });
    // Queued input is plain text; only verified visible thinking uses the standard safe Markdown renderer.
    if (subagents) { body.classList.add("antigravitySubagentNames"); body.textContent = item.body; }
    else if (role === "user") body.textContent = item.body;
    else if (item.body) { body.classList.add("markdown"); renderAssistantMarkdownInto(body, item.body, { cardKey, cardNumber: itemIndex + 1 }); }
    if (collapsible) {
      const details = el("details", { className: "antigravityThinking" }), summary = el("summary", { textContent: title });
      details.open = expandedAntigravityProgressIds.has(item.progressId);
      const update = expanded => { if (setAntigravityThinkingExpanded(details, expanded)) schedulePageSearchRefresh({ preserveIndex: true, reveal: false }); };
      summary.addEventListener("click", event => { if (!event.defaultPrevented) { event.preventDefault(); update(!details.open); } });
      details.append(summary, body); details.addEventListener("toggle", () => update(details.open)); card.appendChild(details);
      registerDetailsMessageFold(card, details, (expanded) => setAntigravityThinkingExpanded(details, expanded));
    } else if (item.body) card.appendChild(body);
    row.appendChild(card); return row;
  }

  function revealSourceProgress(progressId) {
    if (normalizeClaudeTranscriptNoticeId(progressId)) { revealClaudePluginNote(progressId); return; }
    if (!normalizeAntigravityProgressId(progressId)) { revealClaudeProgress(progressId); return; }
    if (!model) return;
    const index = model.items.findIndex(item => item.type === "antigravityProgress" && item.progressId === progressId);
    if (index < 0) return;
    expandedAntigravityProgressIds.add(progressId); ensureTurnExpandedForReveal(getTurnIdForItemIndex(index), { render: false }); render();
    const card = timelineEl.querySelector(`[data-progress-id="${progressId}"]`);
    if (card) { clearHighlights(); card.classList.add("highlight"); card.scrollIntoView({ block: "center" }); persistRestoreState(); }
  }

  function revealClaudePluginNote(noticeId) {
    const index = model?.items?.findIndex(item => item.type === "note" &&
      item.claudeNotice?.kind === "pluginNote" && item.claudeNotice.id === noticeId) ?? -1;
    if (index < 0) return;
    const revealRequiresDetails = !showDetails;
    if (revealRequiresDetails) {
      withPageSearchContentMutation(() => { showDetails = true; return true; });
      syncPageSearchRoleFilters({ reset: false });
      updateToolbar();
    }
    ensureTurnExpandedForReveal(getTurnIdForItemIndex(index), { render: false });
    render();
    const card = timelineEl.querySelector(`[data-progress-id="${noticeId}"]`);
    if (!card) return;
    clearHighlights();
    card.classList.add("highlight");
    card.scrollIntoView({ block: "center" });
    if (revealRequiresDetails && !detailsLoaded) {
      // Retain this card as the visual anchor while the full model is loaded.
      const anchor = captureTimelineScrollAnchorFromElement(card);
      pendingDetailScrollAnchor = anchor ? { ...anchor, targetShowDetails: true } : null;
    }
    persistRestoreState();
    if (revealRequiresDetails) requestFullDetailsIfNeeded({ restoreByCard: true });
  }

  function getClaudeProgressTitle(item) {
    return item.kind === "narration" ? i18n.claudeProgressNarration
      : item.kind === "redactedThinking" ? i18n.claudeProgressRedacted : i18n.claudeProgressThinking;
  }

  function addClaudeThinkingDuration(total, duration) {
    if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 0 || duration > Number.MAX_SAFE_INTEGER) return total;
    const sum = (total ?? 0) + duration;
    return Number.isFinite(sum) && sum <= Number.MAX_SAFE_INTEGER ? sum : total;
  }

  function appendClaudeThinkingDuration(row, duration) {
    const header = row.querySelector(".metaTags, .toolCardMetaTags, .toolCardTitleWrap");
    if (!header) return;
    const tag = el("span", { className: "tag claudeThinkingDuration",
      textContent: formatTemplate(i18n.claudeProgressDuration, Math.round(duration / 1000)) });
    tag.dataset.pageSearchIgnore = "true";
    tag.dataset.thinkingDurationMs = String(duration);
    header.appendChild(tag);
  }

  function normalizeClaudeQueuedInputId(value) {
    return typeof value === "string" && /^ci-[a-f0-9]{32}$/.test(value) ? value : "";
  }

  function renderClaudeQueuedInput(item, cardKey) {
    if (!normalizeClaudeQueuedInputId(item.inputId) || typeof item.body !== "string" || !item.body.trim()) return null;
    const row = el("div", { className: "row user claudeQueuedInput" });
    const card = el("div", { className: "bubble user claudeQueuedInputCard", role: "group" });
    card.dataset.inputId = item.inputId;
    card.setAttribute("aria-label", i18n.claudeQueuedInput);
    applyTimelineCardWidthState(card, cardKey);
    applyBookmarkMetadata(card, item);
    const header = el("div", { className: "metaLine" });
    const tags = el("div", { className: "metaTags" });
    tags.dataset.pageSearchIgnore = "true";
    tags.appendChild(el("span", { className: "tag", textContent: i18n.claudeQueuedInput }));
    if (item.timestampIso) tags.appendChild(el("span", { className: "tag", textContent: formatIsoYmdHms(item.timestampIso) }));
    header.appendChild(tags);
    const actions = el("div", { className: "cardHeaderActions" });
    appendBookmarkButton(actions, item);
    const copy = el("button", { type: "button", className: "iconBtn", title: i18n.copyMessageTooltip });
    copy.setAttribute("aria-label", i18n.copyMessageTooltip);
    copy.innerHTML = COPY_ICON_SVG;
    copy.addEventListener("click", () => vscode.postMessage({ type: "copy", text: item.body }));
    actions.appendChild(copy);
    actions.appendChild(createTimelineCardWidthButton(cardKey, card));
    header.appendChild(actions);
    card.appendChild(header);
    // Human input is plain text; saved XML wrappers or HTML must never become markup.
    card.appendChild(el("div", { className: "messageBodyContent claudeQueuedInputBody", textContent: item.body }));
    row.appendChild(card);
    return row;
  }

  function revealClaudeQueuedInput(inputId) {
    if (!normalizeClaudeQueuedInputId(inputId) || !model) return;
    const index = model.items.findIndex((item) => item.type === "claudeQueuedInput" && item.inputId === inputId);
    if (index < 0) return;
    ensureTurnExpandedForReveal(getTurnIdForItemIndex(index), { render: false });
    render();
    const card = timelineEl.querySelector(`[data-input-id="${inputId}"]`);
    if (card) {
      clearHighlights();
      card.classList.add("highlight");
      card.scrollIntoView({ block: "center" });
      persistRestoreState();
    }
  }

  function setClaudeThinkingExpanded(details, expanded) {
    // Detached disclosures can still deliver queued toggle events after a render.
    if (!(details instanceof HTMLDetailsElement) || !timelineEl.contains(details)) return false;
    const progressId = normalizeClaudeProgressId(details.closest(".claudeProgressCard")?.dataset.progressId);
    if (!progressId) return false;
    details.open = expanded;
    if (expandedClaudeProgressIds.has(progressId) === expanded) return false;
    if (expanded) expandedClaudeProgressIds.add(progressId);
    else expandedClaudeProgressIds.delete(progressId);
    persistRestoreState();
    return true;
  }

  function renderClaudeProgress(item, cardKey, itemIndex) {
    if (!normalizeClaudeProgressId(item.progressId) || typeof item.body !== "string") return null;
    // Also reject empty progress from older models retained by an existing panel.
    if (item.kind !== "redactedThinking" && !item.body.trim()) return null;
    const row = el("div", { className: "row assistant claudeProgress" });
    const card = el("div", { className: "bubble assistant claudeProgressCard", role: "group" });
    const title = getClaudeProgressTitle(item);
    card.dataset.progressId = item.progressId;
    card.setAttribute("aria-label", title);
    applyTimelineCardWidthState(card, cardKey);
    applyBookmarkMetadata(card, item);
    const header = el("div", { className: "metaLine" });
    const tags = el("div", { className: "metaTags" });
    tags.dataset.pageSearchIgnore = "true";
    // Thinking already has an accessible disclosure title in its summary.
    if (item.kind !== "thinking") tags.appendChild(el("span", { className: "tag claudeProgressTag", textContent: title }));
    if (item.timestampIso) tags.appendChild(el("span", { className: "tag", textContent: formatIsoYmdHms(item.timestampIso) }));
    header.appendChild(tags);
    const actions = el("div", { className: "cardHeaderActions" });
    appendBookmarkButton(actions, item);
    if (item.body) {
      const copy = el("button", { type: "button", className: "iconBtn", title: i18n.copyMessageTooltip });
      copy.setAttribute("aria-label", i18n.copyMessageTooltip);
      copy.innerHTML = COPY_ICON_SVG;
      copy.addEventListener("click", () => vscode.postMessage({ type: "copy", text: item.body }));
      actions.appendChild(copy);
    }
    actions.appendChild(createTimelineCardWidthButton(cardKey, card));
    header.appendChild(actions);
    card.appendChild(header);
    const body = el("div", { className: "messageBodyContent markdown claudeProgressBody" });
    if (item.body) renderAssistantMarkdownInto(body, item.body, { cardKey, cardNumber: itemIndex + 1 });
    if (item.kind === "thinking" && item.body) {
      const details = el("details", { className: "claudeThinking" });
      details.open = expandedClaudeProgressIds.has(item.progressId);
      const summary = el("summary", { textContent: title });
      const updateExpanded = (expanded) => {
        if (setClaudeThinkingExpanded(details, expanded)) {
          schedulePageSearchRefresh({ preserveIndex: true, reveal: false });
        }
      };
      summary.addEventListener("click", (event) => {
        if (event.defaultPrevented) return;
        // Commit mouse and native keyboard activation before any synchronous redraw.
        event.preventDefault();
        updateExpanded(!details.open);
      });
      details.appendChild(summary);
      details.appendChild(body);
      details.addEventListener("toggle", () => updateExpanded(details.open));
      card.appendChild(details);
      registerDetailsMessageFold(card, details, (expanded) => setClaudeThinkingExpanded(details, expanded));
    } else if (item.body) card.appendChild(body);
    row.appendChild(card);
    return row;
  }

  function revealClaudeProgress(progressId) {
    if (!normalizeClaudeProgressId(progressId) || !model) return;
    const index = model.items.findIndex((item) => item.type === "claudeProgress" && item.progressId === progressId);
    if (index < 0) return;
    expandedClaudeProgressIds.add(progressId);
    ensureTurnExpandedForReveal(getTurnIdForItemIndex(index), { render: false });
    render();
    const card = timelineEl.querySelector(`[data-progress-id="${progressId}"]`);
    if (card) {
      clearHighlights();
      card.classList.add("highlight");
      card.scrollIntoView({ block: "center" });
      persistRestoreState();
    }
  }

  function renderCrossSessionMessage(item, cardKey) {
    if (!item || typeof item.body !== "string") return null;
    const bodyText = item.body.slice(0, MAX_CROSS_SESSION_MESSAGE_CHARS);
    if (!bodyText.trim()) return null;
    const bodyTruncated = item.truncated === true || item.body.length > MAX_CROSS_SESSION_MESSAGE_CHARS;
    const messageIndex = Number.isSafeInteger(item.messageIndex) && item.messageIndex > 0 ? item.messageIndex : null;
    const row = el("div", { className: "row crossSessionMessage" });
    const titleText = getInternalMessageTitle(item);
    const card = el("div", {
      className: "crossSessionMessageCard",
      role: "group",
    });
    card.setAttribute("aria-label", titleText);
    applyTimelineCardWidthState(card, cardKey);

    if (typeof messageIndex === "number") {
      card.id = `msg-${messageIndex}`;
      card.dataset.messageIndex = String(messageIndex);
      card.addEventListener("click", () => {
        selectedMessageIndex = messageIndex;
        clearHighlights();
        card.classList.add("highlight");
      });
    }

    const header = el("div", { className: "crossSessionMessageHeader" });
    const summary = el("div", { className: "crossSessionMessageSummary" });
    summary.appendChild(
      el("span", {
        className: "crossSessionMessageBadge",
        textContent: item.type === "crossSessionMessage" ? getSafeUiText(i18n.crossSessionMessageBadge, localization.defaults.crossSessionMessageBadge) : titleText,
      }),
    );
    if (item.type === "crossSessionMessage") summary.appendChild(el("span", { className: "crossSessionMessageTitle", textContent: titleText }));
    if (typeof messageIndex === "number") {
      summary.appendChild(
        el("span", {
          className: "crossSessionMessageMeta",
          textContent: `#${messageIndex}`,
        }),
      );
    }
    if (typeof item.timestampIso === "string" && item.timestampIso.trim()) {
      const timestamp = el("span", {
        className: "crossSessionMessageMeta",
        textContent: formatIsoYmdHms(item.timestampIso),
      });
      timestamp.title = item.timestampIso;
      summary.appendChild(timestamp);
    }
    header.appendChild(summary);

    const actions = el("div", { className: "cardHeaderActions" });
    const copyButton = el("button", { type: "button", className: "iconBtn" });
    const copyLabel = i18n.copyMessageTooltip || i18n.copy || localization.defaults["copyMessageTooltip"];
    copyButton.title = copyLabel;
    copyButton.setAttribute("aria-label", copyLabel);
    copyButton.innerHTML = COPY_ICON_SVG;
    copyButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      vscode.postMessage({ type: "copy", text: bodyText });
    });
    actions.appendChild(copyButton);
    actions.appendChild(createTimelineCardWidthButton(cardKey, card));
    header.appendChild(actions);
    card.appendChild(header);

    const senderName = typeof item.senderName === "string" ? item.senderName.trim().slice(0, 128) : "";
    if (senderName) {
      card.appendChild(
        el("div", {
          className: "crossSessionMessageSender",
          textContent: formatTemplate(i18n.crossSessionMessageFrom || localization.defaults.crossSessionMessageFrom, senderName),
        }),
      );
    }
    // Preserve the legacy copy payload while avoiding a split surrogate in the display.
    const displayBody = item.type === "taskNotification" && /[\uD800-\uDBFF]$/u.test(bodyText) ? bodyText.slice(0, -1) : bodyText;
    const body = el("pre", { className: "crossSessionMessageBody", textContent: displayBody });
    if (item.type === "crossSessionMessage") {
      const details = renderAttachmentDetails(
        getSafeUiText(i18n.crossSessionMessageBody, localization.defaults.crossSessionMessageBody),
        "",
        "crossSessionMessageBody",
        buildCrossSessionMessageDetailKey(item),
      );
      details.classList.add("crossSessionMessageDetails");
      details.lastElementChild.replaceWith(body);
      card.appendChild(details);
      registerDetailsMessageFold(card, details, (expanded) => setAttachmentDetailsExpanded(
        details, normalizeAttachmentDetailKey(details.dataset.attachmentDetailKey), expanded,
      ));
    } else if (item.type === "taskNotification" && item.presentation && Array.isArray(item.presentation.entries) && item.presentation.entries.length) {
      const presentation = item.presentation;
      for (const [index, entry] of presentation.entries.slice(0, 16).entries()) {
        card.appendChild(renderTaskNotificationAttachment(entry, item, index, true));
      }
      const details = createNotificationDetailsContainer(presentation.stateKey);
      const content = details.lastElementChild;
      for (const [index, entry] of presentation.entries.slice(0, 16).entries()) {
        if (presentation.entries.length > 1) content.appendChild(el("h4", { textContent: formatTemplate(i18n.taskDetailVariant, index + 1) }));
        appendNotificationDetailFields(content, entry.details);
      }
      if (presentation.outsideText) content.appendChild(el("p", { textContent: i18n.taskDetailOtherText }));
      if (presentation.omitted) content.appendChild(el("p", { textContent: i18n.taskDetailOmitted }));
      content.appendChild(el("h4", { textContent: i18n.taskDetailRaw }));
      content.appendChild(body);
      card.appendChild(details);
    } else if (item.type === "taskNotification" && item.invalidContent === true) {
      const details = el("details", {});
      details.appendChild(el("summary", { textContent: i18n.taskNotificationInvalid }));
      details.appendChild(body);
      card.appendChild(details);
    } else {
      card.appendChild(body);
    }
    if (bodyTruncated) {
      card.appendChild(
        el("div", {
          className: "crossSessionMessageTruncated",
          textContent: getSafeUiText(i18n.crossSessionMessageTruncated, localization.defaults.crossSessionMessageTruncated),
        }),
      );
    }

    row.appendChild(card);
    return row;
  }

  function renderSystemEvent(item, cardKey) {
    if (item && item.kind === "terminalOutput") return renderTerminalOutputEvent(item, cardKey);
    if (item && item.kind === "localCommandOutput") {
      return renderLocalCommandOutputEvent(item, cardKey);
    }
    const row = el("div", { className: "row systemEvent" });
    const card = el("div", { className: `systemEventCard systemEventCard-${normalizeSystemEventKind(item)}` });
    applyTimelineCardWidthState(card, cardKey);

    const summary = el("div", { className: "systemEventSummary" });
    summary.appendChild(el("span", { className: "systemEventBadge", textContent: getSystemEventBadgeText(item) }));
    summary.appendChild(el("span", { className: "systemEventTitle", textContent: getSystemEventTitleText(item) }));
    if (item && item.rolledBack === true) {
      summary.appendChild(
        el("span", {
          className: "systemEventMeta systemEventMeta-rolledBack",
          textContent: getSafeUiText(i18n.systemEventInterruptedRolledBack, localization.defaults.systemEventInterruptedRolledBack),
        }),
      );
    }
    if (typeof item.timestampIso === "string" && item.timestampIso.trim()) {
      const timestamp = el("span", { className: "systemEventMeta", textContent: formatIsoYmdHms(item.timestampIso) });
      timestamp.title = item.timestampIso;
      summary.appendChild(timestamp);
    }
    card.appendChild(summary);

    const description = getSystemEventDescriptionText(item);
    if (description) card.appendChild(el("div", { className: "systemEventDescription", textContent: description }));

    if (showDetails) {
      const details = el("div", { className: "systemEventDetails" });
      appendUsageDetail(details, i18n.systemEventDetailReason || localization.defaults.systemEventDetailReason, getSystemEventReasonText(item));
      appendUsageDetail(
        details,
        i18n.systemEventDetailDuration || localization.defaults.systemEventDetailDuration,
        typeof item.durationMs === "number" && Number.isFinite(item.durationMs) ? formatDurationMs(item.durationMs) : "",
      );
      appendUsageDetail(details, i18n.systemEventDetailTurnId || localization.defaults.systemEventDetailTurnId, normalizeUsageText(item && item.turnId));
      appendUsageDetail(
        details,
        i18n.systemEventDetailRolledBackTurns || localization.defaults.systemEventDetailRolledBackTurns,
        typeof item.rolledBackTurns === "number" && Number.isFinite(item.rolledBackTurns)
          ? String(Math.max(0, Math.floor(item.rolledBackTurns)))
          : "",
      );
      if (details.childElementCount > 0) card.appendChild(details);
    }

    row.appendChild(card);
    return row;
  }

  function renderLocalCommandOutputEvent(item, cardKey) {
    const row = el("div", { className: "row systemEvent" });
    const card = el("details", {
      className: "systemEventCard systemEventCard-localCommandOutput",
    });
    applyTimelineCardWidthState(card, cardKey);

    const summary = el("summary", { className: "systemEventSummary systemEventSummary-expandable" });
    const disclosure = el("span", { className: "systemEventDisclosure", textContent: "›" });
    disclosure.setAttribute("aria-hidden", "true");
    summary.appendChild(disclosure);
    summary.appendChild(el("span", { className: "systemEventBadge", textContent: getSystemEventBadgeText(item) }));
    summary.appendChild(el("span", { className: "systemEventTitle", textContent: getSystemEventTitleText(item) }));
    if (typeof item.timestampIso === "string" && item.timestampIso.trim()) {
      const timestamp = el("span", { className: "systemEventMeta", textContent: formatIsoYmdHms(item.timestampIso) });
      timestamp.title = item.timestampIso;
      summary.appendChild(timestamp);
    }
    card.appendChild(summary);

    const output = typeof item.output === "string" ? item.output : "";
    appendTerminalCodeOutput(card, output);
    registerDetailsMessageFold(card, card);
    row.appendChild(card);
    return row;
  }

  function renderTerminalOutputEvent(item, cardKey) {
    if (!item || item.source !== "claude" || !Number.isSafeInteger(item.messageIndex) || item.messageIndex <= 0) return null;
    const fields = [
      ["stdout", i18n.terminalOutputStdout],
      ["stderr", i18n.terminalOutputStderr],
      ["exitCode", i18n.terminalOutputExitCode],
    ].filter(([key]) => typeof item[key] === "string");
    if (fields.length === 0) return null;
    const messageIndex = item.messageIndex;
    const title = getSafeUiText(i18n.terminalOutputTitle, localization.defaults.terminalOutputTitle);
    const row = el("div", { className: "row systemEvent terminalOutput" });
    const card = el("details", { className: "systemEventCard systemEventCard-terminalOutput terminalOutputCard" });
    card.id = `msg-${messageIndex}`;
    card.dataset.messageIndex = String(messageIndex);
    card.open = expandedMessageIndexes.has(messageIndex);
    const setExpanded = (expanded) => {
      if (!timelineEl.contains(card)) return;
      card.open = expanded;
      if (expanded) expandedMessageIndexes.add(messageIndex);
      else expandedMessageIndexes.delete(messageIndex);
    };
    card.addEventListener("toggle", () => setExpanded(card.open));
    applyTimelineCardWidthState(card, cardKey);
    const summary = el("summary", { className: "systemEventSummary systemEventSummary-expandable" });
    const disclosure = el("span", { className: "systemEventDisclosure", textContent: "›" });
    disclosure.setAttribute("aria-hidden", "true");
    summary.appendChild(disclosure);
    summary.appendChild(el("span", { className: "systemEventBadge", textContent: title }));
    summary.appendChild(el("span", { className: "systemEventMeta", textContent: `#${messageIndex}` }));
    if (typeof item.timestampIso === "string" && item.timestampIso.trim()) {
      const stamp = el("span", { className: "systemEventMeta", textContent: formatIsoYmdHms(item.timestampIso) });
      stamp.title = item.timestampIso;
      summary.appendChild(stamp);
    }
    const copy = el("button", { type: "button", className: "iconBtn" });
    copy.title = i18n.copyMessageTooltip || i18n.copy || localization.defaults["copyMessageTooltip"];
    copy.setAttribute("aria-label", copy.title);
    copy.innerHTML = COPY_ICON_SVG;
    const values = fields.map(([key]) => item[key].slice(0, key === "exitCode" ? 64 : 64000));
    copy.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      vscode.postMessage({ type: "copy", text: values.filter(value => value.length > 0).join("\n") });
    });
    const actions = el("div", { className: "cardHeaderActions" });
    actions.appendChild(copy);
    actions.appendChild(createTimelineCardWidthButton(cardKey, card));
    summary.appendChild(actions);
    card.appendChild(summary);
    fields.forEach(([, label], index) => {
      card.appendChild(el("div", { className: "terminalOutputLabel", textContent: getSafeUiText(label, "") }));
      appendTerminalCodeOutput(card, values[index]);
    });
    if (item.truncated === true || fields.some(([key], index) => item[key].length > values[index].length)) {
      card.appendChild(el("div", { className: "systemEventDescription", textContent: getSafeUiText(i18n.terminalOutputTruncated, localization.defaults.terminalOutputTruncated) }));
    }
    registerDetailsMessageFold(card, card, setExpanded);
    row.appendChild(card);
    return row;
  }

  function normalizeSystemEventKind(item) {
    if (item && item.kind === "terminalOutput") return "terminalOutput";
    if (item && item.kind === "localCommandOutput") return "localCommandOutput";
    return item && item.kind === "requestInterrupted" ? "interrupted" : "generic";
  }

  function getSystemEventBadgeText(item) {
    if (item && item.kind === "terminalOutput") return getSafeUiText(i18n.terminalOutputTitle, localization.defaults.terminalOutputTitle);
    if (item && item.kind === "localCommandOutput") {
      return getSafeUiText(i18n.systemEventLocalCommandBadge, localization.defaults.systemEventLocalCommandBadge);
    }
    if (item && item.kind === "requestInterrupted") {
      return getSafeUiText(i18n.systemEventInterruptedBadge, localization.defaults.systemEventInterruptedBadge);
    }
    return getSafeUiText(i18n.roleMessage, localization.defaults.roleMessage);
  }

  function getSystemEventTitleText(item) {
    if (item && item.kind === "localCommandOutput") {
      return getSafeUiText(i18n.systemEventLocalCommandTitle, localization.defaults.systemEventLocalCommandTitle);
    }
    if (item && item.kind === "requestInterrupted" && item.source === "claude") {
      if (item.reason === "sessionEnded") {
        return getSafeUiText(i18n.systemEventSessionEndedTitle, localization.defaults.systemEventSessionEndedTitle);
      }
      if (item.reason === "agentProcessEnded") {
        return getSafeUiText(i18n.systemEventAgentProcessEndedTitle, localization.defaults.systemEventAgentProcessEndedTitle);
      }
    }
    if (item && item.kind === "requestInterrupted" && item.scope === "toolUse") {
      return getSafeUiText(i18n.systemEventInterruptedToolUseTitle, localization.defaults.systemEventInterruptedToolUseTitle);
    }
    if (item && item.kind === "requestInterrupted") {
      return getSafeUiText(i18n.systemEventInterruptedTitle, localization.defaults.systemEventInterruptedTitle);
    }
    return getSystemEventBadgeText(item);
  }

  function getSystemEventDescriptionText(item) {
    if (item && item.kind === "requestInterrupted") {
      if (item.source === "claude") {
        if (item.reason === "sessionEnded") {
          return getSafeUiText(i18n.systemEventSessionEndedDescription, localization.defaults.systemEventSessionEndedDescription);
        }
        if (item.reason === "agentProcessEnded") {
          return getSafeUiText(i18n.systemEventAgentProcessEndedDescription, localization.defaults.systemEventAgentProcessEndedDescription);
        }
        if (item.reason !== undefined) {
          return getSafeUiText(i18n.systemEventInterruptedGenericDescription, localization.defaults.systemEventInterruptedGenericDescription);
        }
      }
      return getSafeUiText(i18n.systemEventInterruptedDescription, localization.defaults.systemEventInterruptedDescription);
    }
    return "";
  }

  function getSystemEventReasonText(item) {
    if (item && item.kind === "requestInterrupted" && item.source === "claude") {
      // Claude reasons are protocol identifiers, never arbitrary presentation text.
      if (item.reason === "sessionEnded") {
        return getSafeUiText(i18n.systemEventSessionEndedReason, localization.defaults.systemEventSessionEndedReason);
      }
      if (item.reason === "agentProcessEnded") {
        return getSafeUiText(i18n.systemEventAgentProcessEndedReason, localization.defaults.systemEventAgentProcessEndedReason);
      }
      return "";
    }
    return normalizeUsageText(item && item.reason);
  }

  function normalizeClaudeVoiceCallId(value) {
    return typeof value === "string" && /^cv-[a-f0-9]{32}$/.test(value) ? value : "";
  }

  function setClaudeVoiceCallExpanded(details, expanded) {
    if (!(details instanceof HTMLDetailsElement) || !timelineEl.contains(details)) return false;
    const id = normalizeClaudeVoiceCallId(details.closest(".claudeVoiceCallCard")?.dataset.voiceCallId);
    if (!id) return false;
    details.open = expanded;
    if (expandedClaudeVoiceCallIds.has(id) === expanded) return false;
    if (expanded) expandedClaudeVoiceCallIds.add(id);
    else expandedClaudeVoiceCallIds.delete(id);
    persistRestoreState();
    updateTimeGuide({ afterPaint: true, rebuildItems: true });
    return true;
  }

  function renderClaudeVoiceCall(item, cardKey) {
    if (item.source !== "claude" || !normalizeClaudeVoiceCallId(item.voiceCallId) || typeof item.body !== "string") return null;
    const row = el("div", { className: "row protocolContext claudeVoiceCall" });
    const card = el("div", { className: "protocolContextCard claudeVoiceCallCard", role: "group", "aria-label": i18n.claudeVoiceCallTitle });
    card.dataset.voiceCallId = item.voiceCallId;
    applyTimelineCardWidthState(card, cardKey);
    applyBookmarkMetadata(card, item);
    if (Number.isSafeInteger(item.messageIndex) && item.messageIndex > 0) {
      card.id = `msg-${item.messageIndex}`;
      card.dataset.messageIndex = String(item.messageIndex);
    }
    const details = el("details", { className: "protocolContextDetails claudeVoiceCallDetails" });
    details.open = expandedClaudeVoiceCallIds.has(item.voiceCallId);
    const summary = el("summary", { className: "protocolContextSummary", "data-page-search-ignore": "true" });
    const heading = el("span", { className: "protocolContextSummaryText" });
    heading.appendChild(el("span", { className: "protocolContextTitle", textContent: i18n.claudeVoiceCallTitle }));
    heading.appendChild(el("span", { className: "protocolContextDescription", textContent: i18n.claudeVoiceCallDescription }));
    if (item.timestampIso) heading.appendChild(el("span", { className: "tag", textContent: formatIsoYmdHms(item.timestampIso) }));
    summary.appendChild(heading);
    summary.addEventListener("click", event => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (setClaudeVoiceCallExpanded(details, !details.open)) schedulePageSearchRefresh({ preserveIndex: true, reveal: false });
    });
    details.addEventListener("toggle", () => setClaudeVoiceCallExpanded(details, details.open));
    let text = item.body.slice(0, 64000);
    if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    const body = el("pre", { className: "protocolContextBody claudeVoiceCallBody",
      textContent: item.invalidContent === true || !text.trim() ? i18n.claudeVoiceCallUnavailable : text });
    if (item.invalidContent === true || !text.trim()) body.dataset.pageSearchIgnore = "true";
    details.append(summary, body);
    if (item.truncated === true || item.body.length > text.length) details.appendChild(el("p", {
      textContent: i18n.crossSessionMessageTruncated, "data-page-search-ignore": "true" }));
    card.appendChild(details);
    const actions = el("div", { className: "protocolContextActions", "data-page-search-ignore": "true" });
    appendBookmarkButton(actions, item);
    if (item.invalidContent !== true && text.trim()) {
      const copy = el("button", { type: "button", className: "iconBtn", title: i18n.copyMessageTooltip, "aria-label": i18n.copyMessageTooltip });
      copy.innerHTML = COPY_ICON_SVG;
      copy.addEventListener("click", () => vscode.postMessage({ type: "copy", text }));
      actions.appendChild(copy);
    }
    actions.appendChild(createTimelineCardWidthButton(cardKey, card));
    card.appendChild(actions);
    registerDetailsMessageFold(card, details, (expanded) => setClaudeVoiceCallExpanded(details, expanded));
    row.appendChild(card);
    return row;
  }

  function renderProtocolContext(item, cardKey) {
    if (
      !item ||
      !((item.source === "codex" && item.kind === "sessionStart") || (item.source === "claude" && item.kind === "agentInherited")) ||
      typeof item.text !== "string" ||
      (!item.text.trim() && item.partial !== true) ||
      typeof item.messageIndex !== "number" ||
      !Number.isFinite(item.messageIndex)
    ) {
      return null;
    }

    const row = el("div", { className: "row protocolContext" });
    const card = el("div", {
      className: "protocolContextCard",
      "data-page-search-ignore": "true",
    });

    const details = el("details", { className: "protocolContextDetails" });
    details.open = expandedProtocolContextKeys.has(cardKey);
    const setExpanded = (expanded) => {
      if (!timelineEl.contains(details)) return;
      details.open = expanded;
      if (expanded) expandedProtocolContextKeys.add(cardKey);
      else expandedProtocolContextKeys.delete(cardKey);
      updateTimeGuide({ afterPaint: true, rebuildItems: true });
    };
    details.addEventListener("toggle", () => setExpanded(details.open));

    const summary = el("summary", { className: "protocolContextSummary" });
    const summaryText = el("span", { className: "protocolContextSummaryText" });
    const title = el("span", { className: "protocolContextTitle" });
    title.textContent = item.kind === "agentInherited" ? i18n.claudeAgentContext : getSafeUiText(i18n.sessionStartContextSummary, localization.defaults.sessionStartContextSummary);
    const description = el("span", { className: "protocolContextDescription" });
    description.textContent = item.kind === "agentInherited" ? (item.partial ? i18n.claudeAgentPartial : i18n.claudeAgentContextDescription) : getSafeUiText(
      i18n.sessionStartContextDescription,
      localization.defaults.sessionStartContextDescription,
    );
    summaryText.append(title, description);
    summary.appendChild(summaryText);
    details.appendChild(summary);

    const body = el("pre", { className: "protocolContextBody" });
    body.textContent = item.text + (item.truncated ? "\n" + i18n.crossSessionMessageTruncated : "");
    details.appendChild(body);
    card.appendChild(details);

    const actions = el("div", { className: "protocolContextActions" });
    const copyButton = el("button", { type: "button", className: "iconBtn" });
    const copyLabel = i18n.copyMessageTooltip || i18n.copy || localization.defaults["copyMessageTooltip"];
    copyButton.title = copyLabel;
    copyButton.setAttribute("aria-label", copyLabel);
    copyButton.innerHTML = COPY_ICON_SVG;
    copyButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      vscode.postMessage({ type: "copy", text: item.text });
    });
    actions.appendChild(copyButton);
    card.appendChild(actions);
    registerDetailsMessageFold(card, details, setExpanded);

    row.appendChild(card);
    return row;
  }

  function renderMessage(item, cardKey, itemIndex) {
    const role = item.role === "user" || item.role === "assistant" || item.role === "developer" ? item.role : "assistant";
    if (role !== "assistant" && !showDetails && item.isContext) return null;
    const compactSummary = isClaudeCompactSummary(item);

    const textToRender = getMessageTextToRender(item, role);
    const questionReplies = role === "user" ? getCodexQuestionReplies(item) : [];
    const attachments = getMessageAttachments(item);
    if (role === "user" && !showDetails && !textToRender.trim() && attachments.length === 0) return null;
    if (role === "developer" && !showDetails) return null;

    const row = el("div", { className: `row ${role}` });

    const bubble = el("div", { className: `bubble ${role}` });
    applyTimelineCardWidthState(bubble, cardKey);
    applyBookmarkMetadata(bubble, item);
    if (typeof item.messageIndex === "number") {
      bubble.id = `msg-${item.messageIndex}`;
      bubble.dataset.messageIndex = String(item.messageIndex);
      bubble.addEventListener("click", () => {
        selectedMessageIndex = item.messageIndex;
        clearHighlights();
        bubble.classList.add("highlight");
      });
    }

    const metaLine = el("div", { className: "metaLine" });
    const metaTags = el("div", { className: "metaTags" });
    const roleTag = el("span", { className: "tag" });
    roleTag.textContent = compactSummary
      ? getSafeUiText(i18n.claudeCompactSummary, localization.defaults.claudeCompactSummary)
      : role;
    metaTags.appendChild(roleTag);
    if (role === "user" && item.isTerminalInput === true) {
      const terminalInputTag = el("span", {
        className: "tag terminalInputTag",
        textContent: getSafeUiText(i18n.terminalInputBadge, localization.defaults.terminalInputBadge),
      });
      terminalInputTag.dataset.pageSearchIgnore = "true";
      metaTags.appendChild(terminalInputTag);
    }
    if (typeof item.messageIndex === "number") {
      const indexTag = el("span", { className: "tag" });
      indexTag.textContent = `#${item.messageIndex}`;
      metaTags.appendChild(indexTag);
    }
    if (item.isContext && !compactSummary) {
      const ctxTag = el("span", { className: "tag context" });
      ctxTag.textContent = i18n.contextTag || localization.defaults.contextTag;
      metaTags.appendChild(ctxTag);
    }
    if (typeof item.timestampIso === "string") {
      const ts = el("span", { className: "tag" });
      ts.textContent = formatIsoYmdHms(item.timestampIso);
      ts.title = item.timestampIso;
      metaTags.appendChild(ts);
    }
    metaLine.appendChild(metaTags);

    const headerActions = el("div", { className: "messageNav cardHeaderActions" });
    if ((role === "user" || role === "assistant") && typeof item.messageIndex === "number") {
      const nav = messageNavMap.get(item.messageIndex);
      if (nav && nav.showNav) {
        headerActions.appendChild(createMessageNavButton("prev", nav.role, nav.prevIndex));
        headerActions.appendChild(createMessageNavButton("next", nav.role, nav.nextIndex));
      }
    }
    appendBookmarkButton(headerActions, item);
    headerActions.appendChild(createTimelineCardWidthButton(cardKey, bubble));
    metaLine.appendChild(headerActions);
    bubble.appendChild(metaLine);

    const collapseText = questionReplies.length > 0
      ? questionReplies.map((reply) => [reply.question, ...reply.options, reply.answer].join("\n")).join("\n\n")
      : textToRender;
    const collapseState = resolveMessageCollapseState(item, role, collapseText);
    const body = el("div", { className: `messageBody messageBody-${role}` });

    if (attachments.length > 0) {
      body.appendChild(renderMessageAttachments(attachments, item));
    }

    const content = el("div", { className: role === "assistant" ? "messageBodyContent markdown" : "messageBodyContent" });
    if (questionReplies.length > 0) {
      content.appendChild(renderCodexQuestionReplies(questionReplies));
      body.appendChild(content);
    } else if (textToRender.trim()) {
      if (role === "assistant") {
        renderAssistantMarkdownInto(content, textToRender, {
          cardKey,
          cardNumber: itemIndex + 1,
          messageIndex: item.messageIndex,
        });
      } else {
        const blocks = splitFencedCode(textToRender);
        let mermaidOrdinal = 0;
        for (const b of blocks) {
          if (b.type === "text") {
            const textBlock = el("div", { className: "textBlock" });
            textBlock.textContent = b.text;
            content.appendChild(textBlock);
          } else if (b.type === "code") {
            if (isMermaidLanguage(b.lang)) mermaidOrdinal += 1;
            content.appendChild(
              renderCodeBlock(b.lang, b.code, {
                cardKey,
                cardNumber: itemIndex + 1,
                messageIndex: item.messageIndex,
                mermaidOrdinal,
              }),
            );
          }
        }
      }
      body.appendChild(content);
    }
    bubble.appendChild(body);

    if (collapseState.canCollapse) {
      const expandRow = el("div", { className: "messageExpandRow" });
      const expandBtn = el("button", { type: "button", className: "messageExpandBtn" });
      const fade = el("div", { className: "messageBodyFade" });
      fade.setAttribute("aria-hidden", "true");
      body.id = `message-body-${item.messageIndex}`;
      expandBtn.setAttribute("aria-controls", body.id);
      const messageIndex = item.messageIndex;
      const manual = collapseState.manual;
      const expanded = () => isMessageFoldExpanded(messageIndex, manual);
      const update = (nextExpanded) => {
        if (manual) {
          if (nextExpanded) manuallyCollapsedMessageIndexes.delete(messageIndex);
          else manuallyCollapsedMessageIndexes.add(messageIndex);
        } else if (nextExpanded) {
          expandedMessageIndexes.add(messageIndex);
        } else {
          expandedMessageIndexes.delete(messageIndex);
        }
        body.classList.toggle("messageBody-collapsed", !nextExpanded);
        body.classList.toggle(`messageBody-collapsed-${role}`, !nextExpanded);
        if (nextExpanded) {
          fade.remove();
        } else {
          body.scrollTop = 0;
          body.appendChild(fade);
        }
        syncStickyUserToggle(expandBtn, nextExpanded);
      };
      update(!collapseState.collapsed);
      registerMessageFold(bubble, metaLine, expandBtn, expanded, update, body);
      expandBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        applyMessageFold(bubble, !expanded());
      });
      expandRow.appendChild(expandBtn);
      bubble.appendChild(expandRow);
    }

    const memoryCitation = role === "assistant" ? renderMemoryCitation(item.memoryCitation) : null;
    if (memoryCitation) bubble.appendChild(memoryCitation);

    if (role === "user" || role === "assistant") {
      const actions = el("div", { className: "bubbleActions" });
      const btn = el("button", { type: "button", className: "iconBtn" });
      const copyMessageLabel = i18n.copyMessageTooltip || i18n.copy || localization.defaults["copyMessageTooltip"];
      btn.title = copyMessageLabel;
      btn.setAttribute("aria-label", copyMessageLabel);
      btn.innerHTML = COPY_ICON_SVG;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        vscode.postMessage({ type: "copy", text: String(textToRender || "") });
      });
      actions.appendChild(btn);
      bubble.appendChild(actions);
    }

    const branchGroup = role === "user" && typeof item.messageIndex === "number"
      ? branchGroupByAnchor.get(item.messageIndex)
      : null;
    if (branchGroup) {
      const wrapper = el("div", { className: "branchMessageWrapper" });
      wrapper.append(bubble, createBranchControl(branchGroup));
      row.appendChild(wrapper);
    } else {
      row.appendChild(bubble);
    }
    return row;
  }

  function renderMemoryCitation(citation) {
    if (!citation || typeof citation !== "object") return null;
    const entries = normalizeMemoryCitationEntries(citation.entries);
    const rolloutIds = normalizeMemoryCitationRolloutIds(citation.rolloutIds);
    if (entries.length === 0 && rolloutIds.length === 0) return null;

    const details = el("details", { className: "memoryCitation" });
    const summary = el("summary", { className: "memoryCitationSummary" });
    const count = entries.length > 0 ? entries.length : rolloutIds.length;
    summary.textContent = formatTemplate(i18n.memoryCitationSummary || localization.defaults.memoryCitationSummary, count);
    details.appendChild(summary);

    const body = el("div", { className: "memoryCitationBody" });
    if (entries.length > 0) {
      const list = el("div", { className: "memoryCitationEntryList" });
      for (const entry of entries) {
        list.appendChild(renderMemoryCitationEntry(entry));
      }
      body.appendChild(list);
    }
    if (rolloutIds.length > 0) {
      body.appendChild(renderMemoryCitationRolloutIds(rolloutIds));
    }
    details.appendChild(body);
    return details;
  }

  function renderMemoryCitationEntry(entry) {
    const item = el("div", { className: "memoryCitationEntry" });
    const location = el("div", { className: "memoryCitationLocation" });
    location.textContent = formatMemoryCitationLocation(entry);
    item.appendChild(location);

    const note = typeof entry.note === "string" ? entry.note.trim() : "";
    if (note) {
      const noteEl = el("div", { className: "memoryCitationNote" });
      const label = el("span", { className: "memoryCitationNoteLabel" });
      label.textContent = `${i18n.memoryCitationNote || localization.defaults.memoryCitationNote}:`;
      const text = el("span", { className: "memoryCitationNoteText" });
      text.textContent = note;
      noteEl.appendChild(label);
      noteEl.appendChild(text);
      item.appendChild(noteEl);
    }
    return item;
  }

  function renderMemoryCitationRolloutIds(rolloutIds) {
    const section = el("div", { className: "memoryCitationRollouts" });
    const title = el("div", { className: "memoryCitationRolloutsTitle" });
    title.textContent = i18n.memoryCitationRelatedSessions || localization.defaults.memoryCitationRelatedSessions;
    section.appendChild(title);
    const list = el("div", { className: "memoryCitationRolloutList" });
    for (const id of rolloutIds) {
      const code = el("code", { className: "memoryCitationRolloutId" });
      code.textContent = id;
      list.appendChild(code);
    }
    section.appendChild(list);
    return section;
  }

  function normalizeMemoryCitationEntries(value) {
    if (!Array.isArray(value)) return [];
    const entries = [];
    for (const raw of value) {
      if (!raw || typeof raw !== "object") continue;
      const path = typeof raw.path === "string" ? raw.path.trim() : "";
      if (!path) continue;
      entries.push({
        path,
        lineStart: normalizeMemoryCitationLine(raw.lineStart),
        lineEnd: normalizeMemoryCitationLine(raw.lineEnd),
        note: typeof raw.note === "string" ? raw.note.trim() : "",
      });
    }
    return entries;
  }

  function normalizeMemoryCitationRolloutIds(value) {
    if (!Array.isArray(value)) return [];
    return value.map((id) => (typeof id === "string" ? id.trim() : "")).filter((id) => id.length > 0);
  }

  function normalizeMemoryCitationLine(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    const line = Math.floor(value);
    return line > 0 ? line : undefined;
  }

  function formatMemoryCitationLocation(entry) {
    const path = entry && typeof entry.path === "string" ? entry.path : "";
    const lineStart = normalizeMemoryCitationLine(entry && entry.lineStart);
    const lineEnd = normalizeMemoryCitationLine(entry && entry.lineEnd);
    if (lineStart !== undefined && lineEnd !== undefined && lineEnd !== lineStart) {
      return formatTemplate(i18n.memoryCitationEntryRange || localization.defaults.memoryCitationEntryRange, path, lineStart, lineEnd);
    }
    if (lineStart !== undefined) {
      return formatTemplate(i18n.memoryCitationEntryLine || localization.defaults.memoryCitationEntryLine, path, lineStart);
    }
    return path;
  }

  function getMessageModelMetaText(item) {
    if (!item || typeof item !== "object") return "";
    const modelText = typeof item.model === "string" ? item.model.trim() : "";
    if (!modelText) return "";
    const effortText = typeof item.effort === "string" ? item.effort.trim() : "";
    return effortText ? `${modelText} : ${effortText}` : modelText;
  }

  function renderUsage(item, cardKey) {
    const key = typeof cardKey === "string" ? cardKey : "";
    const expanded = key.length > 0 && expandedUsageCardKeys.has(key);
    const row = el("div", { className: "row usage" });
    if (typeof item.messageIndex === "number") row.dataset.messageIndex = String(item.messageIndex);

    const card = el("button", {
      type: "button",
      className: `usageCard${expanded ? " usageCard-expanded" : ""}`,
    });
    card.setAttribute("aria-expanded", expanded ? "true" : "false");
    card.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!key) return;
      const changed = withPageSearchContentMutation(() => {
        const before = expandedUsageCardKeys.has(key);
        if (before) expandedUsageCardKeys.delete(key);
        else expandedUsageCardKeys.add(key);
        return before !== expandedUsageCardKeys.has(key);
      });
      if (changed) render();
    });

    const summary = el("div", { className: "usageSummary" });
    summary.appendChild(el("span", { className: "usageTitle", textContent: getSafeUiText(i18n.usage, localization.defaults.usage) }));
    const modelText = getMessageModelMetaText(item);
    if (modelText) summary.appendChild(el("span", { className: "usageModel", textContent: modelText }));
    const tokenText = formatUsageTokenSummary(item && item.usage);
    if (tokenText) summary.appendChild(el("span", { className: "usageTokens", textContent: tokenText }));
    card.appendChild(summary);

    if (expanded) {
      const details = el("div", { className: "usageDetails" });
      appendUsageDetail(details, i18n.usageInput || localization.defaults.usageInput, getUsageNumber(item?.usage?.inputTokens));
      appendUsageDetail(details, i18n.usageOutput || localization.defaults.usageOutput, getUsageNumber(item?.usage?.outputTokens));
      appendUsageDetail(details, i18n.usageCachedInput || localization.defaults.usageCachedInput, getUsageNumber(item?.usage?.cachedInputTokens));
      appendUsageDetail(details, i18n.usageCacheRead || localization.defaults.usageCacheRead, getUsageNumber(item?.usage?.cacheReadInputTokens));
      appendUsageDetail(details, i18n.usageCacheWrite || localization.defaults.usageCacheWrite, getUsageNumber(item?.usage?.cacheCreationInputTokens));
      appendUsageDetail(details, i18n.usageReasoning || localization.defaults.usageReasoning, getUsageNumber(item?.usage?.reasoningOutputTokens));
      appendUsageDetail(details, i18n.usageTotal || localization.defaults.usageTotal, getUsageNumber(item?.usage?.totalTokens));
      const contextUsed = formatUsageContextUsed(item);
      if (contextUsed) appendUsageDetail(details, i18n.usageContextUsed || localization.defaults.usageContextUsed, contextUsed);
      else appendUsageDetail(details, i18n.usageContextWindow || localization.defaults.usageContextWindow, getUsageNumber(item?.modelContextWindow));
      appendUsageDetail(details, i18n.usageServiceTier || localization.defaults.usageServiceTier, normalizeUsageText(item?.serviceTier));
      appendUsageDetail(details, i18n.usageSpeed || localization.defaults.usageSpeed, normalizeUsageText(item?.speed));
      appendUsageDetail(details, i18n.usageStopReason || localization.defaults.usageStopReason, normalizeUsageText(item?.stopReason));
      appendRateLimitDetails(details, item && item.rateLimits);
      appendTotalUsageDetails(details, item && item.totalUsage);
      if (details.childElementCount > 0) card.appendChild(details);
    }

    row.appendChild(card);
    return row;
  }

  function formatUsageTokenSummary(usage) {
    const input = getUsageNumber(usage && usage.inputTokens);
    const output = getUsageNumber(usage && usage.outputTokens);
    if (input && output) return formatTemplate(getSafeUiText(i18n.usageTokensInOut, localization.defaults.usageTokensInOut), input, output);
    if (input) return formatTemplate(getSafeUiText(i18n.usageTokensIn, localization.defaults.usageTokensIn), input);
    if (output) return formatTemplate(getSafeUiText(i18n.usageTokensOut, localization.defaults.usageTokensOut), output);
    return "";
  }

  function formatUsageContextUsed(item) {
    const inputTokens = item && item.usage && typeof item.usage.inputTokens === "number" ? item.usage.inputTokens : NaN;
    const contextWindow = item && typeof item.modelContextWindow === "number" ? item.modelContextWindow : NaN;
    if (!Number.isFinite(inputTokens) || !Number.isFinite(contextWindow) || contextWindow <= 0) return "";
    const percent = (Math.max(0, inputTokens) / contextWindow) * 100;
    return formatTemplate(
      getSafeUiText(i18n.usageContextUsedValue, localization.defaults.usageContextUsedValue),
      getUsageNumber(inputTokens),
      getUsageNumber(contextWindow),
      formatPercent(percent),
    );
  }

  function appendRateLimitDetails(container, rateLimits) {
    if (!rateLimits || typeof rateLimits !== "object") return;
    appendUsageDetail(container, i18n.usageRateLimitPrimary || localization.defaults.usageRateLimitPrimary, formatRateLimit(rateLimits.primary, "hours"));
    appendUsageDetail(container, i18n.usageRateLimitSecondary || localization.defaults.usageRateLimitSecondary, formatRateLimit(rateLimits.secondary, "days"));
    appendUsageDetail(container, i18n.usageRateLimitPlan || localization.defaults.usageRateLimitPlan, normalizeUsageText(rateLimits.planType));
    appendUsageDetail(container, i18n.usageRateLimitReached || localization.defaults.usageRateLimitReached, normalizeUsageText(rateLimits.reachedType));
  }

  function formatRateLimit(limit, windowUnit) {
    if (!limit || typeof limit !== "object") return "";
    const parts = [];
    if (typeof limit.usedPercent === "number" && Number.isFinite(limit.usedPercent)) {
      parts.push(formatTemplate(getSafeUiText(i18n.usageRateLimitUsed, localization.defaults.usageRateLimitUsed), formatPercent(limit.usedPercent)));
    }
    if (typeof limit.windowMinutes === "number" && Number.isFinite(limit.windowMinutes)) {
      const windowText = formatRateLimitWindow(limit.windowMinutes, windowUnit);
      if (windowText) parts.push(windowText);
    }
    if (typeof limit.resetsAt === "number" && Number.isFinite(limit.resetsAt)) {
      const resetAt = formatUnixSeconds(limit.resetsAt);
      if (resetAt) parts.push(formatTemplate(getSafeUiText(i18n.usageRateLimitResetAt, localization.defaults.usageRateLimitResetAt), resetAt));
    } else if (typeof limit.resetsInSeconds === "number" && Number.isFinite(limit.resetsInSeconds)) {
      parts.push(
        formatTemplate(
          getSafeUiText(i18n.usageRateLimitResetIn, localization.defaults.usageRateLimitResetIn),
          formatDurationSeconds(limit.resetsInSeconds),
        ),
      );
    }
    return parts.join(" / ");
  }

  function formatRateLimitWindow(windowMinutes, unit) {
    if (typeof windowMinutes !== "number" || !Number.isFinite(windowMinutes)) return "";
    if (unit === "hours") {
      return formatTemplate(
        getSafeUiText(i18n.usageRateLimitWindowHours, localization.defaults.usageRateLimitWindowHours),
        formatUsageDecimalNumber(windowMinutes / 60),
      );
    }
    if (unit === "days") {
      return formatTemplate(
        getSafeUiText(i18n.usageRateLimitWindowDays, localization.defaults.usageRateLimitWindowDays),
        formatUsageDecimalNumber(windowMinutes / 1440),
      );
    }
    return formatTemplate(getSafeUiText(i18n.usageRateLimitWindow, localization.defaults.usageRateLimitWindow), getUsageNumber(windowMinutes));
  }

  function appendUsageDetail(container, label, value) {
    if (!(container instanceof HTMLElement)) return;
    const safeLabel = normalizeUsageText(label);
    const safeValue = normalizeUsageText(value);
    if (!safeLabel || !safeValue) return;
    const item = el("div", { className: "usageDetailItem" });
    item.appendChild(el("span", { className: "usageDetailLabel", textContent: safeLabel }));
    item.appendChild(el("span", { className: "usageDetailValue", textContent: safeValue }));
    container.appendChild(item);
  }

  function appendTotalUsageDetails(container, totalUsage) {
    if (!totalUsage || typeof totalUsage !== "object") return;
    const totalLabel = getSafeUiText(i18n.usageCumulative, localization.defaults.usageCumulative);
    const input = getUsageNumber(totalUsage.inputTokens);
    const output = getUsageNumber(totalUsage.outputTokens);
    const total = getUsageNumber(totalUsage.totalTokens);
    const parts = [];
    if (input) parts.push(`${getSafeUiText(i18n.usageInput, localization.defaults.usageInput)} ${input}`);
    if (output) parts.push(`${getSafeUiText(i18n.usageOutput, localization.defaults.usageOutput)} ${output}`);
    if (total) parts.push(`${getSafeUiText(i18n.usageTotal, localization.defaults.usageTotal)} ${total}`);
    if (parts.length > 0) appendUsageDetail(container, totalLabel, parts.join(" / "));
  }

  function getUsageNumber(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    return Math.max(0, Math.floor(value)).toLocaleString();
  }

  function formatUsageDecimalNumber(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    const safe = Math.max(0, value);
    if (Number.isInteger(safe)) return safe.toLocaleString();
    return safe.toLocaleString(undefined, { maximumFractionDigits: 1 });
  }

  function formatPercent(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    const safe = Math.max(0, value);
    const digits = safe >= 10 || Number.isInteger(safe) ? 0 : 1;
    return `${safe.toFixed(digits)}%`;
  }

  function formatUnixSeconds(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    const ms = value * 1000;
    if (!Number.isFinite(ms)) return "";
    const date = new Date(ms);
    if (!Number.isFinite(date.getTime())) return "";
    return formatIsoYmdHms(date.toISOString());
  }

  function formatDurationSeconds(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "";
    let seconds = Math.max(0, Math.floor(value));
    const hours = Math.floor(seconds / 3600);
    seconds -= hours * 3600;
    const minutes = Math.floor(seconds / 60);
    seconds -= minutes * 60;
    const parts = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);
    return parts.join(" ");
  }

  function normalizeUsageText(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function renderEnvironment(item, cardKey) {
    const row = el("div", { className: "row environment" });
    if (typeof item.messageIndex === "number") row.dataset.messageIndex = String(item.messageIndex);

    const card = el("div", { className: "environmentCard" });
    applyTimelineCardWidthState(card, cardKey);

    const summary = el("div", { className: "environmentSummary" });
    summary.appendChild(el("span", { className: "environmentTitle", textContent: getSafeUiText(i18n.environment, localization.defaults.environment) }));
    const branch = normalizeUsageText(item && item.gitBranch);
    if (branch) summary.appendChild(el("span", { className: "environmentMeta", textContent: branch }));
    const commit = normalizeGitCommitDisplay(item && item.gitCommit);
    if (commit) summary.appendChild(el("span", { className: "environmentMeta mono", textContent: commit }));
    if (typeof item.gitDirty === "boolean") {
      summary.appendChild(
        el("span", {
          className: "environmentMeta",
          textContent: item.gitDirty ? getSafeUiText(i18n.environmentDirty, localization.defaults.environmentDirty) : getSafeUiText(i18n.environmentClean, localization.defaults.environmentClean),
        }),
      );
    }
    if (typeof item.timestampIso === "string") {
      const timestamp = el("span", { className: "environmentMeta", textContent: formatIsoYmdHms(item.timestampIso) });
      timestamp.title = item.timestampIso;
      summary.appendChild(timestamp);
    }
    card.appendChild(summary);

    const details = el("div", { className: "environmentDetails" });
    appendUsageDetail(details, i18n.environmentCwd || localization.defaults.environmentCwd, normalizeUsageText(item && item.cwd));
    appendUsageDetail(details, i18n.environmentBranch || localization.defaults.environmentBranch, branch);
    appendUsageDetail(details, i18n.environmentCommit || localization.defaults.environmentCommit, normalizeUsageText(item && item.gitCommit));
    if (details.childElementCount > 0) card.appendChild(details);

    row.appendChild(card);
    return row;
  }

  function normalizeGitCommitDisplay(value) {
    const text = normalizeUsageText(value);
    return text.length > 12 ? text.slice(0, 12) : text;
  }

  function getMessageAttachments(item) {
    if (!item || !Array.isArray(item.attachments)) return [];
    return item.attachments.filter((attachment) => attachment && typeof attachment.type === "string");
  }

  function getTimeGuideAttachmentKind(attachments) {
    if (!Array.isArray(attachments) || attachments.length === 0) return "";
    const hasImage = attachments.some((attachment) => attachment && attachment.type === "image");
    const hasOther = attachments.some((attachment) => attachment && attachment.type !== "image");
    if (hasImage && hasOther) return "mixed";
    if (hasImage) return "image";
    return "attachment";
  }

  function buildTimeGuideAttachmentSummary(attachments) {
    if (!Array.isArray(attachments) || attachments.length === 0) return "";
    const labels = [];
    const seen = new Set();
    let total = 0;
    for (const attachment of attachments) {
      const label = getTimeGuideAttachmentLabel(attachment);
      if (!label) continue;
      total += 1;
      if (seen.has(label)) continue;
      seen.add(label);
      if (labels.length < 3) labels.push(label);
    }
    if (total === 0 || labels.length === 0) return "";
    if (seen.size === 1 && total > 1) return `${labels[0]} \u00d7${total}`;
    const remaining = Math.max(0, seen.size - labels.length);
    const kindSummary = remaining > 0 ? `${labels.join(", ")} +${remaining}` : labels.join(", ");
    if (total > seen.size || remaining > 0) {
      const countLabel = formatTemplate(getSafeUiText(i18n.attachmentTotalCount, localization.defaults.attachmentTotalCount), total);
      return countLabel ? `${kindSummary} / ${countLabel}` : kindSummary;
    }
    return kindSummary;
  }

  function getTimeGuideAttachmentLabel(attachment) {
    if (!attachment || typeof attachment !== "object") return "";
    if (attachment.type === "image") return getSafeUiText(i18n.imageAttachmentLabel, localization.defaults.imageAttachmentLabel);
    return getAttachmentKindLabel(attachment);
  }

  function renderMessageAttachments(attachments, messageItem) {
    const wrap = el("div", { className: "messageAttachments" });
    const previewImages = attachments.filter((attachment) => attachment.type === "image" && canPreviewImage(attachment));
    let pendingImages = [];
    const flushImages = () => {
      if (pendingImages.length === 0) return;
      wrap.appendChild(renderMessageImages(pendingImages, previewImages));
      pendingImages = [];
    };
    for (let attachmentIndex = 0; attachmentIndex < attachments.length; attachmentIndex += 1) {
      const attachment = attachments[attachmentIndex];
      if (attachment.type === "image") {
        pendingImages.push(attachment);
        continue;
      }
      flushImages();
      const card = renderAttachmentCard(attachment, messageItem, attachmentIndex);
      if (card) wrap.appendChild(card);
    }
    flushImages();
    return wrap;
  }

  function renderAttachmentCard(attachment, messageItem, attachmentIndex) {
    if (!attachment || typeof attachment !== "object") return null;
    if (attachment.type === "document") return renderDocumentAttachment(attachment);
    if (attachment.type === "fileReference") return renderFileReferenceAttachment(attachment);
    if (attachment.type === "selectionReference") return renderSelectionReferenceAttachment(attachment);
    if (attachment.type === "notification") return renderTaskNotificationAttachment(attachment, messageItem, attachmentIndex);
    if (attachment.type === "invoke") return renderInvokeAttachment(attachment, messageItem, attachmentIndex);
    return null;
  }

  function renderDocumentAttachment(attachment) {
    const label = getAttachmentLabel(attachment);
    const tooltip = buildAttachmentTitle(attachment);
    const kind = getDocumentKind(attachment);
    const card = el("div", { className: `messageAttachmentCard messageAttachmentCard-document messageAttachmentCard-${kind} fileKind fileKind-${kind}` });
    card.title = tooltip;
    appendAttachmentBadge(card, getAttachmentKindLabel(attachment), tooltip);

    const body = el("div", { className: "messageAttachmentBody" });
    const title = el("div", { className: "messageAttachmentTitle" });
    title.textContent = label;
    title.title = tooltip;
    body.appendChild(title);
    card.appendChild(body);

    const actions = el("div", { className: "messageAttachmentActions" });
    let previewPanel = null;
    if (attachment.previewText) {
      previewPanel = el("pre", { className: "messageAttachmentPreviewPanel", hidden: true });
      previewPanel.textContent = attachment.previewText;
      const previewButton = createAttachmentActionButton(i18n.attachmentPreview || localization.defaults.attachmentPreview, () => {
        const willOpen = previewPanel.hidden;
        previewPanel.hidden = !willOpen;
        previewButton.setAttribute("aria-expanded", willOpen ? "true" : "false");
        card.classList.toggle("messageAttachmentCard-previewOpen", willOpen);
      }, DETAILS_ON_ICON_SVG);
      previewButton.setAttribute("aria-expanded", "false");
      actions.appendChild(previewButton);
    }
    if (attachment.status === "available" && attachment.dataOmitted === true && getAttachmentId(attachment)) {
      actions.appendChild(createAttachmentActionButton(i18n.attachmentSave || localization.defaults.attachmentSave, () => {
        vscode.postMessage({
          type: "saveAttachment",
          attachmentId: getAttachmentId(attachment),
          fsPath: model && typeof model.fsPath === "string" ? model.fsPath : "",
        });
      }, SAVE_ICON_SVG));
    }
    if (actions.childElementCount > 0) card.appendChild(actions);
    if (previewPanel) card.appendChild(previewPanel);
    return card;
  }

  function renderFileReferenceAttachment(attachment) {
    const label = getAttachmentLabel(attachment);
    const tooltip = buildAttachmentTitle(attachment);
    const kind = getFileKind(attachment);
    const card = el("div", { className: `messageAttachmentCard messageAttachmentCard-file messageAttachmentCard-${kind} fileKind fileKind-${kind}` });
    card.title = tooltip;
    appendAttachmentBadge(card, getAttachmentKindLabel(attachment), tooltip);

    const body = el("div", { className: "messageAttachmentBody" });
    const isSentFile = attachment.source === "claudeSendUserFile" && attachment.path && attachment.id;
    const sentFileRequest = isSentFile ? {
      type: "openSentFile", attachmentId: attachment.id,
      fsPath: model && model.fsPath,
    } : null;
    const openFile = () => {
      // Cards may survive an unchanged-model refresh; retain their target but use the current revision.
      if (sentFileRequest) vscode.postMessage({ ...sentFileRequest, revision: sessionInfoSnapshot && sessionInfoSnapshot.revision });
      else vscode.postMessage({ type: "openAttachment", fsPath: attachment.path, line: sanitizePositiveNumber(attachment.line) });
    };
    const title = el(isSentFile ? "button" : "div", { className: "messageAttachmentTitle" });
    if (isSentFile) {
      title.type = "button";
      title.classList.add("toolSentFileName");
      title.addEventListener("click", openFile);
    }
    title.textContent = label;
    title.title = tooltip;
    body.appendChild(title);
    card.appendChild(body);

    if (attachment.path) {
      const actions = el("div", { className: "messageAttachmentActions" });
      actions.appendChild(createAttachmentActionButton(i18n.attachmentOpen || localization.defaults.attachmentOpen, openFile, PATCH_JUMP_ICON_SVG));
      card.appendChild(actions);
    }
    return card;
  }

  function renderSelectionReferenceAttachment(attachment) {
    const label = getAttachmentLabel(attachment);
    const tooltip = buildAttachmentTitle(attachment);
    const card = el("div", { className: "messageAttachmentCard messageAttachmentCard-selection" });
    card.title = tooltip;
    appendAttachmentBadge(card, getAttachmentKindLabel(attachment), tooltip);

    const body = el("div", { className: "messageAttachmentBody" });
    const title = el("div", { className: "messageAttachmentTitle" });
    const location = formatAttachmentLineRange(attachment);
    title.textContent = location ? `${label}${location}` : label;
    title.title = tooltip;
    body.appendChild(title);

    if (attachment.previewText) {
      const preview = el("pre", { className: "messageAttachmentSelectionPreview" });
      preview.textContent = attachment.previewText;
      body.appendChild(preview);
    }
    card.appendChild(body);

    if (attachment.path) {
      const actions = el("div", { className: "messageAttachmentActions" });
      actions.appendChild(createAttachmentActionButton(i18n.attachmentOpen || localization.defaults.attachmentOpen, () => {
        vscode.postMessage({
          type: "openAttachment",
          fsPath: attachment.path,
          line: sanitizePositiveNumber(attachment.line),
        });
      }, PATCH_JUMP_ICON_SVG));
      card.appendChild(actions);
    }
    return card;
  }

  function renderTaskNotificationAttachment(attachment, messageItem, attachmentIndex, internal = false) {
    const statusLabel = getTaskNotificationStatusLabel(attachment && attachment.status);
    const tooltip = [getSafeUiText(i18n.taskNotificationTitle, localization.defaults.taskNotificationTitle), statusLabel, attachment.summary]
      .filter(Boolean)
      .join("\n");
    const card = el("div", { className: "messageAttachmentCard messageAttachmentCard-notification" });
    card.title = tooltip;
    appendAttachmentBadge(card, statusLabel || getSafeUiText(i18n.taskNotificationTitle, localization.defaults.taskNotificationTitle), tooltip);

    const body = el("div", { className: "messageAttachmentBody" });
    const title = el("div", { className: "messageAttachmentTitle" });
    title.textContent = attachment.summary || getSafeUiText(i18n.taskNotificationTitle, localization.defaults.taskNotificationTitle);
    title.title = tooltip;
    body.appendChild(title);

    const usageText = formatTaskNotificationUsage(attachment && attachment.usage);
    if (usageText) {
      const meta = el("div", { className: "messageAttachmentMeta" });
      meta.textContent = `${getSafeUiText(i18n.taskNotificationUsage, localization.defaults.taskNotificationUsage)}: ${usageText}`;
      body.appendChild(meta);
    }

    if (attachment.result) {
      body.appendChild(
        renderAttachmentDetails(
          getSafeUiText(i18n.taskNotificationResult, localization.defaults.taskNotificationResult),
          attachment.result,
          "messageAttachmentStructuredPreview",
          buildNotificationResultDetailKey(attachment, messageItem, attachmentIndex, internal),
        ),
      );
    }
    if (!internal && attachment.details) {
      const details = createNotificationDetailsContainer(attachment.details.stateKey);
      const content = details.lastElementChild;
      appendNotificationDetailFields(content, attachment.details);
      const variants = Array.isArray(attachment.details.rawVariants) ? attachment.details.rawVariants.slice(0, 16) : [];
      if (variants.length) content.appendChild(el("h4", { textContent: i18n.taskDetailRaw }));
      for (const [index, variant] of variants.entries()) {
        if (variants.length > 1) content.appendChild(el("h5", { textContent: formatTemplate(i18n.taskDetailVariant, index + 1) }));
        content.appendChild(el("pre", { className: "messageAttachmentStructuredPreview", textContent: variant.text }));
        if (variant.truncated) content.appendChild(el("p", { textContent: i18n.taskDetailOmitted }));
      }
      body.appendChild(details);
    }
    card.appendChild(body);
    return card;
  }

  function createNotificationDetailsContainer(key) {
    const details = renderAttachmentDetails(i18n.taskDetailDetails, "", "notificationDetailsContent", key);
    details.lastElementChild.replaceWith(el("div", { className: "notificationDetailsContent" }));
    return details;
  }

  function appendNotificationDetailFields(container, details) {
    if (!details || typeof details !== "object") return;
    const fields = ["taskId", "toolUseId", "taskType", "outputFile", "rawStatus", "note", "event", "worktreePath", "worktreeBranch"];
    const list = el("dl", { className: "notificationDetailFields" });
    for (const field of fields) {
      if (typeof details[field] !== "string" || !details[field]) continue;
      list.appendChild(el("dt", { textContent: i18n["taskDetail" + field[0].toUpperCase() + field.slice(1)] }));
      const value = el("dd", {});
      value.appendChild(el("pre", { textContent: details[field] }));
      list.appendChild(value);
    }
    container.appendChild(list);
    if (details.omitted || details.omittedVariants || details.truncatedFields?.length) container.appendChild(el("p", { textContent: i18n.taskDetailOmitted }));
  }

  function renderInvokeAttachment(attachment, messageItem, attachmentIndex) {
    const titleText = attachment.toolName || getSafeUiText(i18n.invokeTitle, localization.defaults.invokeTitle);
    const tooltip = [getSafeUiText(i18n.invokeTitle, localization.defaults.invokeTitle), titleText, attachment.description]
      .filter(Boolean)
      .join("\n");
    const card = el("div", { className: "messageAttachmentCard messageAttachmentCard-invoke" });
    card.title = tooltip;
    appendAttachmentBadge(card, getSafeUiText(i18n.invokeTitle, localization.defaults.invokeTitle), tooltip);

    const body = el("div", { className: "messageAttachmentBody" });
    const title = el("div", { className: "messageAttachmentTitle mono" });
    title.textContent = titleText;
    title.title = tooltip;
    body.appendChild(title);

    if (attachment.description) {
      const description = el("div", { className: "messageAttachmentMeta" });
      description.textContent = `${getSafeUiText(i18n.invokeDescription, localization.defaults.invokeDescription)}: ${attachment.description}`;
      body.appendChild(description);
    }

    if (Array.isArray(attachment.parameters) && attachment.parameters.length > 0) {
      const details = renderAttachmentDetails(
        getSafeUiText(i18n.invokeParameter, localization.defaults.invokeParameter),
        "",
        "messageAttachmentStructuredPreview",
        buildAttachmentDetailKey(attachment, "parameters", messageItem, attachmentIndex),
      );
      const content = details.querySelector(".messageAttachmentStructuredPreview");
      if (content instanceof HTMLElement) {
        content.textContent = "";
        for (const parameter of attachment.parameters) {
          if (!parameter || typeof parameter !== "object") continue;
          const item = el("div", { className: "messageAttachmentParameter" });
          const name = typeof parameter.name === "string" ? parameter.name.trim() : "";
          const value = typeof parameter.value === "string" ? parameter.value : "";
          item.appendChild(el("div", { className: "messageAttachmentParameterName mono", textContent: name || "-" }));
          const valueEl = el("pre", { className: "messageAttachmentParameterValue" });
          valueEl.textContent = value;
          item.appendChild(valueEl);
          content.appendChild(item);
        }
      }
      body.appendChild(details);
    }

    card.appendChild(body);
    return card;
  }

  function buildCrossSessionMessageDetailKey(item) {
    if (item?.type !== "crossSessionMessage" || !Number.isSafeInteger(item.messageIndex) || item.messageIndex <= 0) return "";
    if (typeof item.body !== "string" || !item.body.trim()) return "";
    return `cross-session:${item.messageIndex}:body`;
  }

  function expandCrossSessionMessageForReveal(messageIndex) {
    if (!Number.isSafeInteger(messageIndex) || messageIndex <= 0 || !Array.isArray(model?.items)) return;
    const item = model.items.find((candidate) => candidate.type === "crossSessionMessage" && candidate.messageIndex === messageIndex);
    const key = buildCrossSessionMessageDetailKey(item);
    if (!key) return;
    expandedAttachmentDetails.add(key);
    pageSearchSuppressedTemporaryAttachmentDetailKeys.delete(key);
  }

  function buildNotificationResultDetailKey(attachment, messageItem, attachmentIndex, internal = false) {
    if (internal && attachment?.details) {
      const key = normalizeAttachmentDetailKey(attachment.details.stateKey);
      return key ? `${key}:result` : "";
    }
    return buildAttachmentDetailKey(attachment, "result", messageItem, attachmentIndex);
  }

  function buildAttachmentDetailKey(attachment, detailKind, messageItem, attachmentIndex) {
    if (!attachment || typeof attachment !== "object") return "";
    const kind = typeof detailKind === "string" ? detailKind.trim() : "";
    if (!kind) return "";
    const messageKey =
      messageItem && typeof messageItem.messageIndex === "number" && Number.isFinite(messageItem.messageIndex)
        ? `m:${Math.max(0, Math.floor(messageItem.messageIndex))}`
        : `item:${buildAttachmentDetailMessageFallbackKey(messageItem)}`;
    const identity = buildAttachmentDetailIdentity(attachment, kind);
    const ordinal = normalizeAttachmentDetailOrdinal(attachmentIndex);
    const ordinalKey = ordinal >= 0 ? `:${ordinal}` : "";
    return identity ? `attachment:${messageKey}:${kind}${ordinalKey}:${identity}` : "";
  }

  function normalizeAttachmentDetailOrdinal(value) {
    const ordinal = Number(value);
    return Number.isFinite(ordinal) ? Math.max(0, Math.floor(ordinal)) : -1;
  }

  function buildAttachmentDetailMessageFallbackKey(messageItem) {
    if (!messageItem || typeof messageItem !== "object") return "unknown";
    return stableStringHash(
      [
        messageItem.role || "",
        messageItem.timestampIso || "",
        messageItem.bookmarkKey || "",
        stableStringHash(messageItem.text || ""),
      ].join("\n"),
    );
  }

  function buildAttachmentDetailIdentity(attachment, detailKind) {
    if (attachment.type === "notification") {
      const signature = [
        "notification",
        attachment.source || "",
        attachment.status || "",
        attachment.summary || "",
        stableStringHash(attachment.result || ""),
        stableStringHash(JSON.stringify(attachment.usage || {})),
      ].join("\n");
      return stableStringHash(signature);
    }
    if (attachment.type === "invoke") {
      const parameterSignature = Array.isArray(attachment.parameters)
        ? attachment.parameters
            .map((parameter) => `${parameter && parameter.name ? parameter.name : ""}\u0000${parameter && parameter.value ? parameter.value : ""}`)
            .join("\u0001")
        : "";
      const signature = [
        "invoke",
        attachment.source || "",
        attachment.toolName || "",
        attachment.description || "",
        detailKind,
        stableStringHash(parameterSignature),
      ].join("\n");
      return stableStringHash(signature);
    }
    return "";
  }

  function normalizeAttachmentDetailKey(value) {
    return typeof value === "string" ? value.trim().slice(0, 512) : "";
  }

  function isAttachmentDetailOpen(detailKey) {
    const key = normalizeAttachmentDetailKey(detailKey);
    if (!key) return false;
    return expandedAttachmentDetails.has(key) || pageSearchTemporaryAttachmentDetailKeys.has(key);
  }

  function renderAttachmentDetails(summaryText, contentText, contentClassName, detailKey) {
    const details = el("details", { className: "messageAttachmentDetails" });
    const normalizedKey = normalizeAttachmentDetailKey(detailKey);
    if (normalizedKey) details.dataset.attachmentDetailKey = normalizedKey;
    details.open = isAttachmentDetailOpen(normalizedKey);
    const summary = el("summary", { className: "messageAttachmentDetailsSummary" });
    const label = el("span", { className: "messageAttachmentDetailsLabel" });
    label.textContent = summaryText;
    summary.appendChild(label);
    details.appendChild(summary);
    const content = el("pre", { className: contentClassName || "messageAttachmentStructuredPreview" });
    content.textContent = contentText;
    details.appendChild(content);
    attachControlledDetailsToggle(details, summary, normalizedKey);
    return details;
  }

  function attachControlledDetailsToggle(details, summary, detailKey) {
    if (!(details instanceof HTMLDetailsElement) || !(summary instanceof HTMLElement)) return;
    const normalizedKey = normalizeAttachmentDetailKey(detailKey);
    const toggle = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const applyToggle = () => setAttachmentDetailsExpanded(details, normalizedKey, !details.open);
      if (isPageSearchOpen()) {
        withPageSearchContentMutation(applyToggle, {
          refreshImmediately: true,
          refreshOptions: buildActivePageSearchRefreshOptions({ preserveIndex: true, reveal: false }),
        });
      } else {
        applyToggle();
      }
    };
    summary.addEventListener("click", toggle);
  }

  function setAttachmentDetailsExpanded(details, key, expanded) {
    details.open = expanded;
    if (!key) return true;
    const beforePersistent = expandedAttachmentDetails.has(key);
    const beforeTemporary = pageSearchTemporaryAttachmentDetailKeys.has(key);
    if (expanded) {
      pageSearchSuppressedTemporaryAttachmentDetailKeys.delete(key);
      expandedAttachmentDetails.add(key);
    } else {
      expandedAttachmentDetails.delete(key);
      pageSearchTemporaryAttachmentDetailKeys.delete(key);
      if (isPageSearchOpen()) pageSearchSuppressedTemporaryAttachmentDetailKeys.add(key);
      if (pageSearchTemporaryAttachmentDetailKeys.size === 0) pageSearchTemporaryAttachmentExpansionActive = false;
    }
    return beforePersistent !== expandedAttachmentDetails.has(key)
      || beforeTemporary !== pageSearchTemporaryAttachmentDetailKeys.has(key);
  }

  function getTaskNotificationStatusLabel(status) {
    if (status === "completed") return getSafeUiText(i18n.taskNotificationStatusCompleted, localization.defaults.taskNotificationStatusCompleted);
    if (status === "failed") return getSafeUiText(i18n.taskNotificationStatusFailed, localization.defaults.taskNotificationStatusFailed);
    if (status === "running") return getSafeUiText(i18n.taskNotificationStatusRunning, localization.defaults.taskNotificationStatusRunning);
    if (status === "cancelled") return getSafeUiText(i18n.taskNotificationStatusCancelled, localization.defaults.taskNotificationStatusCancelled);
    return getSafeUiText(i18n.taskNotificationStatusUnknown, localization.defaults.taskNotificationStatusUnknown);
  }

  function formatTaskNotificationUsage(usage) {
    if (!usage || typeof usage !== "object") return "";
    const parts = [];
    if (typeof usage.subagentTokens === "number" && Number.isFinite(usage.subagentTokens)) {
      parts.push(
        formatTemplate(
          getSafeUiText(i18n.taskNotificationUsageTokens, localization.defaults.taskNotificationUsageTokens),
          getUsageNumber(usage.subagentTokens),
        ),
      );
    }
    if (typeof usage.toolUses === "number" && Number.isFinite(usage.toolUses)) {
      parts.push(
        formatTemplate(
          getSafeUiText(i18n.taskNotificationUsageToolUses, localization.defaults.taskNotificationUsageToolUses),
          getUsageNumber(usage.toolUses),
        ),
      );
    }
    if (typeof usage.durationMs === "number" && Number.isFinite(usage.durationMs)) {
      parts.push(formatDurationMs(usage.durationMs));
    }
    return parts.filter(Boolean).join(" / ");
  }

  function appendAttachmentBadge(card, label, tooltip) {
    const badge = el("div", { className: "messageAttachmentBadge" });
    if (tooltip) badge.title = tooltip;
    badge.appendChild(el("span", { className: "messageAttachmentBadgeIcon fileKindIcon", "aria-hidden": "true" }));
    const text = el("span", { className: "messageAttachmentBadgeText" });
    text.textContent = label;
    badge.appendChild(text);
    card.appendChild(badge);
  }

  function createAttachmentActionButton(label, onClick, iconSvg) {
    const button = el("button", { type: "button", className: "messageAttachmentAction" });
    button.title = label;
    button.setAttribute("aria-label", label);
    if (iconSvg) {
      const icon = el("span", { className: "messageAttachmentActionIcon", "aria-hidden": "true" });
      icon.innerHTML = iconSvg;
      button.appendChild(icon);
    } else {
      button.textContent = label;
    }
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  function getAttachmentId(attachment) {
    return attachment && typeof attachment.id === "string" ? attachment.id.trim() : "";
  }

  function getAttachmentLabel(attachment) {
    const generatedLabel = resolveAttachmentDisplayLabel(attachment && attachment.displayLabel);
    if (generatedLabel) return generatedLabel;
    const label = attachment && typeof attachment.label === "string" ? attachment.label.trim() : "";
    if (label) return label;
    if (attachment?.type === "document") return i18n.attachmentDocument || localization.defaults.attachmentDocument;
    if (attachment?.type === "selectionReference") return i18n.attachmentSelection || localization.defaults.attachmentSelection;
    if (attachment?.type === "notification") return i18n.taskNotificationTitle || localization.defaults.taskNotificationTitle;
    if (attachment?.type === "invoke") return attachment.toolName || i18n.invokeTitle || localization.defaults["invokeTitle"];
    return i18n.attachmentFileReference || localization.defaults.attachmentFileReference;
  }

  function resolveAttachmentDisplayLabel(value) {
    if (!value || typeof value !== "object") return "";
    switch (value.kind) {
      case "document":
        if (value.documentKind === "pdf") return i18n.attachmentAutoPdf || localization.defaults.attachmentAutoPdf;
        if (value.documentKind === "text") return i18n.attachmentAutoText || localization.defaults.attachmentAutoText;
        return value.documentKind === "generic" ? i18n.attachmentAutoDocument || localization.defaults.attachmentAutoDocument : "";
      case "fileReference": return i18n.attachmentAutoFileReference || localization.defaults.attachmentAutoFileReference;
      case "selection": return i18n.attachmentSelection || localization.defaults.attachmentSelection;
      case "image":
      case "pastedText":
      case "truncatedText": {
        if (!Number.isSafeInteger(value.id) || value.id < 1 || value.id > 0x7fffffff) return "";
        if (value.kind === "image") return formatTemplate(i18n.attachmentAutoImage || localization.defaults.attachmentAutoImage, value.id);
        const count = value.additionalLineCount;
        if (value.kind === "pastedText" && count === undefined) {
          return formatTemplate(i18n.attachmentPastedText || localization.defaults.attachmentPastedText, value.id);
        }
        if (typeof count !== "string" || count.length > 4096 || !/^\d+$/u.test(count) ||
            !Number.isSafeInteger(Number(count)) || Number(count) < (value.kind === "pastedText" ? 1 : 0)) return "";
        return formatTemplate(value.kind === "pastedText"
          ? i18n.attachmentPastedTextLines || localization.defaults.attachmentPastedTextLines
          : i18n.attachmentTruncatedTextLines || localization.defaults.attachmentTruncatedTextLines, value.id, count);
      }
      default: return "";
    }
  }

  function getDocumentKind(attachment) {
    const kind = typeof attachment?.documentKind === "string" ? attachment.documentKind : "generic";
    if (kind === "pdf" || kind === "text") return kind;
    return "generic";
  }

  function getFileKind(attachment) {
    const kind = typeof attachment?.fileKind === "string" ? attachment.fileKind : "generic";
    if (kind === "pdf" || kind === "word" || kind === "excel" || kind === "powerpoint" || kind === "text" || kind === "code" || kind === "archive" || kind === "image") return kind;
    return "generic";
  }

  function getAttachmentKindLabel(attachment) {
    if (attachment?.type === "document") {
      const kind = getDocumentKind(attachment);
      if (kind === "pdf") return i18n.attachmentPdf || localization.defaults.attachmentPdf;
      if (kind === "text") return i18n.attachmentText || localization.defaults.attachmentText;
      return i18n.attachmentDocument || localization.defaults.attachmentDocument;
    }
    if (attachment?.type === "selectionReference") return i18n.attachmentSelection || localization.defaults.attachmentSelection;
    if (attachment?.type === "notification") return getTaskNotificationStatusLabel(attachment.status);
    if (attachment?.type === "invoke") return i18n.invokeTitle || localization.defaults.invokeTitle;
    if (attachment?.source === "claudeIdeOpenedFile") return i18n.attachmentOpenedFile || localization.defaults.attachmentOpenedFile;
    const kind = getFileKind(attachment);
    if (kind === "pdf") return i18n.attachmentPdf || localization.defaults.attachmentPdf;
    if (kind === "word") return i18n.attachmentWord || localization.defaults.attachmentWord;
    if (kind === "excel") return i18n.attachmentExcel || localization.defaults.attachmentExcel;
    if (kind === "powerpoint") return i18n.attachmentPowerPoint || localization.defaults.attachmentPowerPoint;
    if (kind === "archive") return i18n.attachmentArchive || localization.defaults.attachmentArchive;
    if (kind === "text") return i18n.attachmentText || localization.defaults.attachmentText;
    if (kind === "code") return i18n.attachmentCode || localization.defaults.attachmentCode;
    if (kind === "image") return i18n.attachmentImageReference || localization.defaults.attachmentImageReference;
    return i18n.attachmentGenericFile || localization.defaults.attachmentGenericFile;
  }

  function buildAttachmentTitle(attachment) {
    const parts = [getAttachmentLabel(attachment)];
    if (attachment?.path) parts.push(attachment.path);
    if (attachment?.type === "document") {
      const meta = buildDocumentAttachmentMeta(attachment);
      if (meta) parts.push(meta);
    } else if (attachment?.mimeType) {
      parts.push(attachment.mimeType);
    }
    return parts.filter(Boolean).join("\n");
  }

  function buildDocumentAttachmentMeta(attachment) {
    const parts = [];
    if (attachment.mimeType) parts.push(attachment.mimeType);
    if (Number.isFinite(Number(attachment.byteLength))) parts.push(formatByteCount(Number(attachment.byteLength)));
    if (attachment.status === "unavailable") parts.push(formatAttachmentUnavailableReason(attachment.reason));
    return parts.filter(Boolean).join(" / ");
  }

  function formatAttachmentUnavailableReason(reason) {
    if (reason === "tooLarge") return i18n.attachmentTooLarge || localization.defaults.attachmentTooLarge;
    if (reason === "unsupported") return i18n.attachmentUnsupported || localization.defaults.attachmentUnsupported;
    if (reason === "missing") return i18n.attachmentMissing || localization.defaults.attachmentMissing;
    if (reason === "disabled") return i18n.imageDisabled || localization.defaults.imageDisabled;
    return i18n.attachmentUnavailable || localization.defaults.attachmentUnavailable;
  }

  function formatAttachmentLineRange(attachment) {
    const line = sanitizePositiveNumber(attachment?.line);
    const endLine = sanitizePositiveNumber(attachment?.endLine);
    if (!line) return "";
    if (endLine && endLine > line) return `:${line}-${endLine}`;
    return `:${line}`;
  }

  function sanitizePositiveNumber(value) {
    const num = Number(value);
    return Number.isFinite(num) && num >= 1 ? Math.floor(num) : undefined;
  }

  function formatByteCount(value) {
    const bytes = Math.max(0, Math.floor(Number(value) || 0));
    if (bytes < 1024) return `${bytes} B`;
    const kib = bytes / 1024;
    if (kib < 1024) return `${kib.toFixed(kib >= 10 ? 0 : 1)} KiB`;
    const mib = kib / 1024;
    return `${mib.toFixed(mib >= 10 ? 0 : 1)} MiB`;
  }

  function renderMessageImages(images, allPreviewImages) {
    const thumbnailSize = imageSettings.thumbnailSize || "medium";
    const wrap = el("div", { className: `messageImages messageImages-${thumbnailSize}` });
    const previewImages = Array.isArray(allPreviewImages) ? allPreviewImages : images.filter(canPreviewImage);
    for (const image of images) {
      wrap.appendChild(renderMessageImage(image, previewImages, previewImages.indexOf(image)));
    }
    return wrap;
  }

  function getImageAttachmentLabel(value, displayLabel) {
    const generatedLabel = resolveAttachmentDisplayLabel(displayLabel);
    if (generatedLabel) return generatedLabel;
    const label = typeof value === "string" ? value.trim() : "";
    if (label && label !== "Image attachment" && label !== "image-attachment") return label;
    return getSafeUiText(i18n.imageAttachmentLabel, localization.defaults.imageAttachmentLabel);
  }

  function renderMessageImage(image, previewImages, previewIndex) {
    const label = getImageAttachmentLabel(image.label, image.displayLabel);
    const imageId = getImageId(image);
    const src = getImageSrc(image);

    if (isSafeDataImageSrc(src)) {
      const frame = el("button", {
        className: "messageImageFrame messageImageFrame-available",
        type: "button",
        title: i18n.imageOpenPreview || label,
      });
      frame.setAttribute("aria-label", i18n.imageOpenPreview || label);
      const img = el("img", { className: "messageImage", alt: label, loading: "lazy" });
      img.src = src;
      img.title = label;
      frame.appendChild(img);
      frame.addEventListener("click", () => {
        openImagePreview(previewImages, previewIndex);
      });
      return frame;
    }

    if (canRequestImageData(image)) {
      const frame = el("button", {
        className: "messageImageFrame messageImageFrame-available messageImageFrame-loading",
        type: "button",
        title: getImageLoadingText(),
      });
      frame.dataset.imageId = imageId;
      frame.dataset.imageLabel = label;
      frame.setAttribute("aria-label", label);
      frame.appendChild(renderImageLoadingContent());
      frame.addEventListener("click", () => {
        requestImageData(imageId);
        openImagePreview(previewImages, previewIndex);
      });
      observeLazyImageFrame(frame);
      return frame;
    }

    const frame = el("div", { className: "messageImageFrame" });
    frame.classList.add("messageImageFrame-unavailable");
    const title = el("div", { className: "messageImageUnavailableTitle" });
    title.textContent = i18n.imageUnavailable || localization.defaults.imageUnavailable;
    frame.appendChild(title);

    const reason = el("div", { className: "messageImageUnavailableReason" });
    reason.textContent = formatImageUnavailableReason(image);
    frame.appendChild(reason);
    return frame;
  }

  function isSafeDataImageSrc(src) {
    return typeof src === "string" && /^data:image\/(?:png|jpeg|gif|webp)(?:;[^,]*)?,/i.test(src.trim());
  }

  function isPreviewableImage(image) {
    return !!(image && image.status === "available" && isSafeDataImageSrc(getImageSrc(image)));
  }

  function canPreviewImage(image) {
    return isPreviewableImage(image) || canRequestImageData(image);
  }

  function canRequestImageData(image) {
    return !!(
      image &&
      image.status === "available" &&
      image.dataOmitted === true &&
      getImageId(image) &&
      !failedImageIds.has(getImageId(image))
    );
  }

  function getImageId(image) {
    return image && typeof image.id === "string" ? image.id.trim() : "";
  }

  function getImageSrc(image) {
    const directSrc = image && typeof image.src === "string" ? image.src.trim() : "";
    if (isSafeDataImageSrc(directSrc)) return directSrc;
    const cached = imageDataById.get(getImageId(image));
    const cachedSrc = cached && typeof cached.src === "string" ? cached.src.trim() : "";
    return isSafeDataImageSrc(cachedSrc) ? cachedSrc : "";
  }

  function getImageLoadingText() {
    return getSafeUiText(i18n.imageLoading, localization.defaults.imageLoading);
  }

  function renderImageLoadingContent() {
    const text = el("div", { className: "messageImageLoadingText" });
    text.textContent = getImageLoadingText();
    return text;
  }

  function observeLazyImageFrame(frame) {
    if (!(frame instanceof HTMLElement)) return;
    const imageId = typeof frame.dataset.imageId === "string" ? frame.dataset.imageId : "";
    if (!imageId) return;
    if (imageDataById.has(imageId)) {
      applyImageDataToFrame(frame, imageId);
      return;
    }
    if (lazyImageObserver) {
      lazyImageObserver.observe(frame);
      return;
    }
    requestImageData(imageId);
  }

  function resetImageDataCache() {
    imageDataById.clear();
    pendingImageIds.clear();
    failedImageIds.clear();
    if (lazyImageObserver) lazyImageObserver.disconnect();
  }

  function requestImageData(imageId) {
    const safeImageId = typeof imageId === "string" ? imageId.trim() : "";
    if (!safeImageId || safeImageId.length > 160) return;
    if (imageDataById.has(safeImageId) || pendingImageIds.has(safeImageId) || failedImageIds.has(safeImageId)) return;
    pendingImageIds.add(safeImageId);
    vscode.postMessage({
      type: "requestImageData",
      fsPath: model && typeof model.fsPath === "string" ? model.fsPath : "",
      imageId: safeImageId,
    });
  }

  function handleImageDataMessage(msg) {
    const imageId = typeof msg.imageId === "string" ? msg.imageId.trim() : "";
    if (!imageId) return;
    if (!isCurrentModelMessage(msg)) return;

    pendingImageIds.delete(imageId);
    const src = typeof msg.src === "string" ? msg.src.trim() : "";
    if (!isSafeDataImageSrc(src)) {
      failedImageIds.add(imageId);
      updateImageFailureElements(imageId);
      return;
    }

    failedImageIds.delete(imageId);
    imageDataById.set(imageId, {
      src,
      mimeType: typeof msg.mimeType === "string" ? msg.mimeType : "",
      label: typeof msg.label === "string" ? msg.label : "",
    });
    trimCachedImageData();
    updateLoadedImageElements(imageId);
    syncOpenImagePreviewAfterImageLoad(imageId);
  }

  function handleImageDataFailedMessage(msg) {
    const imageId = typeof msg.imageId === "string" ? msg.imageId.trim() : "";
    if (!imageId) return;
    if (!isCurrentModelMessage(msg)) return;
    pendingImageIds.delete(imageId);
    failedImageIds.add(imageId);
    updateImageFailureElements(imageId);
  }

  function handlePatchEntryDetailsMessage(msg) {
    if (!isCurrentModelMessage(msg)) return;
    const entryId = getPatchEntryId({ id: msg.entryId });
    const entry = msg.entry && typeof msg.entry === "object" ? msg.entry : null;
    if (!entryId || !entry) return;

    withPageSearchContentMutation(
      () => {
        const wasPending = patchEntryDetailsLoading.has(entryId) || patchEntryDetailsFailed.has(entryId);
        const hadLoaded = patchEntryDetailsById.has(entryId);
        patchEntryDetailsLoading.delete(entryId);
        patchEntryDetailsFailed.delete(entryId);
        patchEntryDetailsById.set(entryId, {
          ...entry,
          id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : entryId,
          detailsOmitted: false,
        });
        refreshPatchEntryDetails(entryId);
        return wasPending || !hadLoaded;
      },
      { refreshImmediately: true },
    );
  }

  function handlePatchEntryDetailsFailedMessage(msg) {
    if (!isCurrentModelMessage(msg)) return;
    const entryId = getPatchEntryId({ id: msg.entryId });
    if (!entryId) return;

    withPageSearchContentMutation(
      () => {
        const wasLoading = patchEntryDetailsLoading.has(entryId);
        const hadSameFailure = patchEntryDetailsFailed.has(entryId);
        // True no-op re-delivery of an identical failure: don't re-render the error body
        // (which would destroy existing page-search marks) and don't advance the revision.
        if (!wasLoading && hadSameFailure) return false;
        patchEntryDetailsLoading.delete(entryId);
        patchEntryDetailsFailed.add(entryId);
        refreshPatchEntryDetails(entryId);
        return true;
      },
      { refreshImmediately: true },
    );
  }

  function isCurrentModelMessage(msg) {
    const messagePath = typeof msg.fsPath === "string" ? msg.fsPath : "";
    const modelPath = model && typeof model.fsPath === "string" ? model.fsPath : "";
    return !messagePath || !modelPath || messagePath === modelPath;
  }

  function trimCachedImageData() {
    while (imageDataById.size > MAX_CACHED_IMAGE_DATA) {
      const firstKey = imageDataById.keys().next().value;
      if (typeof firstKey !== "string") return;
      imageDataById.delete(firstKey);
    }
  }

  function updateLoadedImageElements(imageId) {
    for (const frame of document.querySelectorAll(".messageImageFrame[data-image-id]")) {
      if (!(frame instanceof HTMLElement) || frame.dataset.imageId !== imageId) continue;
      applyImageDataToFrame(frame, imageId);
    }
  }

  function applyImageDataToFrame(frame, imageId) {
    const cached = imageDataById.get(imageId);
    if (!cached || !isSafeDataImageSrc(cached.src)) return;
    if (lazyImageObserver) lazyImageObserver.unobserve(frame);

    const currentImage = findCurrentImageAttachment(imageId);
    const label = currentImage ? getImageAttachmentLabel(currentImage.label, currentImage.displayLabel)
      : getImageAttachmentLabel(frame.dataset.imageLabel || cached.label);
    const img = el("img", { className: "messageImage", alt: label, loading: "lazy" });
    img.src = cached.src;
    img.title = label;
    frame.classList.remove("messageImageFrame-loading");
    frame.classList.add("messageImageFrame-available");
    frame.title = i18n.imageOpenPreview || label;
    frame.setAttribute("aria-label", i18n.imageOpenPreview || label);
    frame.replaceChildren(img);
  }

  function findCurrentImageAttachment(imageId) {
    if (!imageId || !model || !Array.isArray(model.items)) return null;
    for (const item of model.items) {
      const attachments = Array.isArray(item.attachments) ? item.attachments : [];
      const found = attachments.find((attachment) => attachment.type === "image" && attachment.id === imageId);
      if (found) return found;
    }
    return null;
  }

  function updateImageFailureElements(imageId) {
    for (const frame of document.querySelectorAll(".messageImageFrame[data-image-id]")) {
      if (!(frame instanceof HTMLElement) || frame.dataset.imageId !== imageId) continue;
      if (lazyImageObserver) lazyImageObserver.unobserve(frame);
      frame.className = "messageImageFrame messageImageFrame-unavailable";
      frame.removeAttribute("data-image-id");
      frame.replaceChildren();
      const title = el("div", { className: "messageImageUnavailableTitle" });
      title.textContent = i18n.imageUnavailable || localization.defaults.imageUnavailable;
      const reason = el("div", { className: "messageImageUnavailableReason" });
      reason.textContent = i18n.imageInvalid || localization.defaults.imageInvalid;
      frame.appendChild(title);
      frame.appendChild(reason);
      if (frame instanceof HTMLButtonElement) frame.disabled = true;
    }
  }

  function syncOpenImagePreviewAfterImageLoad(imageId) {
    if (!imagePreview || !Array.isArray(imagePreview.images)) return;
    const cached = imageDataById.get(imageId);
    if (!cached || !isSafeDataImageSrc(cached.src)) return;

    let changed = false;
    for (const image of imagePreview.images) {
      if (!image || image.imageId !== imageId) continue;
      image.src = cached.src;
      changed = true;
    }
    if (!changed) return;

    const preview = ensureImagePreview();
    const current = getCurrentPreviewImage();
    if (current && current.imageId === imageId) {
      applyImagePreviewCurrentImage();
    }
    renderImagePreviewThumbnails(preview);
  }

  function formatImageUnavailableReason(image) {
    const reason = image && typeof image.reason === "string" ? image.reason : "";
    if (reason === "tooLarge") return i18n.imageTooLarge || localization.defaults.imageTooLarge;
    if (reason === "unsupported") return i18n.imageUnsupported || localization.defaults.imageUnsupported;
    if (reason === "missing") return i18n.imageMissing || localization.defaults.imageMissing;
    if (reason === "remote") return i18n.imageRemote || localization.defaults.imageRemote;
    if (reason === "disabled") return i18n.imageDisabled || localization.defaults.imageDisabled;
    return i18n.imageInvalid || localization.defaults.imageInvalid;
  }

  function openImagePreview(images, index) {
    const previewImages = Array.isArray(images) ? images.filter(canPreviewImage).map(toPreviewImage) : [];
    if (previewImages.length === 0) return;
    hideTurnQuotaTooltip();
    if (isMermaidPaneOpen()) closeMermaidPane({ restoreFocus: false });
    const safeIndex = Number.isFinite(index)
      ? Math.min(previewImages.length - 1, Math.max(0, Math.floor(index)))
      : 0;
    const preview = ensureImagePreview();
    imagePreview = {
      images: previewImages,
      index: safeIndex,
      actualSize: false,
    };
    preview.overlay.hidden = false;
    document.body.classList.add("imagePreviewOpen");
    renderImagePreviewThumbnails(preview);
    applyImagePreviewCurrentImage();
    scheduleRunningTurnFallbackUpdate();
    preview.closeButton.focus();
  }

  function closeImagePreview() {
    const preview = ensureImagePreview();
    preview.overlay.hidden = true;
    preview.image.removeAttribute("src");
    preview.thumbnailStrip.replaceChildren();
    document.body.classList.remove("imagePreviewOpen");
    imagePreview = null;
    scheduleRunningTurnFallbackUpdate();
  }

  function isImagePreviewOpen() {
    return !!imagePreview && !!document.querySelector(".imagePreviewOverlay:not([hidden])");
  }

  function toggleImagePreviewSize() {
    if (!imagePreview) return;
    imagePreview.actualSize = !imagePreview.actualSize;
    syncImagePreviewControls();
  }

  function navigateImagePreview(delta) {
    if (!imagePreview || !Array.isArray(imagePreview.images) || imagePreview.images.length <= 1) return;
    const nextIndex = clampImagePreviewIndex(imagePreview.index + delta, imagePreview.images.length);
    if (nextIndex === imagePreview.index) return;
    imagePreview.index = nextIndex;
    imagePreview.actualSize = false;
    applyImagePreviewCurrentImage();
  }

  function applyImagePreviewCurrentImage() {
    const preview = ensureImagePreview();
    const image = getCurrentPreviewImage();
    if (!image) {
      closeImagePreview();
      return;
    }

    const src = getPreviewImageSrc(image);
    if (isSafeDataImageSrc(src)) {
      preview.image.src = src;
      preview.image.classList.remove("imagePreviewImage-loading");
    } else {
      preview.image.removeAttribute("src");
      preview.image.classList.add("imagePreviewImage-loading");
      requestImageData(image.imageId);
    }
    preview.image.alt = image.label;
    preview.image.title = image.label;
    preview.saveButton.disabled = !image.imageId || !isSafeDataImageSrc(src);
    updateImagePreviewActiveThumbnail(preview);
    syncImagePreviewControls();
  }

  function syncImagePreviewControls() {
    const preview = ensureImagePreview();
    const actualSize = !!(imagePreview && imagePreview.actualSize);
    const hasImages = !!(imagePreview && Array.isArray(imagePreview.images) && imagePreview.images.length > 0);
    if (hasImages) {
      for (const image of imagePreview.images) image.label = getImageAttachmentLabel(image.sourceLabel, image.displayLabel);
      const current = getCurrentPreviewImage();
      if (current) preview.image.alt = preview.image.title = current.label;
      for (const thumb of preview.thumbnailStrip.querySelectorAll(".imagePreviewThumb")) {
        const image = imagePreview.images[Number(thumb.dataset.previewIndex)];
        if (!image) continue;
        thumb.title = image.label;
        thumb.setAttribute("aria-label", image.label);
      }
    }
    preview.overlay.classList.toggle("imagePreviewOverlay-actual", actualSize);
    preview.gallery.hidden = !hasImages;
    const label = actualSize
      ? i18n.imageFitPreview || localization.defaults.imageFitPreview
      : i18n.imageActualSize || localization.defaults.imageActualSize;
    preview.sizeButton.title = label;
    preview.sizeButton.setAttribute("aria-label", label);
    preview.sizeButton.innerHTML = actualSize ? CARD_RESTORE_ICON_SVG : CARD_EXPAND_ICON_SVG;
    preview.saveButton.title = i18n.imageSave || localization.defaults.imageSave;
    preview.saveButton.setAttribute("aria-label", i18n.imageSave || localization.defaults.imageSave);
    preview.closeButton.title = i18n.imageClosePreview || localization.defaults.imageClosePreview;
    preview.closeButton.setAttribute("aria-label", i18n.imageClosePreview || localization.defaults.imageClosePreview);
    preview.prevButton.title = i18n.imagePrevious || localization.defaults.imagePrevious;
    preview.prevButton.setAttribute("aria-label", i18n.imagePrevious || localization.defaults.imagePrevious);
    preview.nextButton.title = i18n.imageNext || localization.defaults.imageNext;
    preview.nextButton.setAttribute("aria-label", i18n.imageNext || localization.defaults.imageNext);
    updateImagePreviewGalleryScrollState(preview);
  }

  function saveImagePreview() {
    const image = getCurrentPreviewImage();
    if (!image || !image.imageId) return;
    vscode.postMessage({
      type: "saveImage",
      imageId: image.imageId,
      fsPath: model && typeof model.fsPath === "string" ? model.fsPath : "",
    });
  }

  function getCurrentPreviewImage() {
    if (!imagePreview || !Array.isArray(imagePreview.images) || imagePreview.images.length === 0) return null;
    const index = clampImagePreviewIndex(imagePreview.index, imagePreview.images.length);
    imagePreview.index = index;
    return imagePreview.images[index] || null;
  }

  function toPreviewImage(image) {
    const label = getImageAttachmentLabel(image.label, image.displayLabel);
    const imageId = getImageId(image);
    return {
      imageId,
      src: getImageSrc(image),
      label,
      sourceLabel: image.label,
      displayLabel: image.displayLabel,
    };
  }

  function getPreviewImageSrc(image) {
    if (!image) return "";
    const directSrc = typeof image.src === "string" ? image.src.trim() : "";
    if (isSafeDataImageSrc(directSrc)) return directSrc;
    const cached = imageDataById.get(typeof image.imageId === "string" ? image.imageId : "");
    const cachedSrc = cached && typeof cached.src === "string" ? cached.src.trim() : "";
    return isSafeDataImageSrc(cachedSrc) ? cachedSrc : "";
  }

  function clampImagePreviewIndex(index, length) {
    if (!Number.isFinite(index) || length <= 0) return 0;
    return Math.min(length - 1, Math.max(0, Math.floor(index)));
  }

  function renderImagePreviewThumbnails(preview) {
    preview.thumbnailStrip.replaceChildren();
    if (!imagePreview || !Array.isArray(imagePreview.images) || imagePreview.images.length === 0) {
      updateImagePreviewGalleryScrollState(preview);
      return;
    }

    imagePreview.images.forEach((image, index) => {
      const button = el("button", {
        className: "imagePreviewThumb",
        type: "button",
        title: image.label,
      });
      button.dataset.previewIndex = String(index);
      button.setAttribute("aria-label", image.label);
      const src = getPreviewImageSrc(image);
      if (isSafeDataImageSrc(src)) {
        const thumb = el("img", { className: "imagePreviewThumbImage", alt: "" });
        thumb.src = src;
        button.appendChild(thumb);
      } else {
        button.classList.add("imagePreviewThumb-loading");
      }
      button.addEventListener("click", () => {
        if (!imagePreview) return;
        imagePreview.index = index;
        imagePreview.actualSize = false;
        applyImagePreviewCurrentImage();
        button.blur();
        preview.overlay.focus({ preventScroll: true });
      });
      preview.thumbnailStrip.appendChild(button);
    });

    updateImagePreviewActiveThumbnail(preview);
    requestAnimationFrame(() => updateImagePreviewGalleryScrollState(preview));
  }

  function updateImagePreviewActiveThumbnail(preview) {
    const activeIndex = imagePreview ? imagePreview.index : -1;
    for (const thumb of preview.thumbnailStrip.querySelectorAll(".imagePreviewThumb")) {
      const index = Number(thumb.dataset.previewIndex);
      const active = index === activeIndex;
      thumb.classList.toggle("imagePreviewThumb-active", active);
      thumb.setAttribute("aria-current", active ? "true" : "false");
      if (active) {
        thumb.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
  }

  function updateImagePreviewGalleryScrollState(preview) {
    if (!preview || !preview.thumbnailStrip || !preview.prevButton || !preview.nextButton) return;
    const imageCount = imagePreview && Array.isArray(imagePreview.images) ? imagePreview.images.length : 0;
    const activeIndex = imagePreview ? imagePreview.index : 0;
    const canNavigate = imageCount > 1;
    preview.prevButton.hidden = !canNavigate;
    preview.nextButton.hidden = !canNavigate;
    preview.prevButton.disabled = !canNavigate || activeIndex <= 0;
    preview.nextButton.disabled = !canNavigate || activeIndex >= imageCount - 1;
  }

  function ensureImagePreview() {
    const existing = document.querySelector(".imagePreviewOverlay");
    if (existing) {
      return {
        overlay: existing,
        image: existing.querySelector(".imagePreviewImage"),
        gallery: existing.querySelector(".imagePreviewGallery"),
        thumbnailStrip: existing.querySelector(".imagePreviewThumbs"),
        prevButton: existing.querySelector(".imagePreviewThumbScrollPrev"),
        nextButton: existing.querySelector(".imagePreviewThumbScrollNext"),
        saveButton: existing.querySelector(".imagePreviewSave"),
        sizeButton: existing.querySelector(".imagePreviewSize"),
        closeButton: existing.querySelector(".imagePreviewClose"),
      };
    }

    const overlay = el("div", { className: "imagePreviewOverlay" });
    overlay.hidden = true;
    overlay.tabIndex = -1;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const surface = el("div", { className: "imagePreviewSurface" });
    const toolbar = el("div", { className: "imagePreviewToolbar" });
    const gallery = el("div", { className: "imagePreviewGallery" });
    const prevButton = el("button", { className: "imagePreviewButton imagePreviewThumbScrollPrev", type: "button" });
    const thumbnailStrip = el("div", { className: "imagePreviewThumbs" });
    const nextButton = el("button", { className: "imagePreviewButton imagePreviewThumbScrollNext", type: "button" });
    const actions = el("div", { className: "imagePreviewActions" });
    const saveButton = el("button", { className: "imagePreviewButton imagePreviewSave", type: "button" });
    const sizeButton = el("button", { className: "imagePreviewButton imagePreviewSize", type: "button" });
    const closeButton = el("button", { className: "imagePreviewButton imagePreviewClose", type: "button" });
    prevButton.innerHTML = NAV_LEFT_ICON_SVG;
    nextButton.innerHTML = NAV_RIGHT_ICON_SVG;
    saveButton.innerHTML = SAVE_ICON_SVG;
    sizeButton.innerHTML = CARD_EXPAND_ICON_SVG;
    closeButton.innerHTML = CLOSE_ICON_SVG;
    gallery.appendChild(prevButton);
    gallery.appendChild(thumbnailStrip);
    gallery.appendChild(nextButton);
    actions.appendChild(saveButton);
    actions.appendChild(sizeButton);
    actions.appendChild(closeButton);
    toolbar.appendChild(gallery);
    toolbar.appendChild(actions);

    const viewport = el("div", { className: "imagePreviewViewport" });
    const image = el("img", { className: "imagePreviewImage", alt: "" });
    viewport.appendChild(image);
    surface.appendChild(toolbar);
    surface.appendChild(viewport);
    overlay.appendChild(surface);
    document.body.appendChild(overlay);

    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeImagePreview();
    });
    prevButton.addEventListener("click", () => navigateImagePreview(-1));
    nextButton.addEventListener("click", () => navigateImagePreview(1));
    thumbnailStrip.addEventListener("scroll", () => {
      updateImagePreviewGalleryScrollState({ thumbnailStrip, prevButton, nextButton });
    });
    saveButton.addEventListener("click", saveImagePreview);
    sizeButton.addEventListener("click", toggleImagePreviewSize);
    closeButton.addEventListener("click", closeImagePreview);

    syncImagePreviewControls();
    return { overlay, image, gallery, thumbnailStrip, prevButton, nextButton, saveButton, sizeButton, closeButton };
  }

  function resolveMessageCollapseState(item, role, text) {
    if (showDetails) return { canCollapse: false, collapsed: false };
    if (role !== "user" && role !== "assistant") return { canCollapse: false, collapsed: false };
    if (!item || typeof item.messageIndex !== "number") return { canCollapse: false, collapsed: false };
    const foldingMode = role === "user" ? userLongMessageFolding : assistantLongMessageFolding;
    if (foldingMode === "off") {
      return { canCollapse: false, collapsed: false };
    }
    if (!canCollapseMessage(role, text, foldingMode)) return { canCollapse: false, collapsed: false };
    const manual = foldingMode === "manual";
    return {
      canCollapse: true,
      collapsed: !isMessageFoldExpanded(item.messageIndex, manual),
      manual,
    };
  }

  function isMessageFoldExpanded(messageIndex, manual) {
    return manual ? !manuallyCollapsedMessageIndexes.has(messageIndex) : expandedMessageIndexes.has(messageIndex);
  }

  function expandMessageForReveal(messageIndex) {
    expandedMessageIndexes.add(messageIndex);
    manuallyCollapsedMessageIndexes.delete(messageIndex);
  }

  function canCollapseMessage(role, text, foldingMode) {
    const normalizedText = typeof text === "string" ? text.trim() : "";
    if (!normalizedText) return false;

    const lineCount = countMessageLines(normalizedText);
    const charCount = normalizedText.length;
    const hasCodeFence = normalizedText.includes("```");
    const useCompactThreshold = foldingMode === "always" || foldingMode === "manual";
    if (role === "user") {
      return useCompactThreshold
        ? charCount > 240 || lineCount > 5 || (hasCodeFence && lineCount > 4)
        : charCount > 900 || lineCount > 14 || (hasCodeFence && lineCount > 10);
    }
    return useCompactThreshold
      ? charCount > 320 || lineCount > 7 || (hasCodeFence && lineCount > 5)
      : charCount > 1400 || lineCount > 20 || (hasCodeFence && lineCount > 12);
  }

  function countMessageLines(text) {
    return String(text || "").replace(/\r\n/g, "\n").split("\n").length;
  }

  function registerMessageFold(card, header, control, isExpanded, setExpanded, body) {
    card.dataset.messageFold = "true";
    card.tabIndex = -1;
    messageFolds.set(card, { header, control, isExpanded, setExpanded, body });
  }

  function registerDetailsMessageFold(card, details, setExpanded = (expanded) => { details.open = expanded; }) {
    const summary = details.querySelector(":scope > summary");
    registerMessageFold(card, summary, summary, () => details.open, setExpanded, details);
  }

  function getMessageFoldCard(node) {
    const element = node instanceof Element ? node : node?.parentElement;
    const card = element?.closest("[data-message-fold]");
    return card && timelineEl.contains(card) && card.getClientRects().length > 0 ? card : null;
  }

  function canUseMessageFold(element) {
    return !branchOverlayOpen && !agentRunsOverlayOpen && !isImagePreviewOpen() &&
      !element?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
  }

  function clearMessageFoldContext() {
    if (messageFoldContext) delete messageFoldContext.card.dataset.vscodeContext;
    messageFoldContext = null;
  }

  function publishMessageFoldKeyRepeat(repeating) {
    if (messageFoldKeyRepeating === repeating) return;
    messageFoldKeyRepeating = repeating;
    // Send only the repeat state before the key event bubbles to VS Code's shortcut dispatcher.
    vscode.postMessage({ type: "messageFoldKeyRepeat", repeating });
  }

  function prepareMessageFoldContext(event) {
    clearMessageFoldContext();
    if (!(event.target instanceof Element) || event.defaultPrevented || !canUseMessageFold(event.target)) return;
    const card = getMessageFoldCard(event.target);
    const fold = messageFolds.get(card);
    if (!fold) return;
    const token = crypto.randomUUID();
    const action = fold.isExpanded() ? "collapse" : "expand";
    messageFoldContext = { card, token, action };
    card.dataset.vscodeContext = JSON.stringify({ chvMessageFoldAction: action, chvMessageFoldToken: token });
  }

  function runMessageFoldAction(action, token) {
    if (action === "toggle") {
      const active = document.activeElement;
      if (!document.hasFocus() || !canUseMessageFold(active) || active?.closest("#pageSearchBar")) return;
      const selection = window.getSelection();
      const focusedCard = getMessageFoldCard(active);
      const card = selection && !selection.isCollapsed ? getMessageFoldCard(selection.anchorNode) : focusedCard;
      if (!card || selection && !selection.isCollapsed &&
          (getMessageFoldCard(selection.focusNode) !== card || focusedCard && focusedCard !== card)) return;
      // An unrelated focused control must not act on an older text selection.
      if (!focusedCard && active && active !== document.body && active !== getScrollRoot()) return;
      const fold = messageFolds.get(card);
      if (fold) applyMessageFold(card, !fold.isExpanded(), { restoreFocus: true });
      return;
    }
    const context = messageFoldContext;
    if (!context || token !== context.token || action !== context.action) return;
    clearMessageFoldContext();
    if (canUseMessageFold()) applyMessageFold(context.card, action === "expand");
  }

  function getMessageFoldPointerCard(event, excludedTargets) {
    const target = event.target;
    if (event.defaultPrevented || !(target instanceof Element) || !canUseMessageFold(target) ||
        target.closest(excludedTargets)) return null;
    return getMessageFoldCard(target);
  }

  const messageFoldInteractiveTargets = "a, button, summary, label, img, video, audio, [role='button'], [role='link']";
  const middleClickFoldExcludedTargets = `${messageFoldInteractiveTargets}, pre, code, .codeBlock`;

  function handleMessageFoldMiddleDown(event) {
    middleClickMessageFold = null;
    if (event.button !== 1 || !middleClickMessageFolding || window.getSelection()?.isCollapsed === false) return;
    const card = getMessageFoldPointerCard(event, middleClickFoldExcludedTargets);
    if (!card) return;
    // Cancel the browser's autoscroll only on a surface that accepts this gesture.
    event.preventDefault();
    middleClickMessageFold = card;
  }

  function handleMessageFoldMiddleClick(event) {
    if (event.button !== 1) return;
    const pressedCard = middleClickMessageFold;
    middleClickMessageFold = null;
    if (!middleClickMessageFolding || !pressedCard || window.getSelection()?.isCollapsed === false ||
        getMessageFoldPointerCard(event, middleClickFoldExcludedTargets) !== pressedCard) return;
    const fold = messageFolds.get(pressedCard);
    if (!fold) return;
    event.preventDefault();
    applyMessageFold(pressedCard, !fold.isExpanded());
  }

  function handleMessageFoldDoubleClick(event) {
    if (event.button !== 0) return;
    const card = getMessageFoldPointerCard(event, messageFoldInteractiveTargets);
    const fold = messageFolds.get(card);
    if (!fold || fold.isExpanded()) return;
    // Chromium can select the nearest word even when the pointer is in empty space.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0 &&
        Array.from(selection.getRangeAt(0).getClientRects()).some(rect =>
          event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
    applyMessageFold(card, true);
  }

  function applyMessageFold(card, expand, options = {}) {
    if (getMessageFoldCard(card) !== card) return;
    const fold = messageFolds.get(card);
    if (!fold || fold.isExpanded() === expand) return;
    const root = getScrollRoot();
    const previousTop = fold.header.getBoundingClientRect().top;
    const active = document.activeElement;
    const moveFocus = !expand && active !== fold.control && fold.body?.contains(active);
    if (options.revealSearchMatch) {
      // The search already owns the active marks and will scroll to the result.
      fold.setExpanded(expand);
    } else {
      withPageSearchContentMutation(() => {
        fold.setExpanded(expand);
        return true;
      });
    }
    if (moveFocus || options.restoreFocus && !card.contains(active)) {
      fold.control.focus({ preventScroll: true });
    }
    if (!options.revealSearchMatch) {
      const headerRect = fold.header.getBoundingClientRect();
      const viewport = root.getBoundingClientRect();
      if (!expand && (headerRect.top < viewport.top || headerRect.bottom > viewport.bottom)) {
        fold.header.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (previousTop >= viewport.top && previousTop < viewport.bottom) {
        root.scrollTop += headerRect.top - previousTop;
      }
    }
    updateTimeGuide({ afterPaint: true });
    scheduleStickyUserOverlayUpdate();
    updateRunningTurnFallbackVisibility();
    persistRestoreState();
  }

  function getAntigravityChangedFileCountText(count, incomplete) {
    const key = incomplete ? "antigravityFilesKnown" : count === 1 ? "antigravityFileChanged" : "antigravityFilesChanged";
    return formatTemplate(getSafeUiText(i18n[key], localization.defaults[key]), normalizeCount(count));
  }

  function getAntigravityEditPositionElement(element) {
    if (!(element instanceof HTMLElement)) return element;
    const disclosure = element.closest("details.antigravityEditRecords:not([open])");
    return disclosure?.querySelector(":scope > summary") ?? element;
  }

  function openAntigravityEditRecords(element) {
    if (!(element instanceof HTMLElement)) return;
    const records = element.closest("details.antigravityEditRecords");
    if (records instanceof HTMLDetailsElement && !records.open) {
      expandedAntigravityEditRecords.add(records.dataset.changeId);
      records.open = true;
    }
  }

  function prepareAntigravityTurnChanges(items) {
    const cardsByAnchor = new Map();
    const recordsByIndex = new Map();
    if (model?.meta?.historySource !== "antigravity" || !Array.isArray(model.antigravityTurnFileChanges)) return { cardsByAnchor, recordsByIndex };
    for (const changes of model.antigravityTurnFileChanges.slice(0, 1000)) {
      if (!changes || typeof changes.id !== "string" || !/^ag-turn-[a-f0-9]{32}$/.test(changes.id) ||
          !Number.isSafeInteger(changes.afterItemIndex) || !items[changes.afterItemIndex] || cardsByAnchor.has(changes.afterItemIndex) ||
          !Array.isArray(changes.files) || !changes.files.length || changes.files.length > 200 || !Array.isArray(changes.editItemIndices)) continue;
      const indices = changes.editItemIndices.filter(index => Number.isSafeInteger(index) && items[index]?.type === "patchGroup" && !recordsByIndex.has(index));
      const card = renderAntigravityTurnChanges(changes, indices.length);
      cardsByAnchor.set(changes.afterItemIndex, { id: changes.id, row: card.row });
      for (const index of indices) recordsByIndex.set(index, card.records);
    }
    return { cardsByAnchor, recordsByIndex };
  }

  function renderAntigravityTurnChanges(changes, recordCount) {
    const row = el("div", { className: "row tool antigravityTurnChangesRow" });
    row.dataset.cardKey = "antigravity-turn-files:" + changes.id;
    row.dataset.itemType = "antigravityTurnFileChanges";
    row.dataset.itemIndex = String(changes.afterItemIndex);
    const card = el("div", { className: "bubble tool toolCard toolCard-kind-edit antigravityTurnChangesCard" });
    const temporary = pageSearchTemporaryPatchGroupExpansionActive;
    const header = el("div", { className: "toolCardHeader antigravityTurnChangesHeader" });
    header.appendChild(renderPatchGroupTitle(changes.countIncomplete
      ? getAntigravityChangedFileCountText(changes.files.length, true)
      : getPatchFilesEditedTitle(changes.files.length)));
    const actions = el("div", { className: "toolCardHeaderActions patchGroupHeaderActions" });
    const totals = el("span", { className: "patchGroupSummary" });
    if (changes.stats) {
      totals.append(renderSignedCountBadge(changes.stats.added, "add"), renderSignedCountBadge(changes.stats.removed, "remove"));
    } else {
      totals.textContent = getSafeUiText(i18n.antigravityDiffTotalsUnknown, localization.defaults.antigravityDiffTotalsUnknown);
    }
    actions.appendChild(totals);
    header.appendChild(actions);
    card.appendChild(header);
    if (changes.running) {
      card.appendChild(el("div", { className: "toolCardSecondary",
        textContent: getSafeUiText(i18n.antigravityDiffRunning, localization.defaults.antigravityDiffRunning) }));
    }
    card.appendChild(renderAntigravityTurnFileList(changes, temporary));
    let records;
    if (recordCount) {
      records = el("details", { className: "antigravityEditRecords" });
      records.dataset.changeId = changes.id;
      records.open = temporary || expandedAntigravityEditRecords.has(changes.id);
      records.appendChild(el("summary", { textContent: formatTemplate(
        getSafeUiText(i18n.antigravityEditRecords, localization.defaults.antigravityEditRecords), recordCount) }));
      records.addEventListener("toggle", () => {
        if (!records.isConnected) return;
        if (!temporary) {
          if (records.open) expandedAntigravityEditRecords.add(changes.id);
          else expandedAntigravityEditRecords.delete(changes.id);
          persistRestoreState();
        }
        updateTimeGuide({ afterPaint: true });
      });
      card.appendChild(records);
    }
    row.appendChild(card);
    return { row, records };
  }

  function renderAntigravityTurnFileList(changes, temporary) {
    const wrap = el("div", { className: "patchGroupCompactSummary" });
    const list = el("div", { className: "patchGroupFileList antigravityTurnFiles", id: changes.id + "-files" });
    const toggle = !temporary && changes.files.length > PATCH_GROUP_FILE_PREVIEW_COUNT
      ? el("button", { type: "button", className: "patchGroupFileToggle" })
      : null;
    const fileRows = changes.files.map(file => renderAntigravityTurnFile(changes.id, file, syncFileList));
    list.append(...fileRows);
    wrap.appendChild(list);

    function syncFileList() {
      const expanded = temporary || expandedAntigravityTurnFiles.has(changes.id);
      const active = document.activeElement;
      let remaining = 0;
      let hideActiveFile = false;
      for (const [index, file] of fileRows.entries()) {
        const hidden = !expanded && index >= PATCH_GROUP_FILE_PREVIEW_COUNT && !file.open;
        if (hidden) {
          remaining += 1;
          hideActiveFile ||= file.contains(active);
        }
        file.hidden = hidden;
      }
      if (!toggle) return;
      toggle.hidden = !expanded && remaining === 0;
      updatePatchGroupFileListToggle(toggle, expanded, remaining);
      if (hideActiveFile && !toggle.hidden) toggle.focus({ preventScroll: true });
      if (toggle.hidden && active === toggle) list.querySelector("details:not([hidden]) > summary")?.focus({ preventScroll: true });
    }

    if (toggle) {
      toggle.setAttribute("aria-controls", list.id);
      toggle.addEventListener("click", () => {
        withPageSearchContentMutation(() => {
          const expanded = expandedAntigravityTurnFiles.has(changes.id);
          setStringSetPresence(expandedAntigravityTurnFiles, changes.id, !expanded);
          syncFileList();
          return true;
        });
        updateTimeGuide({ afterPaint: true });
      });
      wrap.appendChild(toggle);
    }
    syncFileList();
    return wrap;
  }

  function renderAntigravityTurnFile(turnId, file, onToggle) {
    const details = el("details", { className: "antigravityTurnFile" });
    const key = turnId + "\n" + file.path;
    const summary = el("summary", { className: "patchGroupFileRow", title: file.path });
    const label = el("span", { className: "patchGroupFilePath" });
    label.appendChild(el("bdi", { textContent: file.path }));
    const counts = el("span", { className: "patchGroupFileCounts" });
    const chevron = el("span", { className: "antigravityTurnFileChevron" });
    chevron.setAttribute("aria-hidden", "true");
    counts.append(renderSignedCountBadge(file.stats?.added, "add", !!file.stats),
      renderSignedCountBadge(file.stats?.removed, "remove", !!file.stats), chevron);
    summary.append(label, counts);
    details.appendChild(summary);
    function appendFileDiff() {
      if (details.childElementCount > 1) return;
      if (!file.rows?.length) {
        const key = !file.stats ? "antigravityDiffUnknown" : file.rows ? "patchNoDiff" : "antigravityDiffLimited";
        details.appendChild(el("div", { className: "toolCardSecondary",
          textContent: getSafeUiText(i18n[key], localization.defaults[key]) }));
        return;
      }
      const body = el("pre", { className: "antigravityTurnFileDiff" });
      for (const line of file.rows) {
        const kind = line.kind === "add" || line.kind === "delete" ? line.kind : "context";
        const sign = kind === "add" ? "+" : kind === "delete" ? "-" : " ";
        const item = el("span", { className: "antigravityDiffLine antigravityDiffLine-" + kind, textContent: sign + line.text });
        if (line.noFinalNewline) item.appendChild(el("span", { className: "antigravityDiffNoFinalNewline",
          textContent: getSafeUiText(i18n.antigravityDiffNoNewline, localization.defaults.antigravityDiffNoNewline) }));
        body.appendChild(item);
      }
      details.appendChild(body);
    }
    details.open = expandedAntigravityDiffs.has(key);
    if (details.open) appendFileDiff();
    details.addEventListener("toggle", () => {
      if (!details.isConnected || details.open === expandedAntigravityDiffs.has(key)) return;
      if (details.open) {
        expandedAntigravityDiffs.add(key);
        appendFileDiff();
      } else expandedAntigravityDiffs.delete(key);
      onToggle();
      bumpPageSearchContentRevision();
      if (isPageSearchOpen()) schedulePageSearchRefresh({ preserveIndex: true, reveal: false });
      updateTimeGuide({ afterPaint: true });
    });
    return details;
  }

  function getPatchFilesEditedTitle(count) {
    return formatTemplate(
      getSafeUiText(i18n.patchFilesEdited || i18n.patchGroupCount, localization.defaults.patchFilesEdited), count);
  }

  function renderPatchGroupTitle(text) {
    const titleWrap = el("div", { className: "toolCardTitleWrap" });
    const icon = el("span", { className: "toolCardIcon" });
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = getToolIconSvg("edit");
    titleWrap.append(icon, el("div", { className: "toolCardTitle", textContent: text }));
    return titleWrap;
  }

  function renderPatchGroup(item, itemIndex, cardKey) {
    const row = el("div", { className: "row tool" });
    const entries = Array.isArray(item.entries) ? item.entries : [];
    const allDiffActive = entries.length > 0 && isPatchGroupAllDiffActive(cardKey);
    const bubble = el("div", { className: "bubble tool toolCard patchGroupCard toolCard-kind-edit" });
    applyTimelineCardWidthState(bubble, cardKey);
    bubble.classList.toggle("patchGroupCard-allDiff", allDiffActive);
    applyBookmarkMetadata(bubble, item);
    bubble.id = `patch-group-${itemIndex}`;
    bubble.dataset.patchGroupIndex = String(itemIndex);

    const header = el("div", { className: "toolCardHeader" });
    header.appendChild(renderPatchGroupTitle(item.incomplete ? i18n.patchGroupTitle
      : getPatchFilesEditedTitle(item.entryCount || entries.length)));

    const headerActions = el("div", { className: "toolCardHeaderActions patchGroupHeaderActions" });
    const badge = el("div", { className: "patchGroupSummary" });
    badge.appendChild(renderSignedCountBadge(item.totalAdded, "add", item.statsAvailability?.added !== false));
    badge.appendChild(renderSignedCountBadge(item.totalRemoved, "remove", item.statsAvailability?.removed !== false));
    headerActions.appendChild(badge);

    if (entries.length > 0 && normalizePatchGroupCardKey(cardKey)) {
      headerActions.appendChild(createPatchGroupAllDiffButton(cardKey, entries, allDiffActive));
    }

    const nav = patchGroupNavMap.get(itemIndex) || { prevIndex: null, nextIndex: null };
    const navActions = el("div", { className: "messageNav patchGroupNav" });
    navActions.appendChild(createPatchGroupNavButton("prev", nav.prevIndex));
    navActions.appendChild(createPatchGroupNavButton("next", nav.nextIndex));
    headerActions.appendChild(navActions);
    appendBookmarkButton(headerActions, item);
    if (!allDiffActive) headerActions.appendChild(createTimelineCardWidthButton(cardKey, bubble));
    header.appendChild(headerActions);
    bubble.appendChild(header);

    if (item.incomplete) bubble.appendChild(el("div", { className: "toolCardSecondary", textContent: i18n.patchIncomplete }));

    if (typeof item.timestampIso === "string" || typeof item.turnId === "string") {
      const metaLine = el("div", { className: "toolCardMetaLine" });
      const metaTags = el("div", { className: "toolCardMetaTags" });
      if (typeof item.turnId === "string" && item.turnId.trim()) {
        appendToolMetaTag(metaTags, item.turnId.trim(), item.turnId.trim());
      }
      if (typeof item.timestampIso === "string" && item.timestampIso.trim()) {
        appendToolMetaTag(metaTags, formatIsoYmdHms(item.timestampIso), item.timestampIso);
      }
      if (metaTags.childElementCount > 0) {
        metaLine.appendChild(metaTags);
        bubble.appendChild(metaLine);
      }
    }

    if (entries.length === 0) {
      const empty = el("div", { className: "toolCardSecondary" });
      empty.textContent = i18n.patchNoDiff || localization.defaults.patchNoDiff;
      bubble.appendChild(empty);
    } else {
      bubble.appendChild(renderPatchGroupCompactSummary(cardKey, item, entries, { allDiffActive }));
    }

    row.appendChild(bubble);
    return row;
  }

  function renderPatchGroupCompactSummary(cardKey, item, entries, options = {}) {
    const wrap = el("div", { className: "patchGroupCompactSummary" });
    if (!Array.isArray(entries) || entries.length === 0) return wrap;

    const searchExpanded = pageSearchTemporaryPatchGroupExpansionActive;
    const allDiffActive = options.allDiffActive === true;
    const fileListExpanded = allDiffActive || searchExpanded || expandedPatchGroupFileLists.has(cardKey);
    const visibleEntries = selectVisiblePatchGroupEntries(entries, fileListExpanded);
    const list = el("div", { className: "patchGroupFileList" });
    for (const entry of visibleEntries) {
      list.appendChild(renderPatchGroupVisibleEntry(cardKey, item, entry, { allDiffActive }));
    }
    wrap.appendChild(list);

    if (entries.length > PATCH_GROUP_FILE_PREVIEW_COUNT && !searchExpanded && !allDiffActive) {
      const remaining = countHiddenPatchGroupEntries(entries, visibleEntries);
      const toggle = el("button", { type: "button", className: "patchGroupFileToggle" });
      updatePatchGroupFileListToggle(toggle, fileListExpanded, remaining);
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const changed = withPageSearchContentMutation(() => {
          const before = expandedPatchGroupFileLists.has(cardKey);
          if (fileListExpanded) expandedPatchGroupFileLists.delete(cardKey);
          else expandedPatchGroupFileLists.add(cardKey);
          return before !== expandedPatchGroupFileLists.has(cardKey);
        });
        if (changed) render();
      });
      if (fileListExpanded || remaining > 0) wrap.appendChild(toggle);
    }
    return wrap;
  }

  function updatePatchGroupFileListToggle(toggle, expanded, remaining) {
    toggle.textContent = expanded
      ? getSafeUiText(i18n.patchShowFewerFiles, localization.defaults.patchShowFewerFiles)
      : formatTemplate(getSafeUiText(i18n.patchShowMoreFiles, localization.defaults.patchShowMoreFiles), remaining);
    toggle.title = toggle.textContent;
    toggle.setAttribute("aria-expanded", String(expanded));
  }

  function selectVisiblePatchGroupEntries(entries, fileListExpanded) {
    if (!Array.isArray(entries)) return [];
    if (fileListExpanded) return entries;
    return entries.filter((entry, index) => index < PATCH_GROUP_FILE_PREVIEW_COUNT || isPatchGroupEntryExpanded(entry));
  }

  function countHiddenPatchGroupEntries(entries, visibleEntries) {
    const visibleIds = new Set(
      (Array.isArray(visibleEntries) ? visibleEntries : [])
        .map((entry) => getPatchEntryId(entry))
        .filter(Boolean),
    );
    let count = 0;
    for (const [index, entry] of entries.entries()) {
      const entryId = getPatchEntryId(entry);
      const visible = index < PATCH_GROUP_FILE_PREVIEW_COUNT || (entryId && visibleIds.has(entryId));
      if (!visible) count += 1;
    }
    return count;
  }

  function normalizePatchGroupCardKey(cardKey) {
    return typeof cardKey === "string" ? cardKey : "";
  }

  function collectPatchGroupEntryIds(entries) {
    return Array.from(
      new Set(
        (Array.isArray(entries) ? entries : [])
          .map((entry) => getPatchEntryId(entry))
          .filter(Boolean),
      ),
    );
  }

  function isPatchGroupAllDiffActive(cardKey) {
    const key = normalizePatchGroupCardKey(cardKey);
    return !!(key && allDiffPatchGroupKeys.has(key));
  }

  function createPatchGroupAllDiffButton(cardKey, entries, allDiffActive) {
    const button = el("button", { type: "button", className: "patchGroupAllDiffToggle" });
    syncPatchGroupAllDiffButton(button, allDiffActive);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      togglePatchGroupAllDiff(cardKey, entries);
    });
    return button;
  }

  function syncPatchGroupAllDiffButton(button, allDiffActive) {
    if (!(button instanceof HTMLButtonElement)) return;
    const label = allDiffActive
      ? getSafeUiText(i18n.patchCloseAllDiffs, localization.defaults.patchCloseAllDiffs)
      : getSafeUiText(i18n.patchOpenAllDiffs, localization.defaults.patchOpenAllDiffs);
    const tooltip = allDiffActive
      ? getSafeUiText(i18n.patchCloseAllDiffsTooltip, localization.defaults.patchCloseAllDiffsTooltip)
      : getSafeUiText(i18n.patchOpenAllDiffsTooltip, localization.defaults.patchOpenAllDiffsTooltip);
    button.textContent = label;
    button.title = tooltip;
    button.setAttribute("aria-label", tooltip);
    button.setAttribute("aria-pressed", allDiffActive ? "true" : "false");
  }

  function togglePatchGroupAllDiff(cardKey, entries) {
    setPatchGroupAllDiff(cardKey, entries, !isPatchGroupAllDiffActive(cardKey));
  }

  function setPatchGroupAllDiff(cardKey, entries, active) {
    const key = normalizePatchGroupCardKey(cardKey);
    const entryIds = collectPatchGroupEntryIds(entries);
    if (!key || entryIds.length === 0) return;

    const scrollAnchor = captureTimelineScrollAnchor();
    const changed = withPageSearchContentMutation(() => {
      let didChange = false;
      if (active) {
        const wasWide = wideTimelineCardKeys.has(key);
        didChange = setStringSetPresence(allDiffPatchGroupKeys, key, true) || didChange;
        didChange = setStringSetPresence(allDiffPatchGroupPreviouslyWideKeys, key, wasWide) || didChange;
        didChange = setStringSetPresence(wideTimelineCardKeys, key, true) || didChange;
        didChange = setStringSetPresence(expandedPatchGroupFileLists, key, true) || didChange;
        for (const entryId of entryIds) {
          didChange = setStringSetPresence(expandedPatchEntries, entryId, true) || didChange;
        }
        return didChange;
      }

      const wasPreviouslyWide = allDiffPatchGroupPreviouslyWideKeys.has(key);
      didChange = setStringSetPresence(allDiffPatchGroupKeys, key, false) || didChange;
      didChange = setStringSetPresence(expandedPatchGroupFileLists, key, false) || didChange;
      for (const entryId of entryIds) {
        didChange = setStringSetPresence(expandedPatchEntries, entryId, false) || didChange;
      }
      didChange = setStringSetPresence(wideTimelineCardKeys, key, wasPreviouslyWide) || didChange;
      didChange = setStringSetPresence(allDiffPatchGroupPreviouslyWideKeys, key, false) || didChange;
      return didChange;
    });
    if (!changed) return;

    render();
    restoreTimelineScrollAnchorAfterLayout(scrollAnchor, schedulePatchLayoutSync);
  }

  function setStringSetPresence(targetSet, value, present) {
    if (!(targetSet instanceof Set) || !value) return false;
    const hadValue = targetSet.has(value);
    if (present) targetSet.add(value);
    else targetSet.delete(value);
    return hadValue !== present;
  }

  function renderPatchGroupVisibleEntry(cardKey, item, entry, options = {}) {
    return isPatchGroupEntryExpanded(entry)
      ? renderPatchEntry(entry, { deferOmittedDetails: options.allDiffActive === true })
      : renderPatchGroupFileRow(cardKey, item, entry);
  }

  function isPatchGroupEntryExpanded(entry) {
    const entryId = getPatchEntryId(entry);
    return !!(entryId && expandedPatchEntries.has(entryId));
  }

  function renderPatchGroupFileRow(cardKey, item, entry) {
    const row = el("div", { className: "patchGroupFileActions" });
    const button = el("button", { type: "button", className: "patchGroupFileRow" });
    const title = buildPatchEntryTitle(entry);
    button.title = title;
    button.setAttribute("aria-label", title);
    button.appendChild(el("span", { className: "patchGroupFilePath", textContent: title }));
    const counts = el("span", { className: "patchGroupFileCounts" });
    counts.appendChild(renderSignedCountBadge(entry.added, "add", entry.statsAvailability?.added !== false));
    counts.appendChild(renderSignedCountBadge(entry.removed, "remove", entry.statsAvailability?.removed !== false));
    button.appendChild(counts);
    const evidenceLabel = appendPatchEvidenceLabel(button, entry);
    if (evidenceLabel) button.setAttribute("aria-label", `${title} ${evidenceLabel}`);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openPatchGroupEntry(cardKey, entry);
    });
    row.appendChild(button);
    row.appendChild(renderPatchFileHistoryButton(entry));
    return row;
  }

  function appendPatchEvidenceLabel(container, entry) {
    const label = entry.evidence === "unconfirmed" ? i18n.patchUnconfirmed
      : entry.evidence === "shared" ? i18n.patchShared : entry.incomplete ? i18n.patchIncomplete : "";
    if (label) container.appendChild(el("span", { className: "toolCardSecondary patchEvidenceLabel", textContent: label }));
    return label;
  }

  function openPatchGroupEntry(cardKey, entry) {
    openPatchGroupEntryTarget(cardKey, entry);
  }

  function renderPatchFileHistoryButton(entry) {
    const label = i18n.patchFileHistory;
    const button = el("button", { type: "button", className: "patchFileHistoryButton" });
    button.innerHTML = FILE_HISTORY_ICON_SVG;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.disabled = !getPatchEntryId(entry);
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      // Send only a delivered entry ID; the host owns path resolution and session validation.
      vscode.postMessage({ type: "openPatchFileHistory", entryId: getPatchEntryId(entry), revision: sessionInfoSnapshot && sessionInfoSnapshot.revision });
    });
    return button;
  }

  function openPatchGroupEntryTarget(cardKey, entry, options = {}) {
    const entryId = getPatchEntryId(entry);
    const changed = withPageSearchContentMutation(() => {
      const beforeFileList = expandedPatchGroupFileLists.has(cardKey);
      const beforeEntry = entryId ? expandedPatchEntries.has(entryId) : false;
      if (options.expandFileList === true) expandedPatchGroupFileLists.add(cardKey);
      if (entryId) expandedPatchEntries.add(entryId);
      return beforeFileList !== expandedPatchGroupFileLists.has(cardKey)
        || beforeEntry !== (entryId ? expandedPatchEntries.has(entryId) : false);
    });
    if (!changed) {
      if (entryId) revealPatchEntryDetails(entryId);
      return;
    }
    render();
    if (entryId) revealPatchEntryDetails(entryId);
  }

  function revealPatchEntryDetails(entryId) {
    if (!entryId) return;
    if (ensureTurnExpandedForReveal(getTurnIdForPatchEntryId(entryId), { render: true })) {
      requestAnimationFrame(() => revealPatchEntryDetails(entryId));
      return;
    }
    requestAnimationFrame(() => {
      const target = document.querySelector(`.patchEntry[data-patch-entry-id="${cssEscape(entryId)}"]`);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: "nearest" });
        target.focus?.();
      }
    });
  }

  function renderPatchEntry(entry, options = {}) {
    const details = el("details", { className: "patchEntry" });
    const entryId = getPatchEntryId(entry);
    const deferOmittedDetails = options.deferOmittedDetails === true;
    if (entryId) {
      details.dataset.patchEntryId = entryId;
      patchEntrySummaryById.set(entryId, entry);
    }
    details.open = entryId ? expandedPatchEntries.has(entryId) : false;
    let body;
    const ensurePatchBody = () => {
      if (!(body instanceof HTMLElement)) return;
      const renderEntry = resolvePatchEntryForDisplay(entry);
      if (renderEntry?.detailsUnavailable) { populatePatchEntryBody(body, renderEntry, inferPatchLanguage(renderEntry)); return; }
      if (!deferOmittedDetails && entry && entry.detailsOmitted && !hasLoadedPatchEntryDetails(entry)) {
        if (patchEntryDetailsFailed.has(entryId)) {
          renderPatchEntryDetailsError(body, entry);
          return;
        }
        renderPatchEntryDetailsLoading(body, entry);
        requestPatchEntryDetails(entry);
        return;
      }
      scheduleDeferredPatchEntryBody(body, details, renderEntry, inferPatchLanguage(renderEntry));
    };
    const clearPatchBody = () => {
      if (!(body instanceof HTMLElement)) return;
      if (deferredPatchObserver) deferredPatchObserver.unobserve(body);
      deferredPatchBodyRequests.delete(body);
      removeDeferredRenderItemsForPrefix(buildDeferredPatchBodyKey(entry));
      rememberPatchBodyHeight(body, resolvePatchEntryForDisplay(entry));
      body.textContent = "";
      body.classList.remove(
        "patchEntryBody-deferred",
        "patchEntryBody-rendering",
        "patchEntryBody-status",
      );
      body.removeAttribute("aria-busy");
      body.removeAttribute("data-deferred-state");
      body.style.removeProperty("min-height");
    };
    let summary;
    const applyPatchToggleLabel = () => {
      if (!(summary instanceof HTMLElement)) return;
      const label = details.open
        ? i18n.patchCollapse || localization.defaults.patchCollapse
        : i18n.patchExpand || localization.defaults.patchExpand;
      summary.title = label;
      summary.setAttribute("aria-label", label);
    };
    details.addEventListener("toggle", () => {
      const opened = details.open;
      const shouldRebuildCompactRow = !!(entryId && !opened);
      const scrollAnchor = shouldRebuildCompactRow ? captureTimelineScrollAnchor() : null;
      const changed = withPageSearchContentMutation(
        () => {
          if (entryId) {
            if (opened) expandedPatchEntries.add(entryId);
            else expandedPatchEntries.delete(entryId);
          }
          if (opened) ensurePatchBody();
          else clearPatchBody();
          applyPatchToggleLabel();
          return true;
        },
        { refreshImmediately: !shouldRebuildCompactRow },
      );
      if (!changed) return;
      if (shouldRebuildCompactRow) {
        render();
        restoreTimelineScrollAnchorAfterLayout(scrollAnchor);
        return;
      }
    });

    summary = el("summary", { className: "patchEntrySummary" });
    applyPatchToggleLabel();

    const pathWrap = el("div", { className: "patchEntryPathWrap" });
    const pathEl = el("div", { className: "patchEntryPath" });
    pathEl.textContent = buildPatchEntryTitle(entry);
    pathEl.title = pathEl.textContent;
    pathWrap.appendChild(pathEl);
    appendPatchEvidenceLabel(pathWrap, entry);
    summary.appendChild(pathWrap);

    const counts = el("div", { className: "patchEntryCounts" });
    counts.appendChild(renderSignedCountBadge(entry.added, "add", entry.statsAvailability?.added !== false));
    counts.appendChild(renderSignedCountBadge(entry.removed, "remove", entry.statsAvailability?.removed !== false));
    summary.appendChild(counts);
    summary.appendChild(renderPatchFileHistoryButton(entry));
    details.appendChild(summary);

    body = el("div", { className: "patchEntryBody" });
    if (entryId) body.dataset.patchEntryId = entryId;
    details.appendChild(body);
    if (details.open) ensurePatchBody();
    return details;
  }

  function resolvePatchEntryForDisplay(entry) {
    const entryId = getPatchEntryId(entry);
    return entryId && patchEntryDetailsById.has(entryId) ? patchEntryDetailsById.get(entryId) : entry;
  }

  function hasLoadedPatchEntryDetails(entry) {
    const entryId = getPatchEntryId(entry);
    return !!(entryId && patchEntryDetailsById.has(entryId));
  }

  function requestPatchEntryDetails(entry, options = {}) {
    const entryId = getPatchEntryId(entry);
    if (!entryId) return;
    if (!options.force && (patchEntryDetailsById.has(entryId) || patchEntryDetailsLoading.has(entryId))) return;
    patchEntryDetailsFailed.delete(entryId);
    patchEntryDetailsLoading.add(entryId);
    vscode.postMessage({
      type: "loadPatchEntryDetails",
      entry: buildPatchEntryDetailRequest(entry, entryId),
    });
  }

  function buildPatchEntryDetailRequest(entry, entryId) {
    return {
      entryId,
      callId: typeof entry.callId === "string" ? entry.callId : undefined,
      path: typeof entry.path === "string" ? entry.path : undefined,
      displayPath: typeof entry.displayPath === "string" ? entry.displayPath : undefined,
      movePath: typeof entry.movePath === "string" ? entry.movePath : undefined,
      moveDisplayPath: typeof entry.moveDisplayPath === "string" ? entry.moveDisplayPath : undefined,
      changeType: typeof entry.changeType === "string" ? entry.changeType : undefined,
    };
  }

  function renderPatchEntryDetailsLoading(body, entry) {
    resetPatchEntryBodyStatus(body, entry);
    body.setAttribute("aria-busy", "true");
    body.appendChild(renderLazyDetailsPlaceholder());
  }

  function renderPatchEntryDetailsError(body, entry) {
    resetPatchEntryBodyStatus(body, entry);
    const entryId = getPatchEntryId(entry);
    const wrap = el("div", { className: "patchEntryDetailsStatus" });
    const message = el("span", {});
    message.textContent = getSafeUiText(i18n.patchDetailsLoadFailed, localization.defaults.patchDetailsLoadFailed);
    wrap.appendChild(message);
    const retry = el("button", { type: "button", className: "patchEntryDetailsRetry" });
    retry.textContent = getSafeUiText(i18n.patchDetailsRetry, localization.defaults.patchDetailsRetry);
    retry.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (entryId) patchEntryDetailsFailed.delete(entryId);
      renderPatchEntryDetailsLoading(body, entry);
      requestPatchEntryDetails(entry, { force: true });
    });
    wrap.appendChild(retry);
    body.appendChild(wrap);
  }

  function resetPatchEntryBodyStatus(body, entry) {
    if (!(body instanceof HTMLElement)) return;
    if (deferredPatchObserver) deferredPatchObserver.unobserve(body);
    deferredPatchBodyRequests.delete(body);
    removeDeferredRenderItemsForPrefix(buildDeferredPatchBodyKey(entry));
    body.textContent = "";
    body.classList.remove("patchEntryBody-deferred", "patchEntryBody-rendering");
    body.classList.add("patchEntryBody-status");
    body.removeAttribute("aria-busy");
    body.removeAttribute("data-deferred-state");
    body.style.removeProperty("min-height");
  }

  function refreshPatchEntryDetails(entryId) {
    if (!entryId) return;
    const summaryEntry = patchEntrySummaryById.get(entryId);
    const loadedEntry = patchEntryDetailsById.get(entryId);
    for (const body of document.querySelectorAll(".patchEntryBody[data-patch-entry-id]")) {
      if (!(body instanceof HTMLElement) || body.dataset.patchEntryId !== entryId) continue;
      const details = body.closest(".patchEntry");
      if (!(details instanceof HTMLDetailsElement) || !details.open) continue;

      if (loadedEntry) {
        resetPatchEntryBodyStatus(body, loadedEntry);
        body.classList.remove("patchEntryBody-status");
        scheduleDeferredPatchEntryBody(body, details, loadedEntry, inferPatchLanguage(loadedEntry));
        continue;
      }
      if (summaryEntry && patchEntryDetailsFailed.has(entryId)) renderPatchEntryDetailsError(body, summaryEntry);
    }
  }

  function getPatchEntryId(entry) {
    const id = entry && typeof entry.id === "string" ? entry.id.trim() : "";
    return id.length > 0 && id.length <= 512 ? id : "";
  }

  function scheduleDeferredPatchEntryBody(body, details, entry, entryLanguage) {
    if (!(body instanceof HTMLElement) || !(details instanceof HTMLElement) || !entry) return;
    const key = buildDeferredPatchBodyKey(entry);
    if (body.dataset.deferredState === "rendered" || body.dataset.deferredState === "queued") return;

    body.dataset.deferredState = "queued";
    body.dataset.deferredKey = key;
    body.classList.remove("patchEntryBody-status");
    body.classList.add("patchEntryBody-deferred");
    body.setAttribute("aria-busy", "true");
    const estimatedHeight = getEstimatedPatchBodyHeight(entry);
    body.style.setProperty("min-height", `${estimatedHeight}px`);
    deferredPatchBodyRequests.set(body, {
      key,
      generation: deferredRenderGeneration,
      details,
      entry,
      entryLanguage,
    });

    const observer = getDeferredPatchObserver();
    if (observer) {
      observer.observe(body);
      return;
    }

    enqueueDeferredRender({
      key,
      generation: deferredRenderGeneration,
      element: body,
      render: () => beginDeferredPatchEntryBody(body, details, entry, entryLanguage),
    });
  }

  function beginDeferredPatchEntryBody(body, details, entry, entryLanguage) {
    if (!isPatchBodyRenderable(body, details)) return;
    body.textContent = "";
    body.classList.remove("patchEntryBody-deferred");
    body.classList.add("patchEntryBody-rendering");
    body.dataset.deferredState = "rendering";
    if (entry?.detailsUnavailable) {
      body.appendChild(renderPatchDiffUnavailable(entry)); finalizeDeferredPatchEntryBody(body, entry); return;
    }

    if (entry && entry.detailsOmitted && !hasLoadedPatchEntryDetails(entry)) {
      renderPatchEntryDetailsLoading(body, entry);
      requestPatchEntryDetails(entry);
      return;
    }

    if (entry.moveDisplayPath && entry.moveDisplayPath !== entry.displayPath) {
      const movedTo = el("div", { className: "patchEntryMove" });
      movedTo.textContent = formatTemplate(i18n.patchMovedTo || localization.defaults.patchMovedTo, entry.moveDisplayPath);
      body.appendChild(movedTo);
    }

    const hunks = Array.isArray(entry.hunks) ? entry.hunks : [];
    if (hunks.length === 0) {
      const empty = el("div", { className: "toolCardSecondary" });
      empty.textContent = i18n.patchNoDiff || localization.defaults.patchNoDiff;
      body.appendChild(empty);
      finalizeDeferredPatchEntryBody(body, entry);
      return;
    }

    let nextHunkIndex = 0;
    enqueueDeferredRender({
      key: `${buildDeferredPatchBodyKey(entry)}:hunks`,
      generation: deferredRenderGeneration,
      element: body,
      render: (deadline) => {
        if (!isPatchBodyRenderable(body, details)) return false;
        const appendedHunks = [];
        do {
          const hunkEl = renderPatchHunk(entry, hunks[nextHunkIndex], entryLanguage, nextHunkIndex);
          body.appendChild(hunkEl);
          appendedHunks.push(hunkEl);
          nextHunkIndex += 1;
        } while (nextHunkIndex < hunks.length && performance.now() < deadline);

        globalThis.CHVWordWrap.alignDiffHunks(appendedHunks);
        if (nextHunkIndex < hunks.length) return true;
        finalizeDeferredPatchEntryBody(body, entry);
        return false;
      },
    });
  }

  function finalizeDeferredPatchEntryBody(body, entry) {
    if (!(body instanceof HTMLElement)) return;
    if (deferredPatchObserver) deferredPatchObserver.unobserve(body);
    deferredPatchBodyRequests.delete(body);
    body.classList.remove("patchEntryBody-deferred", "patchEntryBody-rendering");
    body.classList.remove("patchEntryBody-status");
    body.dataset.deferredState = "rendered";
    body.removeAttribute("aria-busy");
    body.style.removeProperty("min-height");
    rememberPatchBodyHeight(body, entry);
    // Page-search re-indexing after the diff paints is handled by runDeferredRenderItem,
    // which wraps each deferred render batch in beginPageSearchContentMutation +
    // dispatchPageSearchContentMutationRefresh; no separate refresh is scheduled here.
  }

  function isPatchBodyRenderable(body, details) {
    return body instanceof HTMLElement && body.isConnected && details instanceof HTMLDetailsElement && details.open;
  }

  function buildDeferredPatchBodyKey(entry) {
    return `patch-body:${entry && entry.id ? entry.id : ""}`;
  }

  function getEstimatedPatchBodyHeight(entry) {
    const key = entry && entry.id ? entry.id : "";
    const cached = key ? patchBodyHeightByEntryId.get(key) : undefined;
    const numeric = Number(cached);
    return Number.isFinite(numeric) && numeric > 0 ? Math.ceil(numeric) : DEFERRED_PATCH_PLACEHOLDER_MIN_HEIGHT;
  }

  function rememberPatchBodyHeight(body, entry) {
    if (!(body instanceof HTMLElement) || !entry || !entry.id) return;
    const height = Math.ceil(body.getBoundingClientRect().height);
    if (height > 0) patchBodyHeightByEntryId.set(entry.id, height);
  }

  function getDeferredPatchObserver() {
    if (typeof IntersectionObserver !== "function") return null;
    if (!(scrollRootEl instanceof HTMLElement)) return null;
    if (deferredPatchObserver) return deferredPatchObserver;
    deferredPatchObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
          deferredPatchObserver?.unobserve(entry.target);
          const request = deferredPatchBodyRequests.get(entry.target);
          if (!request) continue;
          enqueueDeferredRender({
            key: request.key,
            generation: request.generation,
            element: entry.target,
            render: () => beginDeferredPatchEntryBody(entry.target, request.details, request.entry, request.entryLanguage),
          });
        }
      },
      {
        root: scrollRootEl,
        rootMargin: DEFERRED_PATCH_ROOT_MARGIN,
        threshold: 0,
      },
    );
    return deferredPatchObserver;
  }

  function enqueueDeferredRender(item, schedule = true) {
    if (!item || typeof item.key !== "string" || !item.key) return;
    if (item.generation !== deferredRenderGeneration) return;
    if (deferredRenderKeys.has(item.key)) return;
    deferredRenderKeys.add(item.key);
    deferredRenderQueue.push(item);
    if (schedule) scheduleDeferredRenderWork();
  }

  function resetDeferredRenderWork(options = {}) {
    if (options.nextGeneration === true) deferredRenderGeneration += 1;
    deferredRenderQueue = [];
    deferredRenderKeys.clear();
    cancelDeferredRenderSchedule();
    if (deferredPatchObserver) {
      deferredPatchObserver.disconnect();
      deferredPatchObserver = null;
    }
    if (deferredPageSearchRefreshTimer) {
      window.clearTimeout(deferredPageSearchRefreshTimer);
      deferredPageSearchRefreshTimer = 0;
    }
  }

  function removeDeferredRenderItemsForPrefix(prefix) {
    if (!prefix) return;
    deferredRenderQueue = deferredRenderQueue.filter((item) => !String(item.key || "").startsWith(prefix));
    for (const key of Array.from(deferredRenderKeys)) {
      if (key.startsWith(prefix)) deferredRenderKeys.delete(key);
    }
  }

  function cancelDeferredRenderSchedule() {
    if (deferredRenderFrame) {
      cancelAnimationFrame(deferredRenderFrame);
      deferredRenderFrame = 0;
    }
    if (deferredRenderTimer) {
      window.clearTimeout(deferredRenderTimer);
      deferredRenderTimer = 0;
    }
  }

  function scheduleDeferredRenderWork() {
    if (deferredRenderQueue.length === 0 || deferredRenderFrame || deferredRenderTimer) return;
    if (isDeferredRenderPaused()) return;
    deferredRenderFrame = requestAnimationFrame(() => {
      deferredRenderFrame = 0;
      processDeferredRenderQueue();
    });
  }

  function resumeDeferredRenderWork() {
    if (deferredRenderQueue.length > 0) scheduleDeferredRenderWork();
  }

  function isDeferredRenderPaused() {
    return visibleLayoutResumePending || !hostViewVisible || document.visibilityState === "hidden";
  }

  function processDeferredRenderQueue() {
    if (isDeferredRenderPaused()) return;
    const deadline = performance.now() + DEFERRED_RENDER_FRAME_BUDGET_MS;
    sortDeferredRenderQueue();

    while (deferredRenderQueue.length > 0 && performance.now() <= deadline) {
      const item = deferredRenderQueue.shift();
      if (!item) continue;
      deferredRenderKeys.delete(item.key);
      if (item.generation !== deferredRenderGeneration) continue;
      if (!(item.element instanceof HTMLElement) || !item.element.isConnected) continue;

      const measurement = measureDeferredRenderHeight(item.element);
      try {
        if (runDeferredRenderItem(item, deadline) === true) enqueueDeferredRender(item, false);
      } catch (error) {
        console.error("Deferred render failed.", error);
      }
      compensateDeferredRenderHeight(measurement, item.element);
    }

    if (deferredRenderQueue.length === 0) return;
    deferredRenderTimer = window.setTimeout(() => {
      deferredRenderTimer = 0;
      scheduleDeferredRenderWork();
    }, 0);
  }

  function sortDeferredRenderQueue() {
    const root = getScrollRoot();
    const rootRect = root.getBoundingClientRect();
    const viewportCenter = rootRect.top + rootRect.height / 2;
    deferredRenderQueue.sort((a, b) => {
      return getDeferredRenderDistance(a.element, viewportCenter) - getDeferredRenderDistance(b.element, viewportCenter);
    });
  }

  function getDeferredRenderDistance(element, viewportCenter) {
    if (!(element instanceof HTMLElement)) return Number.POSITIVE_INFINITY;
    const rect = element.getBoundingClientRect();
    if (rect.bottom >= viewportCenter && rect.top <= viewportCenter) return 0;
    return Math.min(Math.abs(rect.top - viewportCenter), Math.abs(rect.bottom - viewportCenter));
  }

  function measureDeferredRenderHeight(element) {
    const root = getScrollRoot();
    const rootRect = root.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return {
      root,
      height: rect.height,
      aboveViewport: rect.bottom <= rootRect.top,
    };
  }

  function compensateDeferredRenderHeight(measurement, element) {
    if (!measurement || !measurement.aboveViewport || !(element instanceof HTMLElement)) return;
    const nextHeight = element.getBoundingClientRect().height;
    const delta = Math.round(nextHeight - measurement.height);
    if (delta !== 0) measurement.root.scrollTop += delta;
  }

  function runDeferredRenderItem(item, deadline) {
    if (!isPageSearchOpen()) return item.render(deadline);
    const previousRevision = beginPageSearchContentMutation();
    let hasMore;
    try {
      hasMore = item.render(deadline);
    } catch (error) {
      cancelPageSearchContentMutation(previousRevision);
      throw error;
    }
    dispatchPageSearchContentMutationRefresh(previousRevision, { refreshDelayMs: DEFERRED_SEARCH_REFRESH_DELAY_MS });
    return hasMore;
  }

  function populatePatchEntryBody(body, entry, entryLanguage) {
    if (!(body instanceof HTMLElement)) return;
    if (entry?.detailsUnavailable) { body.replaceChildren(renderPatchDiffUnavailable(entry)); return; }

    if (entry && entry.detailsOmitted) {
      body.appendChild(renderLazyDetailsPlaceholder());
      return;
    }

    if (entry.moveDisplayPath && entry.moveDisplayPath !== entry.displayPath) {
      const movedTo = el("div", { className: "patchEntryMove" });
      movedTo.textContent = formatTemplate(i18n.patchMovedTo || localization.defaults.patchMovedTo, entry.moveDisplayPath);
      body.appendChild(movedTo);
    }

    const hunks = Array.isArray(entry.hunks) ? entry.hunks : [];
    if (hunks.length === 0) {
      const empty = el("div", { className: "toolCardSecondary" });
      empty.textContent = i18n.patchNoDiff || localization.defaults.patchNoDiff;
      body.appendChild(empty);
      return;
    }

    for (const [hunkIndex, hunk] of hunks.entries()) {
      body.appendChild(renderPatchHunk(entry, hunk, entryLanguage, hunkIndex));
    }
    schedulePatchLayoutSync();
  }

  function renderPatchHunk(entry, hunk, entryLanguage, hunkIndex) {
    const wrap = el("section", { className: "patchHunk" });
    const hunkKey = buildPatchHunkKey(entry, hunkIndex);
    wrap.dataset.wrapKey = hunkKey;
    wrap.classList.toggle("patchHunk-wrapEnabled", patchHunkWrapOverrides.get(hunkKey) ?? codeBlockWordWrap);
    const header = el("div", { className: "patchHunkHeader" });
    const headerText = el("div", { className: "patchHunkHeaderText" });
    headerText.textContent = hunk.header || "@@";
    header.appendChild(headerText);

    const actions = el("div", { className: "patchHunkActions" });
    const wrapBtn = buildPatchWrapToggleButton(wrap, hunkKey);
    actions.appendChild(wrapBtn);

    const jumpTarget = getPatchJumpTarget(entry, hunk);
    if (jumpTarget) {
      const jumpBtn = el("button", { type: "button", className: "patchHunkActionBtn iconBtn" });
      jumpBtn.innerHTML = PATCH_JUMP_ICON_SVG;
      const jumpTooltip = formatTemplate(i18n.patchJumpTooltip || localization.defaults.patchJumpTooltip, jumpTarget.line);
      jumpBtn.title = jumpTooltip;
      jumpBtn.setAttribute("aria-label", jumpTooltip);
      jumpBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        vscode.postMessage({
          type: "openLocalFile",
          fsPath: jumpTarget.fsPath,
          line: jumpTarget.line,
        });
      });
      actions.appendChild(jumpBtn);
    }

    header.appendChild(actions);
    wrap.appendChild(header);

    const labels = el("div", { className: "patchDiffColumnLabels" });
    const before = el("div", { className: "patchDiffColumnLabel patchDiffColumnLabel-before" });
    before.textContent = i18n.patchBefore || localization.defaults.patchBefore;
    const after = el("div", { className: "patchDiffColumnLabel patchDiffColumnLabel-after" });
    after.textContent = i18n.patchAfter || localization.defaults.patchAfter;
    labels.appendChild(before);
    labels.appendChild(after);
    wrap.appendChild(labels);

    const rows = Array.isArray(hunk.rows) ? hunk.rows : [];
    const blocks = el("div", { className: "patchDiffBlocks" });
    blocks.appendChild(renderPatchBlock(rows, "left", entryLanguage));
    blocks.appendChild(renderPatchBlock(rows, "right", entryLanguage));
    wrap.appendChild(blocks);
    return wrap;
  }

  function buildPatchHunkKey(entry, hunkIndex) {
    const entryId = entry && typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : "patch";
    const safeIndex = Number.isInteger(hunkIndex) && hunkIndex >= 0 ? hunkIndex : 0;
    return `${entryId}:hunk:${safeIndex}`;
  }

  function buildPatchWrapToggleButton(hunkEl, hunkKey) {
    const button = el("button", { type: "button", className: "patchHunkActionBtn patchHunkActionBtn-wrap iconBtn" });
    syncPatchWrapButton(button, hunkEl instanceof HTMLElement && hunkEl.classList.contains("patchHunk-wrapEnabled"));
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!(hunkEl instanceof HTMLElement)) return;
      const enabled = !hunkEl.classList.contains("patchHunk-wrapEnabled");
      hunkEl.classList.toggle("patchHunk-wrapEnabled", enabled);
      patchHunkWrapOverrides.set(hunkKey, enabled);
      syncPatchWrapButton(button, enabled);
      schedulePatchLayoutSync();
    });
    return button;
  }

  function syncPatchWrapButton(button, enabled) {
    if (!(button instanceof HTMLButtonElement)) return;
    globalThis.CHVWordWrap.syncButton(button, enabled);
    const label = enabled
      ? i18n.patchWrapOffTooltip || i18n.patchWrapOff || localization.defaults["patchWrapOffTooltip"]
      : i18n.patchWrapOnTooltip || i18n.patchWrapOn || localization.defaults["patchWrapOnTooltip"];
    button.title = label;
    button.setAttribute("aria-label", i18n.codeWordWrap || localization.defaults.codeWordWrap);
  }

  function getPatchJumpTarget(entry, hunk) {
    const rows = Array.isArray(hunk && hunk.rows) ? hunk.rows : [];
    const targetAfterLine = rows.find((row) => row && typeof row.rightLine === "number")?.rightLine;
    if (typeof targetAfterLine === "number") {
      const afterPath =
        entry && typeof entry.movePath === "string" && entry.movePath.trim()
          ? entry.movePath.trim()
          : entry && typeof entry.path === "string"
            ? entry.path
            : "";
      if (afterPath) return { fsPath: afterPath, line: targetAfterLine };
    }

    const targetBeforeLine = rows.find((row) => row && typeof row.leftLine === "number")?.leftLine;
    if (typeof targetBeforeLine === "number") {
      const beforePath = entry && typeof entry.path === "string" ? entry.path : "";
      if (beforePath) return { fsPath: beforePath, line: targetBeforeLine };
    }
    return null;
  }

  function renderPatchBlock(rows, side, entryLanguage) {
    const block = el("section", { className: `patchDiffBlock patchDiffBlock-${side}` });
    const lineColumn = el("div", { className: `patchDiffLineColumn patchDiffLineColumn-${side}` });
    const viewport = el("div", { className: `patchDiffViewport patchDiffViewport-${side}` });
    const textColumn = el("div", { className: `patchDiffTextColumn patchDiffTextColumn-${side}` });
    const highlightedLines = createHighlightedPatchLines(rows, side, entryLanguage);

    rows.forEach((row, index) => {
      const kind = row && typeof row.kind === "string" ? row.kind : "context";
      const lineValue =
        side === "left"
          ? row && typeof row.leftLine === "number"
            ? row.leftLine
            : null
          : row && typeof row.rightLine === "number"
            ? row.rightLine
            : null;
      const textValue =
        side === "left"
          ? row && typeof row.leftText === "string"
            ? row.leftText
            : ""
          : row && typeof row.rightText === "string"
            ? row.rightText
            : "";

      lineColumn.appendChild(renderPatchLineNumber(lineValue, side, kind, index));
      textColumn.appendChild(renderPatchTextCell(textValue, side, kind, index, highlightedLines?.[index]));
    });

    viewport.appendChild(textColumn);
    block.appendChild(lineColumn);
    block.appendChild(viewport);
    return block;
  }

  function renderPatchLineNumber(value, side, kind, rowIndex) {
    const cell = el("div", {
      className: `patchDiffLineNo patchDiffLineNo-${side} patchDiffLineNo-${kind}`,
    });
    cell.dataset.rowIndex = String(rowIndex);
    cell.textContent = typeof value === "number" ? String(value) : "";
    return cell;
  }

  function renderPatchTextCell(text, side, kind, rowIndex, highlightedLine) {
    const cell = el("div", {
      className: `patchDiffText patchDiffText-${side} patchDiffText-${kind}`,
    });
    cell.dataset.rowIndex = String(rowIndex);
    const safeText = typeof text === "string" ? text : "";
    if (safeText && highlightedLine && typeof highlightedLine.html === "string") {
      const codeEl = el("code", { className: "patchDiffCode" });
      if (typeof highlightedLine.className === "string" && highlightedLine.className.trim()) {
        for (const className of highlightedLine.className.split(/\s+/)) {
          if (className) codeEl.classList.add(className);
        }
      }
      if (typeof highlightedLine.style === "string" && highlightedLine.style.trim()) {
        codeEl.style.cssText = highlightedLine.style;
        codeEl.style.backgroundColor = "transparent";
      }
      codeEl.innerHTML = highlightedLine.html;
      codeEl.setAttribute("dir", "ltr");
      if (registerPageSearchTextUnit(codeEl, safeText, "direct")) {
        cell.appendChild(codeEl);
        return cell;
      }
    }
    cell.textContent = safeText || " ";
    if (safeText) registerPageSearchTextUnit(cell, safeText, "direct");
    return cell;
  }

  function createHighlightedPatchLines(rows, side, entryLanguage) {
    if (!entryLanguage || !Array.isArray(rows) || rows.length === 0) return null;
    const shiki = getShikiHighlighter();
    if (!shiki || typeof shiki.highlightCodeToHtml !== "function") return null;

    const codeEntries = [];
    rows.forEach((row, rowIndex) => {
      const lineNumber = side === "left" ? row && row.leftLine : row && row.rightLine;
      if (!Number.isSafeInteger(lineNumber) || lineNumber < 1) return;
      const text =
        side === "left"
          ? row && typeof row.leftText === "string"
            ? row.leftText
            : ""
          : row && typeof row.rightText === "string"
            ? row.rightText
            : "";
      codeEntries.push({ rowIndex, text });
    });
    if (codeEntries.length === 0) return null;
    const codeLines = codeEntries.map((entry) => entry.text);
    let codeCharacterCount = Math.max(0, codeLines.length - 1);
    for (const line of codeLines) {
      if (line.length > MAX_SHIKI_DIFF_CHARACTERS - codeCharacterCount) return null;
      codeCharacterCount += line.length;
    }
    const codeText = codeLines.join("\n");
    if (
      !codeText ||
      codeText.length !== codeCharacterCount ||
      codeText.length > MAX_SHIKI_DIFF_CHARACTERS
    ) {
      return null;
    }

    let html = "";
    try {
      html = shiki.highlightCodeToHtml(codeText, entryLanguage) || "";
    } catch {
      return null;
    }
    if (!html) return null;

    const temporary = el("div", {});
    temporary.innerHTML = html.trim();
    const highlightedPre = temporary.firstElementChild;
    if (!(highlightedPre instanceof HTMLElement) || highlightedPre.tagName.toLowerCase() !== "pre") return null;
    const highlightedCode = highlightedPre.querySelector("code");
    if (!(highlightedCode instanceof HTMLElement)) return null;
    const lineElements = Array.from(highlightedCode.children);
    if (lineElements.some((element) => !(element instanceof HTMLElement) || !element.classList.contains("line"))) {
      return null;
    }
    if (lineElements.length !== codeLines.length) return null;
    if (lineElements.some((line, index) => (line.textContent || "") !== codeLines[index])) return null;

    const className = highlightedPre.className;
    const style = highlightedPre.getAttribute("style") || "";
    const highlightedLines = Array.from({ length: rows.length }, () => null);
    codeEntries.forEach((entry, index) => {
      highlightedLines[entry.rowIndex] = {
        className,
        html: lineElements[index].innerHTML,
        style,
      };
    });
    return highlightedLines;
  }

  function renderPatchDiffUnavailable(entry) {
    return el("div", { className: "toolCardSecondary", textContent: entry.detailsUnavailable === "limit" ? i18n.patchDiffLimit : i18n.patchDiffUnavailable });
  }

  function renderSignedCountBadge(value, kind, available = true) {
    const badge = el("span", { className: `patchCountBadge patchCountBadge-${kind}` });
    if (!available) {
      badge.textContent = "—"; badge.title = kind === "add" ? i18n.patchAddedUnavailable : i18n.patchRemovedUnavailable;
      badge.setAttribute("aria-label", badge.title); return badge;
    }
    const safeValue = Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
    badge.textContent = `${kind === "add" ? "+" : "-"}${safeValue}`;
    return badge;
  }

  function buildPatchEntryTitle(entry) {
    const basePath = entry && typeof entry.displayPath === "string" ? entry.displayPath : "";
    const movePath = entry && typeof entry.moveDisplayPath === "string" ? entry.moveDisplayPath : "";
    if (movePath && movePath !== basePath) return `${basePath} -> ${movePath}`;
    return basePath;
  }

  function inferPatchLanguage(entry) {
    const candidates = [
      entry && typeof entry.path === "string" ? entry.path : "",
      entry && typeof entry.movePath === "string" ? entry.movePath : "",
      entry && typeof entry.displayPath === "string" ? entry.displayPath : "",
      entry && typeof entry.moveDisplayPath === "string" ? entry.moveDisplayPath : "",
    ];

    for (const candidate of candidates) {
      const language = inferPatchLanguageFromPath(candidate);
      if (language) return language;
    }
    return "";
  }

  function schedulePatchLayoutSync() {
    if (patchLayoutFrame) cancelAnimationFrame(patchLayoutFrame);
    patchLayoutFrame = requestAnimationFrame(() => {
      patchLayoutFrame = 0;
      syncAllPatchHunkLayouts();
    });
  }

  function syncAllPatchHunkLayouts() {
    const hunks = Array.from(document.querySelectorAll(".patchHunk"))
      .filter(hunk => hunk instanceof HTMLElement && hunk.getClientRects().length > 0);
    globalThis.CHVWordWrap.alignDiffHunks(hunks);
  }

  function inferPatchLanguageFromPath(rawPath) {
    const normalized = String(rawPath || "").trim().replace(/\\/g, "/");
    if (!normalized) return "";

    const segments = normalized.split("/");
    const fileName = String(segments[segments.length - 1] || "").toLowerCase();
    if (!fileName) return "";

    if (PATCH_LANGUAGE_BY_FILENAME[fileName]) return PATCH_LANGUAGE_BY_FILENAME[fileName];
    if (fileName.startsWith(".env.")) return "dotenv";
    if (fileName.startsWith("dockerfile.")) return "dockerfile";
    if (fileName.startsWith("makefile.")) return "makefile";

    const directoryNames = segments.slice(0, -1).map((segment) => String(segment || "").toLowerCase());
    const parentDirectory = directoryNames[directoryNames.length - 1] || "";
    if (fileName === "config" && parentDirectory === ".ssh") return "ssh-config";
    if (directoryNames.includes(".ssh") && parentDirectory === "config.d") return "ssh-config";
    if (
      fileName.endsWith(".conf") &&
      /\.(?:automount|device|link|mount|netdev|network|path|scope|service|slice|snapshot|socket|swap|target|timer)\.d$/u.test(
        parentDirectory,
      )
    ) {
      return "systemd";
    }
    if (fileName.endsWith(".conf") && directoryNames.some((name) => name === "apache2" || name === "httpd")) {
      return "apache";
    }
    if (fileName.endsWith(".conf") && directoryNames.includes("nginx")) return "nginx";

    const dotIndex = fileName.lastIndexOf(".");
    if (dotIndex < 0) return "";
    const ext = fileName.slice(dotIndex).toLowerCase();
    return PATCH_LANGUAGE_BY_EXTENSION[ext] || "";
  }

  function renderTool(item, cardKey) {
    const row = el("div", { className: "row tool" });
    const presentation = resolveToolPresentation(item);
    const sentFiles = item.sentFiles && typeof item.sentFiles === "object" ? item.sentFiles : null;
    const bubble = el("div", { className: "bubble tool toolCard" });
    applyTimelineCardWidthState(bubble, cardKey);
    applyBookmarkMetadata(bubble, item);
    bubble.classList.add(`toolCard-kind-${presentation.toolKind}`);
    if (presentation.severity) bubble.classList.add(`toolCard-severity-${presentation.severity}`);
    if (sentFiles && (sentFiles.status === "warning" || sentFiles.status === "error")) {
      bubble.classList.add(`toolCard-severity-${sentFiles.status}`);
    }
    if (showDetails) bubble.classList.add("toolCard-expanded");

    const header = el("div", { className: "toolCardHeader" });
    const titleWrap = el("div", { className: "toolCardTitleWrap" });
    const icon = el("span", { className: "toolCardIcon", "aria-hidden": "true" });
    icon.innerHTML = getToolIconSvg(presentation.toolKind);
    titleWrap.appendChild(icon);
    const title = el("div", { className: "toolCardTitle" });
    title.textContent = presentation.title;
    titleWrap.appendChild(title);
    header.appendChild(titleWrap);
    const headerActions = el("div", { className: "toolCardHeaderActions" });
    const sentFileHeaderStatuses = sentFiles ? new Set() : null;
    if (sentFiles) {
      let statusKey = normalizeToolStatusKey(sentFiles.status);
      const executionStatus = normalizeToolStatusKey(item.execution?.status);
      // Keep non-success classification while displaying the recorded interruption reason.
      if (statusKey === "error" && (executionStatus === "interrupted" || executionStatus === "cancelled")) statusKey = executionStatus;
      if (statusKey === "pending") statusKey = "unconfirmed";
      const status = statusKey === "warning" ? i18n.sentFilesWarning || localization.defaults.sentFilesWarning
        : normalizeToolStatus(statusKey);
      if (status) {
        headerActions.appendChild(el("span", { className: "toolCardBadge", textContent: status }));
        sentFileHeaderStatuses.add(statusKey);
      }
    }
    if (presentation.badgeText) {
      const badge = el("span", { className: "toolCardBadge" });
      badge.textContent = presentation.badgeText;
      headerActions.appendChild(badge);
    }
    if (item.execution && (item.execution.status === "staged" || item.execution.status === "unconfirmed")
      && !sentFileHeaderStatuses?.has(item.execution.status)) {
      headerActions.appendChild(el("span", { className: "toolCardBadge", textContent: normalizeToolStatus(item.execution.status) }));
      sentFileHeaderStatuses?.add(item.execution.status);
    }
    appendBookmarkButton(headerActions, item);
    headerActions.appendChild(createTimelineCardWidthButton(cardKey, bubble));
    header.appendChild(headerActions);
    bubble.appendChild(header);

    const primary = el("div", { className: "toolCardPrimary" });
    if (!showDetails) {
      primary.classList.add("toolCardPrimary-clamped");
      primary.title = presentation.primaryText;
    }
    primary.textContent = presentation.primaryText;
    if (!sentFiles || !Array.isArray(item.attachments) || item.attachments.length === 0) bubble.appendChild(primary);

    if (sentFiles && typeof sentFiles.caption === "string" && sentFiles.caption) {
      bubble.appendChild(el("div", { className: "toolCardSecondary toolSentFileNotice", textContent: sentFiles.caption }));
    }
    if (sentFiles && typeof sentFiles.notice === "string" && sentFiles.notice) {
      bubble.appendChild(el("div", { className: "toolCardSecondary toolSentFileNotice", textContent: sentFiles.notice }));
    }
    if (sentFiles && sentFiles.truncated) {
      bubble.appendChild(el("div", { className: "toolCardSecondary", textContent: i18n.sentFilesMoreDetails || localization.defaults.sentFilesMoreDetails }));
    }

    if (presentation.secondaryText) {
      const secondary = el("div", { className: "toolCardSecondary" });
      secondary.textContent = presentation.secondaryText;
      bubble.appendChild(secondary);
    }

    if (presentation.relatedFilePath && presentation.relatedFilePath !== presentation.primaryText) {
      const pathRow = el("div", { className: "toolCardPath" });
      pathRow.title = presentation.relatedFilePath;
      pathRow.textContent = presentation.relatedFilePath;
      bubble.appendChild(pathRow);
    }

    const metaLine = el("div", { className: "toolCardMetaLine" });
    const metaTags = el("div", { className: "toolCardMetaTags" });
    appendToolMetaTag(metaTags, item.name || "function_call");
    if (typeof item.messageIndex === "number") {
      appendToolMetaTag(metaTags, `#${item.messageIndex}`);
    }
    if (typeof item.callId === "string") {
      appendToolMetaTag(metaTags, item.callId, item.callId);
    }
    if (typeof item.timestampIso === "string") {
      appendToolMetaTag(metaTags, formatIsoYmdHms(item.timestampIso), item.timestampIso);
    }
    if (showDetails) appendToolExecutionMetaTags(metaTags, item && item.execution, sentFileHeaderStatuses);
    if (metaTags.childElementCount > 0) {
      metaLine.appendChild(metaTags);
      bubble.appendChild(metaLine);
    }

    const attachments = Array.isArray(item.attachments)
      ? item.attachments.filter((attachment) => attachment && typeof attachment === "object")
      : [];
    if (attachments.length > 0) {
      bubble.appendChild(renderMessageAttachments(attachments, item));
    }

    if (showDetails) {
      if (item.detailsOmitted) {
        bubble.appendChild(renderLazyDetailsPlaceholder());
        requestFullDetailsIfNeeded();
      } else {
        appendToolDetailsBlock(bubble, i18n.arguments || localization.defaults.arguments, "json", item.argumentsText);
        appendToolDetailsBlock(bubble, i18n.output || localization.defaults.output, "", item.outputText);
      }
    }

    row.appendChild(bubble);
    return row;
  }

  function shouldRenderToolCard(item) {
    const hasImageAttachment = Array.isArray(item?.attachments)
      && item.attachments.some((attachment) => attachment?.type === "image");
    return toolDisplayMode === "compactCards" || showDetails || hasImageAttachment || !!item?.sentFiles;
  }

  function appendToolExecutionMetaTags(container, execution, displayedStatuses) {
    if (!execution || typeof execution !== "object") return;
    const status = normalizeToolStatus(execution.status);
    // Compare status codes, never localized labels; delivery warnings still differ from execution success.
    if (status && !displayedStatuses?.has(normalizeToolStatusKey(execution.status))) {
      appendToolMetaTag(container, formatTemplate(getSafeUiText(i18n.toolStatus, localization.defaults.toolStatus), status));
    }
    if (typeof execution.exitCode === "number" && Number.isFinite(execution.exitCode)) {
      appendToolMetaTag(container, formatTemplate(getSafeUiText(i18n.toolExitCode, localization.defaults.toolExitCode), String(Math.trunc(execution.exitCode))));
    }
    if (typeof execution.durationMs === "number" && Number.isFinite(execution.durationMs)) {
      appendToolMetaTag(container, formatTemplate(getSafeUiText(i18n.toolDuration, localization.defaults.toolDuration), formatDurationMs(execution.durationMs)));
    }
    const errorText = typeof execution.error === "string" ? execution.error.trim() : "";
    if (errorText) appendToolMetaTag(container, errorText, errorText);
  }

  function normalizeToolStatusKey(value) {
    const status = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (status === "failed") return "error";
    if (status === "timed_out") return "timeout";
    if (status === "canceled") return "cancelled";
    return status;
  }

  function normalizeToolStatus(value) {
    const status = normalizeToolStatusKey(value);
    if (!status) return "";
    if (status === "success") return getSafeUiText(i18n.toolStatusSuccess, localization.defaults.toolStatusSuccess);
    if (status === "staged") return i18n.toolStatusStaged;
    if (status === "unconfirmed") return i18n.toolStatusUnconfirmed;
    if (status === "completed") return getSafeUiText(i18n.toolStatusCompleted, localization.defaults.toolStatusCompleted);
    if (status === "error") return getSafeUiText(i18n.toolStatusError, localization.defaults.toolStatusError);
    if (status === "timeout") return getSafeUiText(i18n.toolStatusTimeout, localization.defaults.toolStatusTimeout);
    if (status === "interrupted") return getSafeUiText(i18n.toolStatusInterrupted, localization.defaults.toolStatusInterrupted);
    if (status === "cancelled") return getSafeUiText(i18n.toolStatusCancelled, localization.defaults.toolStatusCancelled);
    return status;
  }

  function formatDurationMs(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
    const ms = Math.round(value);
    if (ms < 1000) return `${ms}ms`;
    const seconds = ms / 1000;
    if (seconds < 60) return `${seconds.toFixed(seconds >= 10 ? 1 : 2).replace(/\.?0+$/u, "")}s`;
    const totalSeconds = Math.round(seconds);
    if (totalSeconds >= 3600) {
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    }
    const minutes = Math.floor(totalSeconds / 60);
    const remainingSeconds = totalSeconds % 60;
    return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
  }

  function normalizeLongMessageFoldingMode(value) {
    return value === "manual" || value === "auto" || value === "always" ? value : "off";
  }

  function normalizeImageSettings(value) {
    const rawSize = value && typeof value.thumbnailSize === "string" ? value.thumbnailSize : "";
    const thumbnailSize = rawSize === "small" || rawSize === "large" ? rawSize : "medium";
    return { thumbnailSize };
  }

  function normalizeChatOpenPosition(value) {
    if (value === "latest") return "latest";
    return value === "lastMessage" ? "lastMessage" : "top";
  }

  function normalizePanelKind(value, legacyIsPreview) {
    if (value === "reusable" || value === "session" || value === "branch") return value;
    return legacyIsPreview === true ? "reusable" : "session";
  }

  function debugChatOpenPosition(eventName, details) {
    debugWebview("chatOpenPosition", eventName, details);
  }

  function debugVisibleLayout(eventName, details = {}) {
    debugWebview("viewLayout", eventName, {
      revision: hostViewStateRevision,
      hostVisible: hostViewVisible,
      documentState: document.visibilityState,
      viewportWidth: Math.max(0, Math.round(Number(window.innerWidth) || 0)),
      viewportHeight: Math.max(0, Math.round(Number(window.innerHeight) || 0)),
      toolbarWidth: toolbarEl instanceof HTMLElement ? toolbarEl.clientWidth : 0,
      scrollRootWidth: scrollRootEl instanceof HTMLElement ? scrollRootEl.clientWidth : 0,
      lastStableWidth: lastStableVisibleLayoutWidth,
      lastStableHeight: lastStableVisibleLayoutHeight,
      resumePending: visibleLayoutResumePending,
      returnPending: visibleLayoutReturnPending,
      widthRetained:
        document.body instanceof HTMLElement && document.body.classList.contains("viewLayoutWidthRetained"),
      maskActive:
        document.body instanceof HTMLElement && document.body.classList.contains("viewLayoutAtomicMask"),
      ...details,
    });
  }

  function debugWebview(scope, eventName, details) {
    if (!debugLoggingEnabled) return;
    vscode.postMessage({
      type: "debug",
      scope,
      event: eventName,
      details: sanitizeDebugDetails(details),
    });
  }

  function sanitizeDebugDetails(details) {
    const out = {};
    if (!details || typeof details !== "object") return out;
    for (const [key, value] of Object.entries(details)) {
      if (typeof value === "number") {
        out[key] = Number.isFinite(value) ? value : null;
      } else if (typeof value === "boolean" || value == null) {
        out[key] = value;
      } else {
        out[key] = String(value).slice(0, 96);
      }
    }
    return out;
  }

  function getDebugSessionName(fsPath) {
    const text = String(fsPath || "").replace(/\\/g, "/");
    return text.split("/").filter(Boolean).pop() || "unknown";
  }

  function getToolIconSvg(toolKind) {
    if (toolKind === "sendFile") return TOOL_ICON_SVGS.read;
    return TOOL_ICON_SVGS[toolKind] || TOOL_ICON_SVGS.unknown;
  }

  function resolveToolPresentation(item) {
    if (item.advisor) {
      const statuses = {
        called: i18n.claudeAdvisorCalled,
        reviewed: i18n.claudeAdvisorReviewed,
        redacted: i18n.claudeAdvisorRedacted,
        declined: i18n.claudeAdvisorDeclined,
        unavailable: i18n.claudeAdvisorUnavailable,
      };
      if (Object.hasOwn(statuses, item.advisor.status)) {
        return {
          toolKind: "agent",
          title: i18n.claudeAdvisorTitle,
          primaryText: statuses[item.advisor.status],
          secondaryText: item.advisor.truncated ? i18n.claudeAdvisorTruncated : "",
        };
      }
    }
    const raw = item && item.presentation && typeof item.presentation === "object" ? item.presentation : null;
    const toolKind =
      raw && typeof raw.toolKind === "string" && raw.toolKind.trim().length > 0 ? raw.toolKind.trim() : "unknown";
    const titles = {
      bash: i18n.toolTitleBash || localization.defaults.toolTitleBash,
      read: i18n.toolTitleRead || localization.defaults.toolTitleRead,
      write: i18n.toolTitleWrite || localization.defaults.toolTitleWrite,
      edit: i18n.toolTitleEdit || localization.defaults.toolTitleEdit,
      exec: i18n.toolTitleExec || localization.defaults.toolTitleExec,
      grep: i18n.toolTitleGrep || localization.defaults.toolTitleGrep,
      glob: i18n.toolTitleGlob || localization.defaults.toolTitleGlob,
      webSearch: i18n.toolTitleWebSearch || localization.defaults.toolTitleWebSearch,
      webFetch: i18n.toolTitleWebFetch || localization.defaults.toolTitleWebFetch,
      imageGeneration: i18n.toolTitleImageGeneration || localization.defaults.toolTitleImageGeneration,
      sendFile: i18n.toolTitleSendFile || localization.defaults.toolTitleSendFile,
      agent: i18n.toolTitleAgent || localization.defaults.toolTitleAgent,
      wait: i18n.toolTitleWait || localization.defaults.toolTitleWait,
      unknown: i18n.toolTitleUnknown || localization.defaults.toolTitleUnknown,
    };
    const title =
      raw && typeof raw.title === "string" && raw.title.trim().length > 0
        ? raw.title.trim()
        : Object.hasOwn(titles, toolKind) ? titles[toolKind] : titles.unknown;
    const primaryText =
      raw && typeof raw.primaryText === "string" && raw.primaryText.trim().length > 0
        ? raw.primaryText.trim()
        : item.name || "function_call";
    const secondaryText = resolveToolSecondary(raw && raw.secondary) || (
      raw && typeof raw.secondaryText === "string" && raw.secondaryText.trim().length > 0
        ? raw.secondaryText.trim()
        : "");
    const badgeText = resolveToolBadge(raw && raw.badge) || (
      raw && typeof raw.badgeText === "string" && raw.badgeText.trim().length > 0 ? raw.badgeText.trim() : "");
    const severity =
      raw && (raw.severity === "info" || raw.severity === "warning" || raw.severity === "error")
        ? raw.severity
        : "";
    const relatedFilePath =
      raw && typeof raw.relatedFilePath === "string" && raw.relatedFilePath.trim().length > 0
        ? raw.relatedFilePath.trim()
        : "";
    return { toolKind, title, primaryText, secondaryText, badgeText, severity, relatedFilePath };
  }

  function resolveToolSecondary(value) {
    if (!value || typeof value !== "object") return "";
    const isText = (text) => typeof text === "string" && text.length > 0 && text.length <= 4096;
    switch (value.kind) {
      case "cwd":
        return isText(value.value) ? formatTemplate(i18n.toolMetaCwd || localization.defaults.toolMetaCwd, value.value) : "";
      case "line":
        return Number.isFinite(value.line) ? formatTemplate(i18n.toolMetaLine || localization.defaults.toolMetaLine, value.line) : "";
      case "linesRange":
        return Number.isFinite(value.start) && Number.isFinite(value.end) && value.end >= value.start
          ? formatTemplate(i18n.toolMetaLinesRange || localization.defaults.toolMetaLinesRange, value.start, value.end) : "";
      case "replaceSnippet":
        return isText(value.before) && isText(value.after)
          ? formatTemplate(i18n.toolMetaReplaceSnippet || localization.defaults.toolMetaReplaceSnippet, value.before, value.after) : "";
      case "patchReady":
        return i18n.toolMetaPatchReady || localization.defaults.toolMetaPatchReady;
      default:
        return "";
    }
  }

  function resolveToolBadge(value) {
    if (!value || typeof value !== "object") return "";
    switch (value.kind) {
      case "created": return i18n.toolBadgeCreated || localization.defaults.toolBadgeCreated;
      case "deleted": return i18n.toolBadgeDeleted || localization.defaults.toolBadgeDeleted;
      case "modified": return i18n.toolBadgeModified || localization.defaults.toolBadgeModified;
      case "patched": return i18n.toolBadgePatched || localization.defaults.toolBadgePatched;
      case "renamed": return i18n.toolBadgeRenamed || localization.defaults.toolBadgeRenamed;
      case "exitCode": return Number.isFinite(value.exitCode)
        ? formatTemplate(i18n.toolBadgeExitCode || localization.defaults.toolBadgeExitCode, value.exitCode) : "";
      default: return "";
    }
  }

  function appendToolMetaTag(container, text, title) {
    if (!(container instanceof Element)) return;
    const normalizedText = typeof text === "string" ? text.trim() : "";
    if (!normalizedText) return;
    const tag = el("span", { className: "toolCardMetaTag" });
    tag.textContent = normalizedText;
    if (typeof title === "string" && title.trim().length > 0) tag.title = title.trim();
    container.appendChild(tag);
  }

  function formatTemplate(template, ...values) {
    const base = typeof template === "string" ? template : "";
    return base.replace(/\{(\d+)\}/g, (_match, indexText) => {
      const index = Number(indexText);
      const value = Number.isInteger(index) ? values[index] : "";
      return value === undefined || value === null ? "" : String(value);
    });
  }

  function appendToolDetailsBlock(container, label, lang, text) {
    if (typeof text !== "string" || text.length === 0) return;
    const details = el("details", {});
    details.open = text.length < 2000;
    const summary = el("summary", {});
    summary.textContent = label;
    details.appendChild(summary);
    details.appendChild(renderCodeBlock(lang, text, { copyIcon: true }));
    container.appendChild(details);
  }

  function renderLazyDetailsPlaceholder() {
    const placeholder = el("div", { className: "toolCardSecondary" });
    placeholder.textContent = getSafeUiText(i18n.detailsLoading, localization.defaults.detailsLoading);
    return placeholder;
  }

  function getNoteContent(item) {
    const historyIncomplete = item && item.noticeKind === "historyIncomplete";
    const antigravityPartial = item && item.noticeKind === "antigravityPartial";
    let noteTitle = historyIncomplete ? getSafeUiText(i18n.historyIncompleteTitle, localization.defaults.historyIncompleteTitle)
      : antigravityPartial ? getSafeUiText(i18n.antigravityPartialTitle, localization.defaults.antigravityPartialTitle) : item && item.title;
    let noteText = historyIncomplete ? getSafeUiText(i18n.historyIncompleteMessage, localization.defaults.historyIncompleteMessage)
      : antigravityPartial ? getSafeUiText(i18n.antigravityPartialMessage, localization.defaults.antigravityPartialMessage) : item && item.text;
    const notice = item?.claudeNotice;
    const pluginNote = notice?.kind === "pluginNote";
    if (pluginNote) {
      if (!normalizeClaudeTranscriptNoticeId(notice.id) || typeof notice.body !== "string") return null;
      noteTitle = getSafeUiText(i18n.claudePluginNote, localization.defaults.claudePluginNote);
      noteText = notice.body;
    } else if (notice?.kind === "modelFallback") {
      if (typeof notice.originalModel !== "string" || typeof notice.fallbackModel !== "string") return null;
      noteTitle = getSafeUiText(i18n.claudeModelFallback, localization.defaults.claudeModelFallback);
      const key = notice.reason === "highDemand" ? "claudeModelFallbackHighDemand"
        : notice.reason === "unavailable" ? "claudeModelFallbackUnavailable"
        : notice.reason === "lastResort" ? "claudeModelFallbackLastResort" : "claudeModelFallbackOther";
      noteText = formatTemplate(getSafeUiText(i18n[key], localization.defaults[key]), notice.originalModel, notice.fallbackModel);
    }
    return { title: noteTitle, text: noteText, pluginNote };
  }

  function renderNote(item, cardKey) {
    const content = getNoteContent(item);
    if (!content) return null;
    const { title: noteTitle, text: noteText, pluginNote } = content;
    const notice = item?.claudeNotice;
    const row = el("div", { className: "row tool" });
    const bubble = el("div", { className: "bubble tool" });
    if (pluginNote) bubble.dataset.progressId = notice.id;
    applyTimelineCardWidthState(bubble, cardKey);
    applyBookmarkMetadata(bubble, item);
    const title = el("div", { className: "metaLine" });
    if (pluginNote) title.dataset.pageSearchIgnore = "true";
    const titleText = el("span", {});
    titleText.textContent = noteTitle ? String(noteTitle) : i18n.noteTitle || localization.defaults.noteTitle;
    title.appendChild(titleText);
    const headerActions = el("div", { className: "messageNav cardHeaderActions" });
    appendBookmarkButton(headerActions, item);
    headerActions.appendChild(createTimelineCardWidthButton(cardKey, bubble));
    title.appendChild(headerActions);
    bubble.appendChild(title);
    if (noteText) {
      const textBlock = el("div", { className: pluginNote ? "textBlock claudePluginNoteBody" : "textBlock" });
      textBlock.textContent = String(noteText);
      bubble.appendChild(textBlock);
    }
    if (pluginNote && notice.truncated === true) {
      const truncated = el("div", { className: "toolCardSecondary" });
      truncated.dataset.pageSearchIgnore = "true";
      truncated.textContent = getSafeUiText(i18n.claudePluginNoteTruncated, localization.defaults.claudePluginNoteTruncated);
      bubble.appendChild(truncated);
    }
    row.appendChild(bubble);
    return row;
  }

  function formatIsoYmdHm(iso) {
    return formatIsoWithKind(iso, "ymdhm");
  }

  function formatIsoYmdHms(iso) {
    return formatIsoWithKind(iso, "ymdhms");
  }

  const dtfCache = new Map();

  function getTimeZone() {
    const tz = dateTime && typeof dateTime.timeZone === "string" ? dateTime.timeZone.trim() : "";
    return tz.length > 0 ? tz : null;
  }

  function getDtf(kind, timeZone) {
    const key = `${kind}|${timeZone}`;
    if (dtfCache.has(key)) return dtfCache.get(key);
    try {
      const opts =
        kind === "ymdhms"
          ? {
              timeZone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hourCycle: "h23",
            }
          : {
              timeZone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            };
      // Force Latin digits so parsed numbers stay stable across locale numeral systems.
      const dtf = new Intl.DateTimeFormat("en-US-u-nu-latn", opts);
      dtfCache.set(key, dtf);
      return dtf;
    } catch {
      return null;
    }
  }

  function formatIsoWithKind(iso, kind) {
    if (typeof iso !== "string") return "";
    const s = iso.trim();
    if (!s) return "";
    const ms = Date.parse(s);
    if (!Number.isFinite(ms)) return s;
    const tz = getTimeZone();
    if (!tz) return s;

    const dtf = getDtf(kind, tz);
    if (!dtf) return s;
    let parts;
    try {
      parts = dtf.formatToParts(new Date(ms));
    } catch {
      return s;
    }

    const out = {};
    for (const p of parts) {
      if (
        p.type === "year" ||
        p.type === "month" ||
        p.type === "day" ||
        p.type === "hour" ||
        p.type === "minute" ||
        p.type === "second"
      ) {
        out[p.type] = p.value;
      }
    }

    const year = out.year;
    const month = out.month;
    const day = out.day;
    const hour = out.hour;
    const minute = out.minute;
    const second = out.second;

    if (typeof year !== "string" || typeof month !== "string" || typeof day !== "string") return s;
    if (typeof hour !== "string" || typeof minute !== "string") return s;
    if (kind === "ymdhms" && typeof second !== "string") return s;

    return kind === "ymdhms"
      ? `${year}-${month}-${day} ${hour}:${minute}:${second}`
      : `${year}-${month}-${day} ${hour}:${minute}`;
  }

  function renderCodeBlock(lang, code, options) {
    const codeText = String(code || "");
    const explicitLanguage = typeof lang === "string" ? lang.trim() : "";
    const mermaidOrdinal = Number(options && options.mermaidOrdinal);
    if (
      isMermaidLanguage(lang) &&
      Number.isSafeInteger(mermaidOrdinal) &&
      mermaidOrdinal >= 1 &&
      mermaidOrdinal <= MAX_MERMAID_DIAGRAMS_PER_MESSAGE
    ) {
      const diagram = createMermaidBlock(code, {
        cardKey: options && options.cardKey,
        cardNumber: options && options.cardNumber,
        messageIndex: options && options.messageIndex,
        ordinal: mermaidOrdinal,
      });
      if (diagram) return diagram;
    }

    const label = explicitLanguage ? resolveMarkdownCodeLabel(explicitLanguage, codeText) : "";
    return buildCodeBlockDisplay(codeText, explicitLanguage || undefined, label);
  }

  function appendTerminalCodeOutput(container, text) {
    const pre = el("pre", { className: "systemEventOutput", textContent: text });
    container.appendChild(text ? buildCodeBlockDisplay(text, undefined, "", pre, true) : pre);
  }

  function buildCodeBlockDisplay(codeText, languageHint, label, fallbackPre, terminal = false) {
    const wrap = el("div", { className: terminal ? "codeBlock codeBlock-terminal" : "codeBlock" });
    const header = el("div", { className: "codeHeader" });
    const numbersButton = createCodeDisplayToggle("lineNumbers", CODE_LINE_NUMBERS_ICON_SVG);
    const wordWrapButton = createCodeDisplayToggle("wordWrap");
    header.append(numbersButton, el("span", { className: "codeLanguageLabel", textContent: label }));
    const btn = el("button", { type: "button", className: "codeCopyBtn iconBtn" });
    const copyLabel = i18n.copy || localization.defaults.copy;
    const copyCodeLabel = i18n.copyCodeTooltip || copyLabel;
    btn.innerHTML = COPY_ICON_SVG;
    btn.title = copyCodeLabel;
    btn.setAttribute("aria-label", copyCodeLabel);
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      vscode.postMessage({ type: "copy", text: codeText });
    });
    const actions = el("div", { className: "codeHeaderActions" });
    actions.append(wordWrapButton, btn);
    header.appendChild(actions);
    const highlightedPre = languageHint === undefined ? null : createHighlightedCodeBlockElement(codeText, languageHint);
    const pre = highlightedPre || fallbackPre || el("pre", { textContent: codeText });
    if (!highlightedPre) {
      registerPageSearchTextUnit(pre, codeText, "direct");
    }
    pre.classList.add("codeDisplayPre");
    wrap.append(header, pre);
    const display = { codeText, pre, terminal, highlighted: Boolean(highlightedPre), numbersButton, wordWrapButton };
    codeBlockDisplays.set(wrap, display);
    syncCodeBlockDisplay(wrap, display);
    return wrap;
  }

  function createCodeDisplayToggle(action, icon = "") {
    const key = action === "lineNumbers" ? "codeLineNumbers" : "codeWordWrap";
    const label = i18n[key] || localization.defaults[key];
    const button = el("button", { type: "button", className: "codeDisplayToggle iconBtn", title: label });
    button.setAttribute("aria-label", label);
    button.dataset.codeDisplayAction = action;
    button.dataset.pageSearchIgnore = "true";
    button.innerHTML = icon;
    return button;
  }

  function getCodeDisplayOption(display, action) {
    if (action === "lineNumbers") return display.lineNumbers ?? codeBlockLineNumbers;
    return display.wordWrap ?? (display.terminal ? terminalOutputWordWrap : codeBlockWordWrap);
  }

  function syncCodeBlockDisplay(wrap, display) {
    const numbers = getCodeDisplayOption(display, "lineNumbers");
    const wordWrap = getCodeDisplayOption(display, "wordWrap");
    let addedLines = false;
    if (numbers && !display.lineCount) {
      display.lineCount = display.highlighted ? display.pre.firstElementChild.childElementCount : addPlainCodeLines(display);
      addedLines = !display.highlighted;
      wrap.style.setProperty("--code-line-gutter", `calc(${String(display.lineCount).length}ch + 1.25em)`);
    }
    wrap.classList.toggle("codeBlock-lineNumbers", numbers);
    wrap.classList.toggle("codeBlock-wordWrap", wordWrap);
    display.numbersButton.setAttribute("aria-pressed", String(numbers));
    globalThis.CHVWordWrap.syncButton(display.wordWrapButton, wordWrap);
    return addedLines;
  }

  function addPlainCodeLines(display) {
    const code = el("code", { className: "codeDisplayPlain" });
    const parts = display.codeText.split(/(\r\n|\r|\n)/);
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      if (index % 2 === 0) code.appendChild(el("span", { className: "codeDisplayLine", textContent: part }));
      else code.appendChild(document.createTextNode(part));
    }
    display.pre.replaceChildren(code);
    return (parts.length + 1) / 2;
  }

  function applyChatDisplayOptions(options, updateExisting) {
    if (!options || typeof options !== "object" ||
        typeof options.middleClickMessageFolding !== "boolean" || typeof options.codeBlockLineNumbers !== "boolean" ||
        typeof options.codeBlockWordWrap !== "boolean" || typeof options.terminalOutputWordWrap !== "boolean") return;
    middleClickMessageFolding = options.middleClickMessageFolding;
    if (codeBlockLineNumbers === options.codeBlockLineNumbers && codeBlockWordWrap === options.codeBlockWordWrap &&
        terminalOutputWordWrap === options.terminalOutputWordWrap) return;
    const wrapDefaultChanged = codeBlockWordWrap !== options.codeBlockWordWrap;
    codeBlockLineNumbers = options.codeBlockLineNumbers;
    codeBlockWordWrap = options.codeBlockWordWrap;
    terminalOutputWordWrap = options.terminalOutputWordWrap;
    if (!updateExisting) return;
    let addedLines = false;
    for (const wrap of timelineEl.querySelectorAll(".codeBlock")) {
      const display = codeBlockDisplays.get(wrap);
      if (display && syncCodeBlockDisplay(wrap, display)) addedLines = true;
    }
    if (wrapDefaultChanged) {
      for (const hunk of timelineEl.querySelectorAll(".patchHunk[data-wrap-key]")) {
        if (patchHunkWrapOverrides.has(hunk.dataset.wrapKey)) continue;
        hunk.classList.toggle("patchHunk-wrapEnabled", codeBlockWordWrap);
        syncPatchWrapButton(hunk.querySelector(".patchHunkActionBtn-wrap"), codeBlockWordWrap);
      }
      schedulePatchLayoutSync();
    }
    updateAfterCodeDisplayChange(addedLines);
  }

  function handleCodeDisplayClick(event) {
    const button = event.target instanceof Element ? event.target.closest("button[data-code-display-action]") : null;
    const wrap = button?.closest(".codeBlock");
    const display = codeBlockDisplays.get(wrap);
    if (!display) return;
    const action = button.dataset.codeDisplayAction;
    if (action !== "lineNumbers" && action !== "wordWrap") return;
    event.stopPropagation();
    display[action] = !getCodeDisplayOption(display, action);
    updateAfterCodeDisplayChange(syncCodeBlockDisplay(wrap, display));
  }

  function updateAfterCodeDisplayChange(addedLines) {
    if (addedLines) bumpPageSearchContentRevisionAndQueueRefresh();
    updateTimeGuide({ afterPaint: true });
    scheduleStickyUserOverlayUpdate();
    scheduleRunningTurnFallbackUpdate();
  }

  function getCodeDisplayForNode(node) {
    const element = node instanceof Element ? node : node?.parentElement;
    if (!element?.closest(".codeDisplayPre")) return null;
    return codeBlockDisplays.get(element.closest(".codeBlock"));
  }

  function getHighlightedCodeOffset(display, sourceLines, node, offset) {
    if (node === display.pre) return offset === 0 ? 0 : display.codeText.length;
    const code = display.pre.firstElementChild;
    if (node === code) return sourceLines[offset]?.start ?? display.codeText.length;
    const element = node instanceof Element ? node : node.parentElement;
    const line = element?.closest(".line");
    if (!line || line.parentElement !== code) return null;
    const index = Array.prototype.indexOf.call(code.children, line);
    if (!sourceLines[index]) return null;
    const prefix = document.createRange();
    prefix.setStart(line, 0);
    prefix.setEnd(node, offset);
    return sourceLines[index].start + prefix.toString().length;
  }

  function handleCodeSelectionCopy(event) {
    if (event.defaultPrevented || !event.clipboardData) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
    const range = selection.getRangeAt(0);
    const display = getCodeDisplayForNode(range.startContainer);
    if (!display || getCodeDisplayForNode(range.endContainer) !== display) return;
    let text;
    if (display.highlighted) {
      const lines = getPageSearchCore()?.splitSourceLines(display.codeText);
      if (!lines) return;
      const start = getHighlightedCodeOffset(display, lines, range.startContainer, range.startOffset);
      const end = getHighlightedCodeOffset(display, lines, range.endContainer, range.endOffset);
      if (start === null || end === null || end < start) return;
      text = display.codeText.slice(start, end);
    } else {
      text = range.toString();
    }
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  }

  function splitFencedCode(text) {
    // Split only fenced code blocks. No HTML is generated here.
    const out = [];
    const s = String(text || "");
    let i = 0;
    while (i < s.length) {
      const start = s.indexOf("```", i);
      if (start < 0) {
        out.push({ type: "text", text: s.slice(i) });
        break;
      }
      if (start > i) out.push({ type: "text", text: s.slice(i, start) });
      const langLineEnd = s.indexOf("\n", start + 3);
      if (langLineEnd < 0) {
        out.push({ type: "text", text: s.slice(start) });
        break;
      }
      const lang = s.slice(start + 3, langLineEnd).trim();
      const end = s.indexOf("```", langLineEnd + 1);
      if (end < 0) {
        out.push({ type: "text", text: s.slice(start) });
        break;
      }
      const code = s.slice(langLineEnd + 1, end);
      out.push({ type: "code", lang, code });
      i = end + 3;
    }
    return out;
  }

  function getCodexQuestionReplies(item) {
    const replies = item && item.questionReplies;
    if (!Array.isArray(replies) || replies.length === 0 || replies.length > 32) return [];
    const validated = [];
    let totalLength = 0;
    for (const reply of replies) {
      if (!reply || typeof reply !== "object" || Array.isArray(reply)) return [];
      if (typeof reply.question !== "string" || !reply.question.trim() || reply.question.length > 16384) return [];
      if (typeof reply.answer !== "string" || reply.answer.length > 16384) return [];
      const options = reply.options === undefined ? [] : reply.options;
      if (!Array.isArray(options) || options.length > 64) return [];
      if (options.some((option) => typeof option !== "string" || !option.trim() || option.length > 16384)) return [];
      totalLength += reply.question.length + reply.answer.length + options.reduce((sum, option) => sum + option.length, 0);
      if (totalLength > 1310720) return [];
      const index = reply.selectedOptionIndex;
      // A selection is evidence-based, including at the Webview message boundary.
      const selectedOptionIndex = Number.isInteger(index) && index >= 0 && index < options.length &&
        options[index] === reply.answer && options.filter((option) => option === reply.answer).length === 1
        ? index : undefined;
      validated.push({ question: reply.question, answer: reply.answer, options, selectedOptionIndex });
    }
    return validated;
  }

  function renderCodexQuestionReplies(replies) {
    const group = el("div", { className: "questionReplies" });
    for (const reply of replies) {
      const card = el("section", { className: "questionReply" });
      const questionLabel = el("div", { className: "questionReplyLabel" });
      questionLabel.textContent = i18n.questionReplyQuestion || localization.defaults.questionReplyQuestion;
      card.appendChild(questionLabel);
      const question = el("div", { className: "questionReplyQuestion" });
      question.textContent = reply.question;
      card.appendChild(question);
      if (reply.options.length > 0) {
        const options = el("ul", { className: "questionReplyOptions" });
        for (const [index, text] of reply.options.entries()) {
          const selected = index === reply.selectedOptionIndex;
          const option = el("li", { className: selected ? "questionReplyOption questionReplyOption-selected" : "questionReplyOption" });
          const label = el("span", { className: "questionReplyOptionText" });
          label.textContent = text;
          option.appendChild(label);
          if (selected) {
            const badge = el("span", { className: "questionReplySelected" });
            badge.textContent = i18n.questionReplySelected || localization.defaults.questionReplySelected;
            option.appendChild(badge);
          }
          options.appendChild(option);
        }
        card.appendChild(options);
      }
      const answerLabel = el("div", { className: "questionReplyLabel" });
      answerLabel.textContent = i18n.questionReplyAnswer || localization.defaults.questionReplyAnswer;
      card.appendChild(answerLabel);
      const answer = el("div", { className: "questionReplyAnswer" });
      answer.textContent = reply.answer || i18n.questionReplyEmptyAnswer || localization.defaults["questionReplyEmptyAnswer"];
      card.appendChild(answer);
      group.appendChild(card);
    }
    return group;
  }

  function getMessageTextToRender(item, role) {
    if (item.codexAnswerRestricted === true) return i18n.codexAnswerRestricted;
    if (role === "user" && !showDetails) {
      if (typeof item.requestText === "string" && item.requestText.trim()) return item.requestText;
      return item.text || "";
    }
    return item.text || "";
  }

  function getMessageRole(item) {
    const role = item && typeof item.role === "string" ? item.role : "";
    if (role === "user" || role === "assistant" || role === "developer") return role;
    return "assistant";
  }

  function isClaudeCompactSummary(item) {
    return item?.type === "message" && item.role === "user" && item.isClaudeCompactSummary === true;
  }

  function canRenderMessage(item) {
    if (!item || item.type !== "message") return false;
    const role = getMessageRole(item);
    if (role !== "assistant" && !showDetails && item.isContext) return false;
    if (role === "developer" && !showDetails) return false;
    if (role === "user" && !showDetails) {
      const text = getMessageTextToRender(item, role);
      if (!text.trim() && getMessageAttachments(item).length === 0) return false;
    }
    return true;
  }

  function buildTimelineCardKey(item, itemIndex) {
    const type = item && typeof item.type === "string" && item.type.trim() ? item.type.trim() : "item";
    const safeIndex = Number.isInteger(itemIndex) && itemIndex >= 0 ? itemIndex : 0;
    if (type === "claudeProgress" && normalizeClaudeProgressId(item.progressId)) return `claude-progress:${item.progressId}`;
    if (type === "note" && normalizeClaudeTranscriptNoticeId(item.claudeNotice?.id)) return `claude-notice:${item.claudeNotice.id}`;
    if (type === "tool" && typeof item.advisor?.id === "string" && /^claude-advisor:[0-9]+:[0-9]+$/u.test(item.advisor.id)) return item.advisor.id;
    if (type === "antigravityProgress" && normalizeAntigravityProgressId(item.progressId)) return `antigravity-progress:${item.progressId}`;
    if (type === "claudeQueuedInput" && normalizeClaudeQueuedInputId(item.inputId)) return `claude-input:${item.inputId}`;
    if (type === "claudeVoiceCall" && normalizeClaudeVoiceCallId(item.voiceCallId)) return `claude-voice-call:${item.voiceCallId}`;
    if (type === "taskNotification" && typeof item.notificationId === "string" && /^ctn-[a-f0-9]{32}$/u.test(item.notificationId)) return `claude-notification:${item.notificationId}`;
    if (type === "message" && item && typeof item.messageIndex === "number") return `message:${item.messageIndex}`;
    if ((type === "crossSessionMessage" || type === "taskNotification") && item && typeof item.messageIndex === "number") {
      return `cross-session-message:${Math.max(0, Math.floor(item.messageIndex))}`;
    }
    if (type === "protocolContext" && item && typeof item.messageIndex === "number") {
      return `protocol-context:${Math.max(0, Math.floor(item.messageIndex))}`;
    }
    if (type === "usage") {
      const messageIndex =
        item && typeof item.messageIndex === "number" && Number.isFinite(item.messageIndex)
          ? Math.max(0, Math.floor(item.messageIndex))
          : 0;
      const timestampIso = normalizePatchGroupKeyPart(item && item.timestampIso);
      const usageSignature = stableStringHash(JSON.stringify((item && item.usage) || {}));
      if (messageIndex > 0) return `usage:${messageIndex}:${usageSignature}`;
      if (timestampIso) return `usage:time:${stableStringHash(timestampIso)}:${usageSignature}`;
    }
    if (type === "environment") {
      const timestampIso = normalizePatchGroupKeyPart(item && item.timestampIso);
      const envSignature = stableStringHash(
        JSON.stringify({
          cwd: item && item.cwd,
          branch: item && item.gitBranch,
          commit: item && item.gitCommit,
          dirty: item && item.gitDirty,
        }),
      );
      if (timestampIso) return `environment:time:${stableStringHash(timestampIso)}:${envSignature}`;
      return `environment:${envSignature}`;
    }
    if (type === "systemEvent") {
      const kind = normalizePatchGroupKeyPart(item && item.kind) || "event";
      const source = normalizePatchGroupKeyPart(item && item.source) || "source";
      const scope = normalizePatchGroupKeyPart(item && item.scope) || "scope";
      const timestampIso = normalizePatchGroupKeyPart(item && item.timestampIso);
      const outputSignature =
        kind === "terminalOutput" && item
          ? `:${item.messageIndex}:${stableStringHash(JSON.stringify([item.stdout, item.stderr, item.exitCode, item.truncated]))}`
          : kind === "localCommandOutput" && item && typeof item.output === "string"
          ? `:${stableStringHash(item.output)}`
          : "";
      if (timestampIso) return `systemEvent:${kind}:${source}:${scope}:${stableStringHash(timestampIso)}${outputSignature}`;
      return `systemEvent:${kind}:${source}:${scope}:${safeIndex}${outputSignature}`;
    }
    if (type === "patchGroup") return buildPatchGroupCardKey(item, safeIndex);
    if (type === "tool") {
      const callId = item && typeof item.callId === "string" && item.callId.trim() ? item.callId.trim() : "";
      if (callId) return `tool:${callId}`;
    }
    return `${type}:${safeIndex}`;
  }

  function buildPatchGroupCardKey(item, safeIndex) {
    const turnId = normalizePatchGroupKeyPart(item && item.turnId);
    if (turnId) return `patchGroup:turn:${stableStringHash(turnId)}`;

    const entrySignature = buildPatchGroupEntrySignature(item);
    const messageIndex =
      item && typeof item.messageIndex === "number" && Number.isFinite(item.messageIndex)
        ? Math.max(0, Math.floor(item.messageIndex))
        : 0;
    if (messageIndex > 0 && entrySignature) return `patchGroup:message:${messageIndex}:${entrySignature}`;
    if (entrySignature) return `patchGroup:entries:${entrySignature}`;

    const timestampIso = normalizePatchGroupKeyPart(item && item.timestampIso);
    if (timestampIso) return `patchGroup:time:${stableStringHash(timestampIso)}`;
    return `patchGroup:${safeIndex}`;
  }

  function buildPatchGroupEntrySignature(item) {
    const entries = item && Array.isArray(item.entries) ? item.entries : [];
    if (entries.length === 0) return "";
    const parts = entries
      .map((entry) =>
        [
          normalizePatchGroupKeyPart(entry && entry.callId),
          normalizePatchGroupKeyPart(entry && entry.path),
          normalizePatchGroupKeyPart(entry && entry.movePath),
          normalizePatchGroupKeyPart(entry && entry.displayPath),
          normalizePatchGroupKeyPart(entry && entry.moveDisplayPath),
          normalizePatchGroupKeyPart(entry && entry.changeType),
        ].join(">"),
      )
      .filter((part) => part.replace(/>/g, "").length > 0)
      .sort();
    return parts.length > 0 ? stableStringHash(parts.join("|")) : "";
  }

  function normalizePatchGroupKeyPart(value) {
    return typeof value === "string" ? value.trim().replace(/\\/g, "/") : "";
  }

  function stableStringHash(value) {
    const text = String(value || "");
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function applyTimelineCardWidthState(bubble, cardKey) {
    if (!(bubble instanceof HTMLElement)) return;
    const key = typeof cardKey === "string" ? cardKey : "";
    if (key) bubble.dataset.cardKey = key;
    bubble.classList.toggle("bubble-wide", key.length > 0 && (wideTimelineCardKeys.has(key) || allDiffPatchGroupKeys.has(key)));
  }

  function createTimelineCardWidthButton(cardKey, bubble) {
    const btn = el("button", { type: "button", className: "iconBtn cardWidthBtn" });
    const key = typeof cardKey === "string" ? cardKey : "";
    syncTimelineCardWidthButton(btn, key.length > 0 && wideTimelineCardKeys.has(key));
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!key) return;
      const expanded = !wideTimelineCardKeys.has(key);
      if (expanded) wideTimelineCardKeys.add(key);
      else wideTimelineCardKeys.delete(key);
      if (bubble instanceof HTMLElement) bubble.classList.toggle("bubble-wide", expanded);
      syncTimelineCardWidthButton(btn, expanded);
      schedulePatchLayoutSync();
      scheduleMermaidInlineOverflowUpdate();
    });
    return btn;
  }

  function syncTimelineCardWidthButton(button, expanded) {
    if (!(button instanceof HTMLButtonElement)) return;
    button.innerHTML = expanded ? CARD_RESTORE_ICON_SVG : CARD_EXPAND_ICON_SVG;
    const label = expanded
      ? getSafeUiText(i18n.restoreCardWidthTooltip, localization.defaults.restoreCardWidthTooltip)
      : getSafeUiText(i18n.expandCardWidthTooltip, localization.defaults.expandCardWidthTooltip);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", expanded ? "true" : "false");
  }

  function normalizeBookmarkKeys(values) {
    const out = new Set();
    if (!Array.isArray(values)) return out;
    for (const value of values) {
      const key = typeof value === "string" ? value.trim() : "";
      if (key) out.add(key);
    }
    return out;
  }

  function getItemBookmarkKey(item) {
    return item && typeof item.bookmarkKey === "string" ? item.bookmarkKey.trim() : "";
  }

  function isItemBookmarked(item) {
    const key = getItemBookmarkKey(item);
    return !!(key && bookmarkedKeys.has(key));
  }

  function applyBookmarkMetadata(element, item) {
    if (!(element instanceof HTMLElement)) return;
    if (!isBookmarkUiEnabled()) {
      delete element.dataset.bookmarked;
      delete element.dataset.bookmarkKey;
      element.classList.remove("bookmarked", "nativeBookmarked");
      return;
    }
    const key = getItemBookmarkKey(item);
    if (key) element.dataset.bookmarkKey = key;
    else delete element.dataset.bookmarkKey;
    const bookmarked = isItemBookmarked(item);
    element.dataset.bookmarked = bookmarked ? "true" : "false";
    if (item && item.type === "message") element.dataset.timeGuideRole = getMessageRole(item);
    else if (item?.type === "claudeQueuedInput") element.dataset.timeGuideRole = "user";
    else if (item?.type === "antigravityProgress" && item.kind === "queuedInput") element.dataset.timeGuideRole = "user";
    else delete element.dataset.timeGuideRole;
    element.classList.toggle("bookmarked", bookmarked);
    element.classList.toggle("nativeBookmarked", nativeBookmarkedKeys.has(key));
  }

  function appendBookmarkButton(container, item) {
    if (!(container instanceof HTMLElement)) return;
    if (!isBookmarkUiEnabled()) return;
    const key = getItemBookmarkKey(item);
    if (!key) return;
    container.appendChild(createBookmarkButton(key));
    syncNativeBookmarkMark(container, key);
  }

  function syncNativeBookmarkMark(container, key) {
    let mark = container.querySelector(".nativeBookmarkMark");
    if (!nativeBookmarkedKeys.has(key)) {
      mark?.remove();
      return;
    }
    if (!mark) {
      // This is an accessible status indicator, never a bookmark toggle button.
      mark = el("span", { className: "nativeBookmarkMark", role: "img", tabIndex: 0 });
      mark.innerHTML = BOOKMARK_ICON_SVG;
      const localButton = container.querySelector(".bookmarkBtn");
      if (localButton) localButton.insertAdjacentElement("afterend", mark);
      else container.appendChild(mark);
    }
    const label = getSafeUiText(i18n.nativeBookmarkTooltip, localization.defaults.nativeBookmarkTooltip);
    mark.title = label;
    mark.setAttribute("aria-label", label);
  }

  function createBookmarkButton(bookmarkKey) {
    const btn = el("button", { type: "button", className: "iconBtn bookmarkBtn" });
    btn.dataset.bookmarkKey = bookmarkKey;
    btn.innerHTML = BOOKMARK_ICON_SVG;
    syncBookmarkButton(btn, bookmarkedKeys.has(bookmarkKey));
    return btn;
  }

  function syncBookmarkButton(button, bookmarked) {
    if (!(button instanceof HTMLButtonElement)) return;
    const on = bookmarked === true;
    const label = on
      ? getSafeUiText(i18n.bookmarkRemoveTooltip, localization.defaults.bookmarkRemoveTooltip)
      : getSafeUiText(i18n.bookmarkAddTooltip, localization.defaults.bookmarkAddTooltip);
    button.classList.toggle("bookmarkBtn-on", on);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function applyBookmarkStateToDom() {
    if (!isBookmarkUiEnabled()) return;
    for (const button of document.querySelectorAll(".bookmarkBtn[data-bookmark-key]")) {
      if (!(button instanceof HTMLButtonElement)) continue;
      syncBookmarkButton(button, bookmarkedKeys.has(button.dataset.bookmarkKey || ""));
      if (button.parentElement) syncNativeBookmarkMark(button.parentElement, button.dataset.bookmarkKey || "");
    }
    for (const element of document.querySelectorAll("[data-bookmark-key]")) {
      if (!(element instanceof HTMLElement)) continue;
      const bookmarked = bookmarkedKeys.has(element.dataset.bookmarkKey || "");
      element.dataset.bookmarked = bookmarked ? "true" : "false";
      element.classList.toggle("bookmarked", bookmarked);
      element.classList.toggle("nativeBookmarked", nativeBookmarkedKeys.has(element.dataset.bookmarkKey || ""));
    }
  }

  function toggleBookmarkKeyLocally(key) {
    if (!key) return;
    if (bookmarkedKeys.has(key)) bookmarkedKeys.delete(key);
    else bookmarkedKeys.add(key);
    applyBookmarkStateToDom();
    updateTimeGuide({ afterPaint: true, rebuildItems: true });
  }

  function isBookmarkUiEnabled() {
    return timeGuideEnabled === true;
  }

  function buildMessageNavMap(items) {
    const navMap = new Map();
    const messagesByRole = { user: [], assistant: [] };
    for (const item of items) {
      if (!canRenderMessage(item)) continue;
      const role = getMessageRole(item);
      if (role !== "user" && role !== "assistant") continue;
      if (typeof item.messageIndex !== "number") continue;
      messagesByRole[role].push(item);
    }

    for (const role of ["user", "assistant"]) {
      const messages = messagesByRole[role];
      let prevIndex = null;
      for (const item of messages) {
        navMap.set(item.messageIndex, { showNav: true, role, prevIndex, nextIndex: null });
        if (!isClaudeCompactSummary(item)) prevIndex = item.messageIndex;
      }
      let nextIndex = null;
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const item = messages[i];
        navMap.get(item.messageIndex).nextIndex = nextIndex;
        if (!isClaudeCompactSummary(item)) nextIndex = item.messageIndex;
      }
    }
    return navMap;
  }

  function buildPatchGroupNavMap(items) {
    const navMap = new Map();
    const patchIndexes = [];
    for (const [itemIndex, item] of items.entries()) {
      if (!item || typeof item !== "object") continue;
      if (item.type !== "patchGroup") continue;
      patchIndexes.push(itemIndex);
      navMap.set(itemIndex, { prevIndex: null, nextIndex: null });
    }

    for (let i = 0; i < patchIndexes.length; i += 1) {
      const itemIndex = patchIndexes[i];
      navMap.set(itemIndex, {
        prevIndex: i > 0 ? patchIndexes[i - 1] : null,
        nextIndex: i + 1 < patchIndexes.length ? patchIndexes[i + 1] : null,
      });
    }
    return navMap;
  }

  function createMessageNavButton(direction, role, targetIndex) {
    const btn = el("button", { type: "button", className: "iconBtn navBtn" });
    const label = getMessageNavLabel(direction, role);
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.innerHTML = direction === "prev" ? NAV_UP_ICON_SVG : NAV_DOWN_ICON_SVG;
    if (typeof targetIndex !== "number") {
      btn.disabled = true;
      return btn;
    }
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      jumpToMessage(targetIndex);
    });
    return btn;
  }

  function createPatchGroupNavButton(direction, targetIndex) {
    const btn = el("button", { type: "button", className: "iconBtn navBtn" });
    const label =
      direction === "prev"
        ? getSafeUiText(i18n.jumpPrevDiff, localization.defaults.jumpPrevDiff)
        : getSafeUiText(i18n.jumpNextDiff, localization.defaults.jumpNextDiff);
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.innerHTML = direction === "prev" ? NAV_UP_ICON_SVG : NAV_DOWN_ICON_SVG;
    if (typeof targetIndex !== "number") {
      btn.disabled = true;
      return btn;
    }
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      jumpToPatchGroup(targetIndex);
    });
    return btn;
  }

  function getMessageNavLabel(direction, role) {
    if (role === "user") {
      return direction === "prev"
        ? i18n.jumpPrevUser || localization.defaults.jumpPrevUser
        : i18n.jumpNextUser || localization.defaults.jumpNextUser;
    }
    return direction === "prev"
      ? i18n.jumpPrevAssistant || localization.defaults.jumpPrevAssistant
      : i18n.jumpNextAssistant || localization.defaults.jumpNextAssistant;
  }

  function jumpToMessage(messageIndex) {
    selectedMessageIndex = messageIndex;
    expandMessageForReveal(messageIndex);
    expandCrossSessionMessageForReveal(messageIndex);
    const voice = model?.items?.find(item => item.type === "claudeVoiceCall" && item.messageIndex === messageIndex);
    if (voice && normalizeClaudeVoiceCallId(voice.voiceCallId)) expandedClaudeVoiceCallIds.add(voice.voiceCallId);
    ensureTurnExpandedForReveal(getTurnIdForMessageIndex(messageIndex), { render: false });
    render();
    const elTarget = document.getElementById(`msg-${messageIndex}`);
    if (!elTarget) return;
    if (isUserMessageIndex(messageIndex)) suppressStickyUserUntilUserScroll();
    elTarget.classList.add("highlight");
    elTarget.scrollIntoView({ block: "center" });
  }

  function jumpToPatchGroup(itemIndex) {
    clearHighlights();
    if (ensureTurnExpandedForReveal(getTurnIdForItemIndex(itemIndex), { render: true })) {
      requestAnimationFrame(() => jumpToPatchGroup(itemIndex));
      return;
    }
    const elTarget = document.getElementById(`patch-group-${itemIndex}`);
    if (!elTarget) return;
    openAntigravityEditRecords(elTarget);
    elTarget.classList.add("highlight");
    elTarget.scrollIntoView({ block: "center" });
    setTimeout(() => {
      elTarget.classList.remove("highlight");
    }, 1800);
  }

  function revealPatchTarget(target, onRestored) {
    followNavigationRevision += 1;
    const finish = () => {
      if (typeof onRestored === "function") onRestored();
    };
    if (!target) {
      finish();
      return;
    }
    ensureTurnExpandedForReveal(getTurnIdForPatchRevealTarget(target), { render: false });
    if (typeof target.entryId === "string" && target.entryId.trim()) expandedPatchEntries.add(target.entryId.trim());
    const patch = findPatchTargetElement(target);
    if (patch && patch.entry) {
      const details = patch.entry.closest("details.patchEntry");
      if (details) {
        details.open = true;
        const entryId = getPatchEntryIdFromDetails(details);
        if (entryId) expandedPatchEntries.add(entryId);
      }
    }

    render();
    const nextPatch = findPatchTargetElement(target);
    const elTarget = nextPatch && (nextPatch.entry || nextPatch.group);
    openAntigravityEditRecords(elTarget);
    if (!elTarget) {
      if (typeof target.messageIndex === "number") revealMessage(target.messageIndex, finish);
      else finish();
      return;
    }
    clearHighlights();
    elTarget.classList.add("highlight");
    elTarget.scrollIntoView({ block: "center" });
    finish();
    setTimeout(() => {
      elTarget.classList.remove("highlight");
    }, 2000);
  }

  function findPatchTargetElement(target) {
    const groups = Array.from(document.querySelectorAll(".patchGroupCard"));
    const wantedEntryId = typeof target.entryId === "string" ? target.entryId : "";
    const wantedPaths = [target.filePath, target.movePath].filter((value) => typeof value === "string" && value.trim());
    let best = null;
    let messageFallback = null;
    for (const group of groups) {
      const groupIndex = Number(group.dataset.patchGroupIndex);
      const item = Number.isFinite(groupIndex) && model && Array.isArray(model.items) ? model.items[groupIndex] : null;
      const messageMatches =
        typeof target.messageIndex === "number" && item && item.messageIndex === target.messageIndex;
      const timestampScore = scoreRevealTimestamp(target.timestampIso, item && item.timestampIso);
      const entries = Array.from(group.querySelectorAll("details.patchEntry"));
      for (const entry of entries) {
        const entryId = getPatchEntryIdFromDetails(entry);
        const idMatches = !!wantedEntryId && entryId === wantedEntryId;
        const pathEl = entry.querySelector(".patchEntryPath");
        const title = pathEl ? pathEl.textContent || "" : "";
        const pathMatches = wantedPaths.some((pathValue) => pathMatchesRevealTarget(title, pathValue));
        if (!idMatches && !pathMatches) continue;
        const score = (idMatches ? 1000 : 0) + (pathMatches ? 100 : 0) + timestampScore + (messageMatches ? 40 : 0);
        if (!best || score > best.score) best = { group, entry, score };
      }
      if (messageMatches && !messageFallback) messageFallback = { group, entry: null, score: 1 };
    }
    return best || messageFallback;
  }

  function getPatchEntryIdFromDetails(details) {
    if (!(details instanceof HTMLElement)) return "";
    const entries = model && Array.isArray(model.items) ? model.items : [];
    const group = details.closest(".patchGroupCard");
    const groupIndex = group ? Number(group.dataset.patchGroupIndex) : -1;
    const item = Number.isFinite(groupIndex) ? entries[groupIndex] : null;
    if (!item || !Array.isArray(item.entries)) return "";
    const all = Array.from(group.querySelectorAll("details.patchEntry"));
    const index = all.indexOf(details);
    const entry = index >= 0 ? item.entries[index] : null;
    return entry && typeof entry.id === "string" ? entry.id : "";
  }

  function pathMatchesRevealTarget(displayText, rawPath) {
    const left = normalizeRevealPath(displayText);
    const right = normalizeRevealPath(rawPath);
    if (!left || !right) return false;
    return left === right || left.includes(right) || left.endsWith(`/${right}`) || right.endsWith(`/${left}`);
  }

  function scoreRevealTimestamp(targetIso, itemIso) {
    const targetMs = parseRevealTimestampMs(targetIso);
    const itemMs = parseRevealTimestampMs(itemIso);
    if (targetMs === null || itemMs === null) return 0;
    const delta = Math.abs(targetMs - itemMs);
    if (delta <= 1000) return 80;
    if (delta <= 60 * 1000) return 60;
    if (delta <= 5 * 60 * 1000) return 35;
    if (delta <= 60 * 60 * 1000) return 10;
    return 0;
  }

  function parseRevealTimestampMs(value) {
    if (typeof value !== "string" || !value.trim()) return null;
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }

  function normalizeRevealPath(value) {
    return String(value || "")
      .replace(/→/g, " ")
      .replace(/\\/g, "/")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function revealMessage(messageIndex, onRestored, searchSeed) {
    followNavigationRevision += 1;
    const finish = () => {
      if (typeof onRestored === "function") onRestored();
    };
    if (!Number.isSafeInteger(messageIndex) || messageIndex < 1) {
      finish();
      return;
    }
    // Explicit navigation must reveal messages hidden by the details filter.
    const revealRequiresDetails = !showDetails && Array.isArray(model?.items) && model.items.some(
      (item) => item.type === "message" && item.messageIndex === messageIndex && !canRenderMessage(item),
    );
    if (revealRequiresDetails) {
      withPageSearchContentMutation(() => {
        showDetails = true;
        return true;
      });
      selectedMessageIndex = messageIndex;
      syncPageSearchRoleFilters({ reset: false });
      updateToolbar();
    }
    ensureTurnExpandedForReveal(getTurnIdForMessageIndex(messageIndex), { render: false });
    if (!searchSeed) expandMessageForReveal(messageIndex);
    expandCrossSessionMessageForReveal(messageIndex);
    // The new seed refreshes search after this reveal. Check the body without the previous query's marks.
    render({ refreshPageSearch: !searchSeed });
    const elTarget = document.getElementById(`msg-${messageIndex}`);
    if (!elTarget) {
      finish();
      return;
    }
    const body = searchSeed ? messageFolds.get(elTarget)?.body : null;
    if (body?.classList.contains("messageBody-collapsed") && !hasReadableMessageSearchMatch(body, searchSeed)) {
      applyMessageFold(elTarget, true, { revealSearchMatch: true });
    }
    elTarget.classList.add("highlight");
    if (isUserMessageIndex(messageIndex)) suppressStickyUserUntilUserScroll();
    elTarget.scrollIntoView({ block: "center" });
    if (revealRequiresDetails) {
      if (!detailsLoaded) {
        // Keep the revealed card in place when the existing full-details reload completes.
        const anchor = captureTimelineScrollAnchorFromElement(elTarget);
        pendingDetailScrollAnchor = anchor ? { ...anchor, targetShowDetails: true } : null;
      }
      persistRestoreState();
      requestFullDetailsIfNeeded({ restoreByCard: true });
    }
    finish();
    setTimeout(() => {
      elTarget.classList.remove("highlight");
    }, 1800);
  }

  function restoreHighlight(messageIndex) {
    // After re-render, restore the highlight for the selected bubble (scroll is restored separately).
    clearHighlights();
    const elTarget = document.getElementById(`msg-${messageIndex}`);
    if (!elTarget) return;
    elTarget.classList.add("highlight");
  }

  function applyPageSearchSeed(seed) {
    if (!(pageSearchBarEl instanceof HTMLElement) || !(pageSearchInputEl instanceof HTMLInputElement)) return;
    pendingPageSearchSeed = null;
    applyPageSearchPanelWidth();
    pageSearchBarEl.hidden = false;
    document.body.classList.add("pageSearchOpen");
    updateToolbarCompactMode();
    applyPageSearchSeedCore(seed, { fallbackToNearest: false });
    suppressNextPageSearchFocusSuggestions = true;
    pageSearchInputEl.focus();
    pageSearchInputEl.select();
  }

  function applyPendingPageSearchSeedOnOpen() {
    if (!(pageSearchInputEl instanceof HTMLInputElement)) return false;
    const seed = pendingPageSearchSeed;
    if (!seed) return false;
    pendingPageSearchSeed = null;
    return applyPageSearchSeedCore(seed, { fallbackToNearest: true });
  }

  function applyPageSearchSeedCore(seed, options = {}) {
    pageSearchInputEl.value = seed.queryInput;
    pageSearchCaseSensitive = seed.caseSensitive === true;
    pageSearchSuppressedTemporaryAttachmentDetailKeys = new Set();
    hidePageSearchSuggestions();
    refreshPageSearchResults({
      preserveIndex: false,
      reveal: false,
      expandThinking: true,
      fallbackToNearest: options.fallbackToNearest === true,
      ...(seed.preferredProgressId ? { preferredProgressId: seed.preferredProgressId } : {}),
      ...(seed.preferredInputId ? { preferredInputId: seed.preferredInputId } : {}),
      ...(typeof seed.preferredMessageIndex === "number"
        ? { preferredMessageIndex: seed.preferredMessageIndex }
        : {}),
    });
    commitCurrentPageSearchQuery();
    return true;
  }

  function findNearestPageSearchResultToScrollPosition() {
    if (!Array.isArray(pageSearchResults) || pageSearchResults.length === 0) return -1;
    const root = getScrollRoot();
    const rootRect = root instanceof HTMLElement ? root.getBoundingClientRect() : { top: 0 };
    const targetTop = Number.isFinite(rootRect.top) ? rootRect.top : 0;
    let bestIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pageSearchResults.length; i += 1) {
      const target = getPageSearchResultTargetElement(pageSearchResults[i]);
      if (!(target instanceof HTMLElement)) continue;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) continue;
      const distance = Math.abs(rect.top - targetTop);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    return bestIndex;
  }

  function restoreScroll(scrollY, onRestored) {
    // Restore scroll after DOM updates (wait 2 frames so layout is settled).
    const y = Math.max(0, Math.floor(Number(scrollY) || 0));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        getScrollRoot().scrollTo(0, y);
        if (typeof onRestored === "function") onRestored();
      });
    });
  }

  function normalizePendingQuestion(value) {
    const revision = sessionInfoSnapshot?.revision;
    const now = Date.now();
    if (!value || typeof value !== "object" || !revision || revision <= invalidatedQuestionRevision || rolloutNoticeToken ||
        model?.compressed === true || model?.sessionLocation?.archiveState === "archived") return null;
    const cards = value.cards ?? [];
    const live = value.live;
    const questions = live?.questions ?? [];
    const validExpiry = (expiry) => Number.isSafeInteger(expiry) && expiry > 0 && expiry - now <= 30 * 60 * 1000;
    if (!Array.isArray(cards) || cards.length > 32 || !Array.isArray(questions) || questions.length > 32 ||
        (live !== undefined && (!live || !questions.length || !validExpiry(live.expiresAtMs))) ||
        cards.length && model?.meta?.historySource !== "codex") return null;
    const indices = new Set();
    for (const card of cards) {
      if (!card || !Number.isSafeInteger(card.messageIndex) || card.messageIndex < 1 || indices.has(card.messageIndex) ||
          !Number.isSafeInteger(card.remaining) || !Number.isSafeInteger(card.total) ||
          card.remaining < 1 || card.remaining > card.total || card.total > 32 || !validExpiry(card.expiresAtMs)) return null;
      indices.add(card.messageIndex);
    }
    let length = 0;
    for (const entry of questions) {
      const options = entry?.options ?? [];
      if (!Array.isArray(options) || options.length > 64) return null;
      for (const text of [entry?.title, ...options]) {
        if (typeof text !== "string" || !text.trim() || text.length > 16384) return null;
        length += text.length;
        if (length > 262144) return null;
      }
    }
    const freshCards = cards.filter(card => card.expiresAtMs > now);
    const freshLive = live?.expiresAtMs > now ? live : undefined;
    return freshCards.length || freshLive ? { cards: freshCards, live: freshLive } : null;
  }

  function invalidateQuestion() {
    invalidatedQuestionRevision = lastQuestionRevision;
    pendingQuestion = null;
    stopQuestionExpiryTimer();
    renderQuestionPresentation();
  }

  function stopQuestionExpiryTimer() {
    clearTimeout(questionExpiryTimer);
    questionExpiryTimer = undefined;
  }

  function scheduleQuestionExpiry() {
    stopQuestionExpiryTimer();
    if (!pendingQuestion) return;
    const now = Date.now();
    const cards = pendingQuestion.cards.filter(card => card.expiresAtMs > now);
    const live = pendingQuestion.live?.expiresAtMs > now ? pendingQuestion.live : undefined;
    if (!cards.length && !live) return invalidateQuestion();
    if (cards.length !== pendingQuestion.cards.length || live !== pendingQuestion.live) {
      pendingQuestion = { cards, live };
      renderQuestionPresentation();
    }
    if (document.visibilityState === "visible") {
      const nextExpiry = Math.min(...cards.map(card => card.expiresAtMs), live?.expiresAtMs ?? Infinity);
      questionExpiryTimer = setTimeout(scheduleQuestionExpiry, Math.max(1, nextExpiry - Date.now()));
    }
  }

  function renderQuestionPresentation() {
    document.getElementById("activeQuestionCard")?.remove();
    for (const bubble of timelineEl.querySelectorAll(".questionIsWaiting")) {
      bubble.classList.remove("questionIsWaiting");
      bubble.querySelector(".questionStatusLabel")?.remove();
    }
    if (!pendingQuestion) return;
    const now = Date.now();
    const waiting = getSafeUiText(i18n.questionWaiting, localization.defaults.questionWaiting);
    for (const { messageIndex, remaining, total, expiresAtMs } of pendingQuestion.cards) {
      if (expiresAtMs <= now) continue;
      const bubble = document.getElementById(`msg-${messageIndex}`);
      if (!bubble?.matches(".bubble.assistant") || !timelineEl.contains(bubble)) continue;
      const tags = bubble.querySelector(":scope > .metaLine > .metaTags");
      if (!tags) continue;
      bubble.classList.add("questionIsWaiting");
      const label = total === 1 ? waiting : `${waiting} (${remaining}/${total})`;
      const status = el("span", { className: "questionStatusLabel", textContent: label });
      status.dataset.pageSearchIgnore = "true";
      tags.appendChild(status);
    }
    if (!pendingQuestion.live || pendingQuestion.live.expiresAtMs <= now) return;
    const card = el("section", { id: "activeQuestionCard", className: "bubble assistant questionIsWaiting" });
    card.dataset.pageSearchIgnore = "true";
    card.setAttribute("aria-label", waiting);
    card.appendChild(el("div", { className: "questionStatusLabel", textContent: waiting }));
    for (const question of pendingQuestion.live.questions) {
      const body = el("div", { className: "messageBody" });
      body.appendChild(el("div", { className: "textBlock", textContent: question.title }));
      if (question.options?.length) {
        const choices = el("ul");
        for (const option of question.options) choices.appendChild(el("li", { textContent: option }));
        body.appendChild(choices);
      }
      card.appendChild(body);
    }
    if (timelineEl.contains(runningTurnAnchorEl)) {
      runningTurnAnchorEl.before(card);
      return;
    }
    const turnId = normalizeTurnId(model?.activeTurnId);
    const turns = turnId ? timelineEl.querySelectorAll(`:scope > .turnBlock[data-turn-id="${cssEscape(turnId)}"]`) : [];
    const turn = turns[turns.length - 1] ?? timelineEl;
    const end = turn.querySelector(":scope > .turnEndMarker:last-child");
    if (end) end.before(card);
    else turn.appendChild(card);
  }

  function restoreScrollToBottom(onRestored) {
    // Follow the latest content card after DOM updates finish.
    const revision = sessionInfoSnapshot?.revision;
    const navigation = followNavigationRevision;
    const mode = autoRefreshMode;
    const isCurrent = () => sessionInfoSnapshot?.revision === revision && followNavigationRevision === navigation &&
      autoRefreshMode === mode && !isPageSearchOpen();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!isCurrent()) return;
        scrollToLatestFollowTarget();
        requestAnimationFrame(() => {
          if (!isCurrent()) return;
          scrollToLatestFollowTarget();
          requestAnimationFrame(() => {
            if (!isCurrent()) return;
            persistCurrentChatOpenPosition({ immediate: true });
            if (typeof onRestored === "function") onRestored();
          });
        });
      });
    });
  }

  function restoreScrollToLatestBoundary(onRestored) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target = getTimelineBoundaryCard("bottom");
        if (target) {
          scrollElementIntoRootView(target, { behavior: "auto", block: "end", endInset: getTimelineEndScrollInset(target) });
        } else {
          const root = getScrollRoot();
          root.scrollTo(0, root.scrollHeight);
        }
        requestAnimationFrame(() => {
          persistCurrentChatOpenPosition({ immediate: true });
          if (typeof onRestored === "function") onRestored();
        });
      });
    });
  }

  function scrollToLatestFollowTarget() {
    const behavior = "auto";
    const target = getTimelineFollowLatestCard();
    const question = document.getElementById("activeQuestionCard");
    if (isRenderedTimelineVisualTarget(question)) {
      updateStickyUserOverlay();
      const root = getScrollRoot();
      const source = model?.meta?.historySource;
      const canUseRunningRow = (source === "claude" || source === "antigravity") &&
        isRenderedTimelineVisualTarget(runningTurnAnchorEl) && question.nextElementSibling === runningTurnAnchorEl;
      const end = canUseRunningRow ? runningTurnAnchorEl : question;
      const stickyInset = stickyUserOverlayEl?.hidden === false
        ? Math.max(0, stickyUserOverlayEl.getBoundingClientRect().bottom - root.getBoundingClientRect().top) : 0;
      const startInset = stickyInset + getTimelineStartScrollInset(question);
      const endInset = getTimelineEndScrollInset(end);
      if (end.getBoundingClientRect().bottom - question.getBoundingClientRect().top + startInset + endInset <= root.clientHeight) {
        scrollElementIntoRootView(end, { behavior, block: "end", endInset });
      } else {
        scrollElementIntoRootView(question, { behavior, block: "start", startInset });
      }
    } else if (target) {
      scrollElementIntoRootView(target, { behavior, block: "end", endInset: getTimelineEndScrollInset(target) });
    } else {
      const root = getScrollRoot();
      root.scrollTo({ top: root.scrollHeight, behavior });
    }
  }

  function getTimelineBoundaryCard(direction) {
    const cards = getRenderedTimelineVisualTargets();
    if (direction !== "bottom") return cards[0] ?? null;
    const last = cards.at(-1);
    const question = document.getElementById("activeQuestionCard");
    if (isRenderedTimelineVisualTarget(question) && timelineEl?.contains(question) &&
        (!last || (last.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING))) {
      return question;
    }
    return last ?? null;
  }

  function getTimelineFollowLatestCard() {
    const targets = getRenderedTimelineVisualTargets();
    if (targets.length === 0) return null;

    const preferredTurnId = normalizeTurnId(model && (model.liveRunningTurnId || model.latestTurnId));
    if (preferredTurnId) {
      const turnTargets = targets.filter((target) => target instanceof HTMLElement && target.dataset.turnId === preferredTurnId);
      const runningTurnTarget = getRunningTurnVisualTarget(turnTargets);
      if (runningTurnTarget) return runningTurnTarget;
      const completedTurnTarget = getCompletedTurnEndVisualTarget(turnTargets);
      if (completedTurnTarget) return completedTurnTarget;
      const turnTarget = getLatestTurnVisualTarget(turnTargets);
      if (turnTarget) return turnTarget;
    }

    return getLatestTurnVisualTarget(targets);
  }

  function getRunningTurnVisualTarget(targets) {
    const liveTurnId = normalizeTurnId(model && model.liveRunningTurnId);
    if (!liveTurnId || !Array.isArray(targets)) return null;
    for (let i = targets.length - 1; i >= 0; i -= 1) {
      const target = targets[i];
      if (
        target instanceof HTMLElement &&
        target.dataset.turnId === liveTurnId &&
        target.classList.contains("runningTurnAnchorRow")
      ) {
        return target;
      }
    }
    return null;
  }

  function getCompletedTurnEndVisualTarget(targets) {
    if (!isTurnTimelineEnabled() || !Array.isArray(targets)) return null;
    for (let i = targets.length - 1; i >= 0; i -= 1) {
      const target = targets[i];
      if (
        target instanceof HTMLElement &&
        target.dataset.turnBoundary === "end" &&
        target.classList.contains("turnEndMarker") &&
        target.classList.contains("turnMarker-completed")
      ) {
        return target;
      }
    }
    return null;
  }

  function getLatestTurnVisualTarget(targets) {
    if (!Array.isArray(targets) || targets.length === 0) return null;
    const rows = targets.filter((target) => target instanceof HTMLElement && target.classList.contains("row"));
    const latestRow = getLatestMeaningfulTimelineCard(rows);
    if (latestRow) return latestRow;

    for (let i = targets.length - 1; i >= 0; i -= 1) {
      const target = targets[i];
      if (target instanceof HTMLElement && target.classList.contains("runningTurnAnchorRow")) return target;
    }
    for (let i = targets.length - 1; i >= 0; i -= 1) {
      const target = targets[i];
      if (
        target instanceof HTMLElement &&
        (target.classList.contains("turnEndMarker") || target.classList.contains("turnCollapsedSummaryMarker"))
      ) {
        return target;
      }
    }
    return targets[targets.length - 1];
  }

  function getLatestMeaningfulTimelineCard(cards) {
    if (!Array.isArray(cards) || cards.length === 0) return null;
    const last = cards[cards.length - 1];
    if (!(last instanceof HTMLElement)) return null;
    if (last.dataset.itemType !== "patchGroup" && last.dataset.itemType !== "environment") return last;

    for (let i = cards.length - 2; i >= 0; i -= 1) {
      const candidate = cards[i];
      if (
        candidate instanceof HTMLElement &&
        candidate.dataset.itemType !== "patchGroup" &&
        candidate.dataset.itemType !== "environment"
      ) {
        return candidate;
      }
    }
    for (let i = cards.length - 1; i >= 0; i -= 1) {
      const candidate = cards[i];
      if (candidate instanceof HTMLElement && candidate.dataset.itemType !== "environment") return candidate;
    }
    return null;
  }

  function getTimelineEndScrollInset(target) {
    if (!(target instanceof HTMLElement)) return 0;
    return target.classList.contains("runningTurnAnchorRow") ||
      target.classList.contains("turnEndMarker") ||
      target.classList.contains("turnCollapsedSummaryMarker")
      ? 12
      : 10;
  }

  function getTimelineStartScrollInset(target) {
    return target instanceof HTMLElement ? 10 : 0;
  }

  function normalizeScrollInset(value) {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? Math.max(0, Math.floor(numberValue)) : 0;
  }

  function scrollElementIntoRootView(element, options = {}) {
    if (!(element instanceof HTMLElement)) return;
    const root = getScrollRoot();
    const behavior = options.behavior === "smooth" ? "smooth" : "auto";
    const block = options.block === "end" ? "end" : "start";
    const endInset = block === "end" ? normalizeScrollInset(options.endInset) : 0;
    const startInset = block === "start" ? normalizeScrollInset(options.startInset) : 0;

    if (!(root instanceof HTMLElement)) {
      element.scrollIntoView({ behavior, block, inline: "nearest" });
      return;
    }

    const rootRect = root.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    const nextTop =
      block === "end"
        ? root.scrollTop + elementRect.bottom - rootRect.bottom + endInset
        : root.scrollTop + elementRect.top - rootRect.top - startInset;
    root.scrollTo({ top: Math.max(0, Math.floor(nextTop)), behavior });
  }

  function restoreSavedChatOpenPosition(fsPath, hostMessageIndex, onRestored) {
    const finish = () => {
      if (typeof onRestored === "function") onRestored();
    };
    if (chatOpenPosition !== "lastMessage") {
      debugChatOpenPosition("restoreSkip", { reason: "mode", mode: chatOpenPosition });
      finish();
      return null;
    }
    const key = typeof fsPath === "string" ? fsPath : "";
    if (!key) {
      debugChatOpenPosition("restoreSkip", { reason: "noPath" });
      finish();
      return null;
    }
    const positions =
      webviewState && webviewState.chatOpenPositions && typeof webviewState.chatOpenPositions === "object"
        ? webviewState.chatOpenPositions
        : null;
    const saved = positions && positions[key] && typeof positions[key] === "object" ? positions[key] : null;
    const messageIndex =
      typeof hostMessageIndex === "number"
        ? hostMessageIndex
        : typeof saved?.messageIndex === "number"
          ? saved.messageIndex
          : null;
    if (typeof messageIndex !== "number") {
      debugChatOpenPosition("restoreSkip", {
        reason: "noSavedIndex",
        session: getDebugSessionName(key),
        hostIndex: hostMessageIndex,
      });
      restoreScroll(0, finish);
      return null;
    }
    if (messageIndex <= 0 || isFirstRenderedMessageIndex(messageIndex)) {
      debugChatOpenPosition("restoreTop", {
        reason: messageIndex <= 0 ? "firstMessage" : "firstRenderedMessage",
        session: getDebugSessionName(key),
        index: messageIndex,
        hostIndex: hostMessageIndex,
      });
      restoreScroll(0, finish);
      return null;
    }
    let elTarget = document.getElementById(`msg-${messageIndex}`);
    let targetMessageIndex = messageIndex;
    if (!elTarget) {
      elTarget = findPreviousRenderedMessageElement(messageIndex);
      targetMessageIndex = readMessageAnchorIndex(elTarget);
    }
    if (!elTarget || typeof targetMessageIndex !== "number") {
      debugChatOpenPosition("restoreTop", {
        reason: "noPreviousMessage",
        session: getDebugSessionName(key),
        index: messageIndex,
        hostIndex: hostMessageIndex,
      });
      restoreScroll(0, finish);
      return null;
    }
    if (targetMessageIndex !== messageIndex && isFirstRenderedMessageIndex(targetMessageIndex)) {
      debugChatOpenPosition("restoreTop", {
        reason: "firstRenderedFallback",
        session: getDebugSessionName(key),
        index: messageIndex,
        fallbackIndex: targetMessageIndex,
        hostIndex: hostMessageIndex,
      });
      restoreScroll(0, finish);
      return null;
    }
    debugChatOpenPosition("restoreApply", {
      session: getDebugSessionName(key),
      index: targetMessageIndex,
      requestedIndex: targetMessageIndex === messageIndex ? undefined : messageIndex,
      hostIndex: hostMessageIndex,
      scrollTop: getScrollTop(),
    });
    if (isUserMessageIndex(targetMessageIndex)) suppressStickyUserUntilUserScroll();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        elTarget.scrollIntoView({ block: "start" });
        debugChatOpenPosition("restoreDone", {
          session: getDebugSessionName(key),
          index: targetMessageIndex,
          scrollTop: getScrollTop(),
        });
        showToast(i18n.restoredLastPosition || localization.defaults.restoredLastPosition, { key: "restoredLastPosition" });
        finish();
      });
    });
    return targetMessageIndex;
  }

  function clearHighlights() {
    for (const elx of document.querySelectorAll(".highlight")) elx.classList.remove("highlight");
  }

  function showToast(text, options = {}) {
    const container = ensureToastContainer();
    if (!container) return;
    const toastKey = normalizeToastKey(options.key);
    if (toastKey) removeExistingToastByKey(container, toastKey);
    const toast = el("div", { className: "chatToast" });
    toast.textContent = String(text || "");
    if (toastKey) toast.dataset.toastKey = toastKey;
    container.appendChild(toast);
    const durationMs = normalizeToastDuration(options.durationMs);
    setTimeout(() => {
      try {
        toast.remove();
        if (container.childElementCount === 0) container.remove();
      } catch {
        // Ignore rare failures to remove the toast node.
      }
    }, durationMs);
  }

  function normalizeToastKey(value) {
    const key = typeof value === "string" ? value.trim() : "";
    if (!key || key.length > 80) return "";
    return /^[A-Za-z0-9_.:-]+$/.test(key) ? key : "";
  }

  function removeExistingToastByKey(container, key) {
    if (!(container instanceof HTMLElement) || !key) return;
    for (const toast of Array.from(container.querySelectorAll(`[data-toast-key="${cssEscape(key)}"]`))) {
      toast.remove();
    }
  }

  function cssEscape(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
    return String(value).replace(/["\\]/g, "\\$&");
  }

  function normalizeToastDuration(value) {
    const duration = Number(value);
    if (!Number.isFinite(duration)) return 2400;
    return Math.min(8000, Math.max(1200, Math.floor(duration)));
  }

  function ensureToastContainer() {
    const existing = document.querySelector(".chatToastContainer");
    if (existing instanceof HTMLElement) return existing;
    if (!(document.body instanceof HTMLElement)) return null;
    const container = el("div", { className: "chatToastContainer" });
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
    return container;
  }

  function el(tag, props) {
    const e = document.createElement(tag);
    if (props) Object.assign(e, props);
    return e;
  }

  function normalizeSessionInfoSnapshot(value) {
    if (!value || typeof value !== "object") return null;
    const revision = Number(value.revision);
    const sessionId = typeof value.sessionId === "string" ? value.sessionId : "";
    const fileName = typeof value.fileName === "string" ? value.fileName : "";
    const filePath = typeof value.filePath === "string" ? value.filePath : "";
    if (
      !Number.isSafeInteger(revision) ||
      revision <= 0 ||
      !fileName ||
      fileName.length > 4096 ||
      !filePath ||
      filePath.length > 32768 ||
      fileName.includes("\0") ||
      filePath.includes("\0")
    ) {
      return null;
    }
    return {
      revision,
      ...(sessionId && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sessionId) ? { sessionId } : {}),
      fileName,
      filePath,
    };
  }

  function normalizeSessionAnnotation(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.tags) || value.tags.length > 12) return null;
    const tags = [];
    const seen = new Set();
    for (const rawTag of value.tags) {
      if (typeof rawTag !== "string" || rawTag.length > 256) return null;
      const tag = rawTag.trim();
      const key = tag.toLocaleLowerCase();
      if (!tag || seen.has(key)) return null;
      seen.add(key);
      tags.push(tag);
    }
    if (typeof value.note !== "string" || value.note.length > 500) return null;
    return { tags, note: value.note };
  }

  function areSameSessionAnnotations(left, right) {
    if (!left || !right || left.note !== right.note || left.tags.length !== right.tags.length) return false;
    return left.tags.every((tag, index) => tag === right.tags[index]);
  }

  function applySessionAnnotationState(message) {
    const revision = Number(message && message.revision);
    if (
      !model ||
      !sessionInfoSnapshot ||
      !Number.isSafeInteger(revision) ||
      revision <= 0 ||
      revision !== sessionInfoSnapshot.revision
    ) {
      return false;
    }
    const annotation = normalizeSessionAnnotation(message.annotation);
    if (!annotation) return false;
    const current = normalizeSessionAnnotation(model.annotation);
    if (current && areSameSessionAnnotations(current, annotation)) return false;

    const scrollCompensation = captureAnnotationScrollCompensation();
    withPageSearchContentMutation(
      () => {
        model = { ...model, annotation };
        renderAnnotationHeader(annotation);
        restoreAnnotationScrollCompensation(scrollCompensation);
        scheduleStickyUserOverlayUpdate();
        updateTimeGuide({ afterPaint: true });
        return true;
      },
      { refreshImmediately: true },
    );
    return true;
  }

  function captureAnnotationScrollCompensation() {
    const root = getScrollRoot();
    if (!(root instanceof HTMLElement) || !(annotationEl instanceof HTMLElement)) return null;
    const rootRect = root.getBoundingClientRect();
    const annotationRect = annotationEl.getBoundingClientRect();
    if (annotationRect.bottom > rootRect.top + 0.5) return null;
    return { root, height: annotationRect.height };
  }

  function restoreAnnotationScrollCompensation(compensation) {
    if (!compensation || !(annotationEl instanceof HTMLElement)) return;
    const nextHeight = annotationEl.getBoundingClientRect().height;
    const delta = nextHeight - compensation.height;
    if (Number.isFinite(delta) && Math.abs(delta) > 0.5) compensation.root.scrollTop += delta;
  }

  function normalizeRevealTarget(value) {
    if (!value || typeof value !== "object") return null;
    if (value.kind !== "patchEntry") return null;
    return {
      kind: "patchEntry",
      messageIndex:
        typeof value.messageIndex === "number" && Number.isFinite(value.messageIndex)
          ? Math.max(0, Math.floor(value.messageIndex))
          : undefined,
      timestampIso: typeof value.timestampIso === "string" ? value.timestampIso : "",
      filePath: typeof value.filePath === "string" ? value.filePath : "",
      movePath: typeof value.movePath === "string" ? value.movePath : "",
      entryId: typeof value.entryId === "string" ? value.entryId : "",
    };
  }

  function normalizePageSearchSeed(value) {
    if (!value || typeof value !== "object") return null;
    const queryInput = typeof value.queryInput === "string" ? value.queryInput.trim() : "";
    if (!queryInput) return null;
    const preferredMessageIndex =
      typeof value.preferredMessageIndex === "number" && Number.isFinite(value.preferredMessageIndex)
        ? Math.max(0, Math.floor(value.preferredMessageIndex))
        : undefined;
    const match = value.preferredMatch;
    const preferredMatch = typeof preferredMessageIndex === "number" && match && typeof match === "object" &&
      Number.isSafeInteger(match.ordinal) && match.ordinal >= 0 && match.ordinal < 8 &&
      Number.isSafeInteger(match.count) && match.count > match.ordinal && match.count <= 9
      ? { ordinal: match.ordinal, count: match.count }
      : undefined;
    return {
      queryInput: queryInput.slice(0, 1000),
      caseSensitive: value.caseSensitive === true,
      ...(typeof preferredMessageIndex === "number" ? { preferredMessageIndex } : {}),
      ...(preferredMatch ? { preferredMatch } : {}),
      ...(value.autoOpen === false ? { autoOpen: false } : {}),
      ...(normalizeSourceProgressId(value.preferredProgressId) ? { preferredProgressId: value.preferredProgressId } : {}),
      ...(normalizeClaudeQueuedInputId(value.preferredInputId) ? { preferredInputId: value.preferredInputId } : {}),
    };
  }

  function normalizeSearchHistoryCandidates(value) {
    if (!Array.isArray(value)) return [];
    const out = [];
    const seen = new Set();
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const queryInput = typeof item.queryInput === "string" ? item.queryInput.trim() : "";
      if (!queryInput) continue;
      const key = typeof item.key === "string" ? item.key.trim() : "";
      if (!key) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, queryInput: queryInput.slice(0, 1000) });
      if (out.length >= MAX_PAGE_SEARCH_HISTORY_CANDIDATES) break;
    }
    return out;
  }

  function renderMarkdownInto(container, markdownText, renderContext) {
    if (!md) {
      const textBlock = el("div", { className: "textBlock" });
      textBlock.textContent = String(markdownText ?? "");
      container.appendChild(textBlock);
      return;
    }
    const source = String(markdownText ?? "");
    const env = {};
    const tokens = md.parse(source, env);
    const tableSources = extractMarkdownTableSources(source, tokens);
    container.innerHTML = md.renderer.render(tokens, md.options, env);
    enhanceMarkdownTables(container, tableSources);
    enhanceMarkdownCodeBlocks(container, renderContext);
  }

  function buildMarkdownSourceLineOffsets(source) {
    const text = String(source ?? "");
    const offsets = [0];
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code === 0x0d) {
        if (text.charCodeAt(index + 1) === 0x0a) index += 1;
        offsets.push(index + 1);
      } else if (code === 0x0a) {
        offsets.push(index + 1);
      }
    }
    return offsets;
  }

  function removeSingleTerminalLineEnding(value) {
    const text = String(value ?? "");
    if (text.endsWith("\r\n")) return text.slice(0, -2);
    if (text.endsWith("\n") || text.endsWith("\r")) return text.slice(0, -1);
    return text;
  }

  function extractMarkdownTableSources(markdownSource, tokens) {
    const source = String(markdownSource ?? "");
    if (!Array.isArray(tokens)) return [];
    const tableTokens = tokens.filter((token) => token && token.type === "table_open");
    if (tableTokens.length === 0) return [];
    const lineOffsets = buildMarkdownSourceLineOffsets(source);
    const sources = [];
    for (const token of tableTokens) {
      const range = token.map;
      if (
        !Array.isArray(range) ||
        range.length !== 2 ||
        !Number.isSafeInteger(range[0]) ||
        !Number.isSafeInteger(range[1]) ||
        range[0] < 0 ||
        range[1] <= range[0] ||
        range[0] >= lineOffsets.length ||
        range[1] > lineOffsets.length
      ) {
        sources.push(null);
        continue;
      }
      const startOffset = lineOffsets[range[0]];
      const endOffset = range[1] < lineOffsets.length ? lineOffsets[range[1]] : source.length;
      if (
        !Number.isSafeInteger(startOffset) ||
        !Number.isSafeInteger(endOffset) ||
        startOffset < 0 ||
        endOffset <= startOffset ||
        endOffset > source.length
      ) {
        sources.push(null);
        continue;
      }
      const tableSource = removeSingleTerminalLineEnding(source.slice(startOffset, endOffset));
      sources.push(tableSource.trim().length > 0 ? tableSource : null);
    }
    return sources;
  }

  function enhanceMarkdownTables(root, tableSources) {
    const tables = Array.from(root.querySelectorAll("table"));
    const hasReliableMapping = Array.isArray(tableSources) && tableSources.length === tables.length;
    for (let index = 0; index < tables.length; index += 1) {
      const table = tables[index];
      if (!(table instanceof HTMLTableElement)) continue;
      if (table.closest(".markdownTableContainer")) continue;

      const container = el("div", { className: "markdownTableContainer" });
      const scroller = el("div", { className: "markdownTableScroller" });
      table.replaceWith(container);
      scroller.appendChild(table);
      container.appendChild(scroller);

      const source = hasReliableMapping ? tableSources[index] : null;
      if (typeof source !== "string" || !source) continue;
      markdownTableSourceByElement.set(table, source);

      const actions = el("div", { className: "markdownTableActions" });
      actions.setAttribute("data-page-search-ignore", "true");
      const button = el("button", { type: "button", className: "markdownTableCopyBtn iconBtn" });
      const copyLabel = i18n.copyTableTooltip || i18n.copy || localization.defaults["copyTableTooltip"];
      button.innerHTML = COPY_ICON_SVG;
      button.title = copyLabel;
      button.setAttribute("aria-label", copyLabel);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const currentSource = markdownTableSourceByElement.get(table);
        if (typeof currentSource !== "string" || !currentSource) {
          showToast(i18n.copyFailed || localization.defaults.copyFailed, { key: "copyFailed" });
          return;
        }
        vscode.postMessage({ type: "copy", text: currentSource });
      });
      actions.appendChild(button);
      container.appendChild(actions);
    }
  }

  function renderAssistantMarkdownInto(container, markdownText, options) {
    const renderContext = {
      cardKey: options && options.cardKey,
      cardNumber: options && options.cardNumber,
      messageIndex: options && options.messageIndex,
      mermaidOrdinal: 0,
    };
    const parts = splitCodeCommentDirectives(markdownText);
    if (parts.length === 1 && parts[0].type === "markdown") {
      renderMarkdownInto(container, parts[0].text, renderContext);
      return;
    }
    for (const part of parts) {
      if (part.type === "codeComment") {
        container.appendChild(renderCodeCommentDirective(part.comment));
        continue;
      }
      if (!String(part.text || "").trim()) continue;
      const segment = el("div", { className: "markdownSegment" });
      renderMarkdownInto(segment, part.text, renderContext);
      container.appendChild(segment);
    }
  }

  function splitCodeCommentDirectives(markdownText) {
    const text = String(markdownText ?? "");
    const parts = [];
    let cursor = 0;
    let searchFrom = 0;
    let converted = 0;

    while (converted < MAX_CODE_COMMENT_DIRECTIVES_PER_MESSAGE) {
      const start = text.indexOf(CODE_COMMENT_DIRECTIVE_PREFIX, searchFrom);
      if (start < 0) break;
      const parsed = parseCodeCommentDirectiveAt(text, start);
      if (!parsed) {
        searchFrom = start + CODE_COMMENT_DIRECTIVE_PREFIX.length;
        continue;
      }
      if (start > cursor) parts.push({ type: "markdown", text: text.slice(cursor, start) });
      parts.push({ type: "codeComment", comment: parsed.comment });
      cursor = parsed.endIndex;
      searchFrom = cursor;
      converted += 1;
    }

    if (cursor < text.length) parts.push({ type: "markdown", text: text.slice(cursor) });
    return parts.length > 0 ? parts : [{ type: "markdown", text }];
  }

  function parseCodeCommentDirectiveAt(text, start) {
    if (!text.startsWith(CODE_COMMENT_DIRECTIVE_PREFIX, start)) return null;
    const contentStart = start + CODE_COMMENT_DIRECTIVE_PREFIX.length;
    let inString = false;
    let escaped = false;
    for (let i = contentStart; i < text.length; i += 1) {
      if (i - start > MAX_CODE_COMMENT_DIRECTIVE_LENGTH) return null;
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "}") {
        const rawContent = text.slice(contentStart, i);
        const attrs = parseCodeCommentAttributes(rawContent);
        if (!attrs) {
          return { comment: buildUnparsedCodeComment(rawContent), endIndex: i + 1 };
        }
        const comment = normalizeCodeCommentAttributes(attrs);
        if (!comment) {
          return { comment: buildUnparsedCodeComment(rawContent), endIndex: i + 1 };
        }
        return { comment, endIndex: i + 1 };
      }
    }
    return null;
  }

  function parseCodeCommentAttributes(source) {
    const attrs = {};
    const seenKeys = new Set();
    let index = 0;
    while (index < source.length) {
      const found = findNextCodeCommentAttributeKey(source, index);
      if (!found) break;
      if (seenKeys.has(found.key)) return null;
      seenKeys.add(found.key);

      if (source[found.valueIndex] === '"') {
        const parsed = parseCodeCommentString(source, found.valueIndex);
        if (!parsed) return null;
        attrs[found.key] = parsed.value;
        index = parsed.nextIndex;
        continue;
      }

      const numberMatch = /^[0-9]+/.exec(source.slice(found.valueIndex));
      if (!numberMatch) return null;
      attrs[found.key] = Number(numberMatch[0]);
      index = found.valueIndex + numberMatch[0].length;
    }
    return attrs;
  }

  function findNextCodeCommentAttributeKey(source, startIndex) {
    let index = startIndex;
    let inString = false;
    let escaped = false;
    while (index < source.length) {
      const ch = source[index];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        index += 1;
        continue;
      }
      if (ch === '"') {
        inString = true;
        index += 1;
        continue;
      }
      if (!isCodeCommentIdentifierStart(ch)) {
        index += 1;
        continue;
      }
      const keyStart = index;
      index += 1;
      while (index < source.length && isCodeCommentIdentifierPart(source[index])) index += 1;
      const key = source.slice(keyStart, index);
      const separatorIndex = skipCodeCommentWhitespace(source, index);
      if (source[separatorIndex] === "=" && CODE_COMMENT_ATTRIBUTE_KEYS.has(key)) {
        return { key, valueIndex: skipCodeCommentWhitespace(source, separatorIndex + 1) };
      }
    }
    return null;
  }

  function isCodeCommentIdentifierStart(ch) {
    return /^[A-Za-z_]$/.test(ch || "");
  }

  function isCodeCommentIdentifierPart(ch) {
    return /^[A-Za-z0-9_-]$/.test(ch || "");
  }

  function parseCodeCommentString(source, start) {
    let out = "";
    let index = start + 1;
    while (index < source.length) {
      const ch = source[index];
      if (ch === '"') return { value: out, nextIndex: index + 1 };
      if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && source[index + 1] === "\n") index += 1;
        out += "\n";
        index += 1;
        continue;
      }
      if (ch !== "\\") {
        out += ch;
        index += 1;
        continue;
      }
      const next = source[index + 1];
      if (next === '"' || next === "\\") out += next;
      else if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === "\r" || next === "\n") {
        out += "\\";
        if (next === "\r" && source[index + 2] === "\n") index += 1;
        out += "\n";
      } else return null;
      index += 2;
    }
    return null;
  }

  function skipCodeCommentWhitespace(source, index) {
    let out = index;
    while (out < source.length && /[ \t\r\n]/.test(source[out])) out += 1;
    return out;
  }

  function normalizeCodeCommentAttributes(attrs) {
    const file = truncateCodeCommentText(attrs.file, MAX_CODE_COMMENT_FILE_LENGTH);
    const title = truncateCodeCommentText(attrs.title, MAX_CODE_COMMENT_TITLE_LENGTH);
    const body = truncateCodeCommentText(attrs.body, MAX_CODE_COMMENT_BODY_LENGTH);
    if (!file || !title || !body) return null;
    const start = normalizePositiveLineNumber(attrs.start);
    const rawEnd = normalizePositiveLineNumber(attrs.end);
    const end = start && rawEnd && rawEnd >= start ? rawEnd : undefined;
    const priority = truncateCodeCommentText(attrs.priority, 32);
    return {
      file,
      title,
      body,
      ...(start ? { start } : {}),
      ...(end ? { end } : {}),
      ...(priority ? { priority } : {}),
    };
  }

  function buildUnparsedCodeComment(rawContent) {
    const rawBody = truncateCodeCommentText(rawContent, MAX_CODE_COMMENT_BODY_LENGTH);
    return {
      unparsed: true,
      rawBody,
    };
  }

  function truncateCodeCommentText(value, maxLength) {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    return Array.from(trimmed).slice(0, Math.max(1, maxLength)).join("");
  }

  function normalizePositiveLineNumber(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    const out = Math.floor(value);
    return out > 0 ? out : undefined;
  }

  function renderCodeCommentDirective(comment) {
    const card = el("section", { className: "codeCommentCard" });
    const header = el("div", { className: "codeCommentHeader" });
    const label = el("span", { className: "codeCommentLabel" });
    label.textContent = i18n.codeCommentLabel || localization.defaults.codeCommentLabel;
    header.appendChild(label);
    if (comment.priority) {
      const badge = el("span", { className: "codeCommentBadge" });
      badge.textContent = comment.priority;
      header.appendChild(badge);
    }
    card.appendChild(header);

    const title = el("div", { className: "codeCommentTitle" });
    title.textContent = comment.unparsed ? i18n.codeCommentUnparsedTitle || localization.defaults.codeCommentUnparsedTitle : comment.title;
    card.appendChild(title);

    if (!comment.unparsed) {
      const location = el("div", { className: "codeCommentLocation" });
      const locationParts = [`${i18n.codeCommentFile || localization.defaults.codeCommentFile}: ${comment.file}`];
      const lineLabel = formatCodeCommentLineRange(comment);
      if (lineLabel) locationParts.push(`${i18n.codeCommentLines || localization.defaults.codeCommentLines}: ${lineLabel}`);
      location.textContent = locationParts.join("  ");
      card.appendChild(location);
    }

    const body = el("div", { className: "codeCommentBody" });
    body.textContent = comment.unparsed
      ? comment.rawBody || i18n.codeCommentUnparsedEmptyBody || localization.defaults["codeCommentUnparsedEmptyBody"]
      : comment.body;
    card.appendChild(body);
    return card;
  }

  function formatCodeCommentLineRange(comment) {
    if (!comment.start) return "";
    return comment.end && comment.end !== comment.start ? `${comment.start}-${comment.end}` : String(comment.start);
  }

  function enhanceMarkdownCodeBlocks(root, renderContext) {
    const pres = root.querySelectorAll("pre");
    for (const pre of pres) {
      if (pre.parentElement && pre.parentElement.classList.contains("codeBlock")) continue;
      const codeEl = pre.querySelector("code");
      const codeText = codeEl ? codeEl.textContent || "" : pre.textContent || "";
      const lang = inferMarkdownCodeLanguage(codeEl);
      if (isMermaidLanguage(lang)) {
        const nextOrdinal = Number(renderContext && renderContext.mermaidOrdinal) + 1;
        if (renderContext && typeof renderContext === "object") renderContext.mermaidOrdinal = nextOrdinal;
        if (nextOrdinal <= MAX_MERMAID_DIAGRAMS_PER_MESSAGE) {
          const diagram = createMermaidBlock(codeText, {
            cardKey: renderContext && renderContext.cardKey,
            cardNumber: renderContext && renderContext.cardNumber,
            messageIndex: renderContext && renderContext.messageIndex,
            ordinal: nextOrdinal,
          });
          if (diagram) {
            pre.replaceWith(diagram);
            continue;
          }
        }
      }
      // Replace before passing the original pre to the shared block builder, which reparents it.
      const placeholder = document.createComment("");
      pre.replaceWith(placeholder);
      placeholder.replaceWith(buildCodeBlockDisplay(codeText, lang, resolveMarkdownCodeLabel(lang, codeText), pre));
    }
  }

  function isMermaidLanguage(value) {
    const language = String(value || "").trim().toLowerCase();
    return language === "mermaid" || language === "mmd";
  }

  function buildMermaidDiagramKey(
    sessionIdentity,
    cardKey,
    cardNumber,
    messageIndex,
    ordinal,
    source,
  ) {
    const sessionHash = stableStringHash(sessionIdentity);
    const cardHash = stableStringHash(cardKey);
    const sourceHash = stableStringHash(source);
    return `mermaid:${sessionHash}:${cardHash}:${cardNumber}:${messageIndex}:${ordinal}:${sourceHash}`;
  }

  function createMermaidBlock(rawSource, options) {
    const source = String(rawSource ?? "").replace(/\r\n?/g, "\n");
    if (!source.trim() || source.length > MAX_MERMAID_SOURCE_LENGTH || source.includes("\0")) return null;

    const cardKey =
      options && typeof options.cardKey === "string" && options.cardKey
        ? options.cardKey
        : "message:unknown";
    const cardNumber =
      Number.isSafeInteger(options && options.cardNumber) &&
      Number(options.cardNumber) >= 1 &&
      Number(options.cardNumber) <= MAX_MERMAID_EXPORT_SCOPE_NUMBER
        ? Number(options.cardNumber)
        : 1;
    const messageIndex =
      Number.isSafeInteger(options && options.messageIndex) && Number(options.messageIndex) >= 0
        ? Number(options.messageIndex)
        : 0;
    const ordinal =
      Number.isSafeInteger(options && options.ordinal) &&
      Number(options.ordinal) >= 1 &&
      Number(options.ordinal) <= MAX_MERMAID_EXPORT_ORDINAL
        ? Number(options.ordinal)
        : 1;
    const sessionIdentity =
      model && typeof model.fsPath === "string" && model.fsPath
        ? model.fsPath
        : model && typeof model.sessionId === "string" && model.sessionId
          ? model.sessionId
          : "session:unknown";
    const key = buildMermaidDiagramKey(
      sessionIdentity,
      cardKey,
      cardNumber,
      messageIndex,
      ordinal,
      source,
    );
    const domKey = key.replace(/:/g, "-");
    const hasMessageNumber =
      messageIndex >= 1 && messageIndex <= MAX_MERMAID_EXPORT_SCOPE_NUMBER;
    const diagramScope = hasMessageNumber ? "message" : "card";
    const diagramScopeNumber = hasMessageNumber ? messageIndex : cardNumber;
    const block = el("section", {
      className: "mermaidBlock",
      "data-mermaid-key": domKey,
    });
    const header = el("div", { className: "mermaidHeader" });
    const label = el("span", { className: "mermaidLabel" });
    label.textContent = i18n.mermaidLabel || localization.defaults.mermaidLabel;
    header.appendChild(label);

    const actions = el("div", { className: "mermaidActions" });
    const themeToggle = createMermaidThemeToggle();
    const copyButton = createMermaidActionButton(
      COPY_ICON_SVG,
      i18n.mermaidCopySource || i18n.copyCodeTooltip || localization.defaults["mermaidCopySource"],
    );
    const expandButton = createMermaidActionButton(
      OPEN_RIGHT_PANE_ICON_SVG,
      i18n.mermaidExpand || localization.defaults.mermaidExpand,
    );
    expandButton.disabled = true;
    actions.append(themeToggle, copyButton);
    header.appendChild(actions);
    block.appendChild(header);

    const viewport = el("div", {
      className: "mermaidInlineViewport",
    });
    setMermaidSurfaceTheme(viewport, getActiveMermaidThemeMode());
    const status = el("div", { className: "mermaidStatus", role: "status" });
    status.textContent = i18n.mermaidLoading || localization.defaults.mermaidLoading;
    viewport.appendChild(status);
    block.appendChild(viewport);

    const diagramModel = {
      block,
      diagramOrdinal: ordinal,
      diagramScope,
      diagramScopeNumber,
      expandButton,
      fsPath: model && typeof model.fsPath === "string" ? model.fsPath : "",
      generation: mermaidRenderGeneration,
      key,
      messageIndex,
      ordinal,
      renderedThemeMode: "",
      renderToken: 0,
      saveControl: null,
      source,
      state: "pending",
      status,
      svg: null,
      viewport,
    };
    const saveControl = createMermaidSaveControl(diagramModel);
    diagramModel.saveControl = saveControl;
    setMermaidSaveControlDisabled(saveControl, true);
    actions.append(saveControl.element, expandButton);
    mermaidModelByElement.set(block, diagramModel);
    mermaidModelsByKey.set(key, diagramModel);
    mermaidSearchRecordsByKey.set(key, {
      block,
      generation: mermaidRenderGeneration,
      key,
      messageIndex,
      ordinal,
      source,
      viewport,
    });

    copyButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      vscode.postMessage({ type: "copy", text: source });
    });
    expandButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openMermaidPane(diagramModel, expandButton);
    });

    queueMicrotask(() => {
      if (diagramModel.generation !== mermaidRenderGeneration || !diagramModel.block.isConnected) return;
      if (lazyMermaidObserver) lazyMermaidObserver.observe(diagramModel.block);
      else void renderMermaidDiagram(diagramModel);
    });
    return block;
  }

  function createMermaidActionButton(iconSvg, label) {
    const button = el("button", {
      type: "button",
      className: "iconBtn mermaidActionButton",
    });
    button.innerHTML = iconSvg;
    button.title = label;
    button.setAttribute("aria-label", label);
    return button;
  }

  function setMermaidViewportAccessibility(viewport, state) {
    if (!(viewport instanceof HTMLElement)) return;
    if (state === "image") {
      viewport.setAttribute("role", "img");
      viewport.setAttribute("aria-label", i18n.mermaidLabel || localization.defaults.mermaidLabel);
      return;
    }
    viewport.removeAttribute("role");
    viewport.removeAttribute("aria-label");
  }

  function createMermaidThemeToggle() {
    const button = createMermaidActionButton(COLOR_MODE_ICON_SVG, "");
    button.classList.add("mermaidThemeToggle");
    button.setAttribute("role", "switch");
    syncMermaidThemeControlPresentation(button);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const nextPreference = getMermaidThemeVariant(getActiveMermaidThemeMode()) === "dark" ? "light" : "dark";
      setMermaidThemePreference(nextPreference);
    });
    return button;
  }

  function normalizeMermaidThemePreference(value) {
    return value === "light" || value === "dark" ? value : "auto";
  }

  function normalizeMermaidRenderedThemeMode(value) {
    return value === "light" ||
      value === "dark" ||
      value === "highContrastLight" ||
      value === "highContrastDark"
      ? value
      : "";
  }

  function getActiveMermaidThemeMode() {
    const hostMode = normalizeMermaidRenderedThemeMode(mermaidThemeMode) || getMermaidThemeMode();
    if (mermaidThemePreference === "light" || mermaidThemePreference === "dark") {
      return mermaidThemePreference;
    }
    return hostMode;
  }

  function getMermaidThemeVariant(value) {
    const mode = normalizeMermaidRenderedThemeMode(value);
    if (mode === "dark" || mode === "highContrastDark") return "dark";
    if (mode === "light" || mode === "highContrastLight") return "light";
    return "";
  }

  function getMermaidThemeLabel(value) {
    return value === "dark"
      ? i18n.mermaidThemeDark || localization.defaults.mermaidThemeDark
      : i18n.mermaidThemeLight || localization.defaults.mermaidThemeLight;
  }

  function syncMermaidThemeControlPresentation(button) {
    if (!(button instanceof HTMLButtonElement)) return;
    const currentVariant = getMermaidThemeVariant(getActiveMermaidThemeMode()) || "light";
    const nextVariant = currentVariant === "dark" ? "light" : "dark";
    const currentLabel = getMermaidThemeLabel(currentVariant);
    const nextLabel = getMermaidThemeLabel(nextVariant);
    button.innerHTML = COLOR_MODE_ICON_SVG;
    const label = el("span", { className: "mermaidThemeToggleLabel" });
    label.textContent = currentLabel;
    button.appendChild(label);
    button.dataset.mermaidTheme = currentVariant;
    button.setAttribute("aria-checked", currentVariant === "dark" ? "true" : "false");
    button.setAttribute(
      "aria-label",
      i18n.mermaidThemeDarkSetting || localization.defaults.mermaidThemeDarkSetting,
    );
    button.title = formatTemplate(
      i18n.mermaidThemeSwitch || localization.defaults.mermaidThemeSwitch,
      nextLabel,
    );
  }

  function syncMermaidThemeControls() {
    for (const button of document.querySelectorAll(".mermaidThemeToggle")) {
      syncMermaidThemeControlPresentation(button);
    }
  }

  function setMermaidThemePreference(value) {
    if (value !== "light" && value !== "dark") return;
    const previousMode = getActiveMermaidThemeMode();
    if (value === mermaidThemePreference) return;
    mermaidThemePreference = value;
    vscode.postMessage({ type: "setMermaidThemePreference", value: mermaidThemePreference });
    syncMermaidThemeControls();
    if (getActiveMermaidThemeMode() !== previousMode) rerenderVisibleMermaidDiagrams();
  }

  function normalizeMermaidPreferences(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const themePreference = normalizeMermaidThemePreference(value.themePreference);
    const saveFormat = normalizeMermaidSaveFormat(value.saveFormat);
    if (themePreference !== value.themePreference || saveFormat !== value.saveFormat) return null;
    return { themePreference, saveFormat };
  }

  function applyMermaidPreferences(value, options = {}) {
    const preferences = normalizeMermaidPreferences(value);
    if (!preferences) return;
    const previousMode = getActiveMermaidThemeMode();
    const themeChanged = preferences.themePreference !== mermaidThemePreference;
    const saveFormatChanged = preferences.saveFormat !== mermaidSaveFormat;
    mermaidThemePreference = preferences.themePreference;
    mermaidSaveFormat = preferences.saveFormat;
    if (themeChanged) syncMermaidThemeControls();
    if (saveFormatChanged) {
      for (const element of document.querySelectorAll(".mermaidSaveControl")) {
        if (!(element instanceof HTMLElement)) continue;
        syncMermaidSaveControlPresentation({
          primaryButton: element.querySelector(".mermaidSavePrimaryButton"),
          primaryFormat: element.querySelector(".mermaidSavePrimaryFormat"),
        });
      }
      syncOpenMermaidSaveMenuSelection();
    }
    if (
      options.rerender !== false &&
      themeChanged &&
      getActiveMermaidThemeMode() !== previousMode
    ) {
      rerenderVisibleMermaidDiagrams();
    }
  }

  function setMermaidSurfaceTheme(element, themeMode) {
    if (!(element instanceof HTMLElement)) return;
    const variant = getMermaidThemeVariant(themeMode);
    if (variant) element.dataset.mermaidTheme = variant;
    else delete element.dataset.mermaidTheme;
  }

  function createMermaidSaveControl(diagramModel) {
    const element = el("div", { className: "mermaidSaveControl" });
    const primaryButton = createMermaidActionButton(
      SAVE_ICON_SVG,
      getMermaidPrimarySaveLabel(mermaidSaveFormat),
    );
    primaryButton.classList.add("mermaidSavePrimaryButton");
    const primaryFormat = el("span", { className: "mermaidSavePrimaryFormat" });
    primaryButton.appendChild(primaryFormat);
    const menuButton = createMermaidActionButton(
      NAV_DOWN_ICON_SVG,
      i18n.mermaidSaveMenu || i18n.mermaidSaveFormat || localization.defaults["mermaidSaveMenu"],
    );
    menuButton.classList.add("mermaidSaveMenuButton");
    menuButton.setAttribute("aria-haspopup", "menu");
    menuButton.setAttribute("aria-expanded", "false");
    element.append(primaryButton, menuButton);

    const control = { element, menuButton, primaryButton, primaryFormat };
    syncMermaidSaveControlPresentation(control);
    primaryButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void runMermaidSave(diagramModel, mermaidSaveFormat, control);
    });
    menuButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleMermaidSaveMenu(diagramModel, control);
    });
    return control;
  }

  function normalizeMermaidSaveFormat(value) {
    return value === "png" || value === "mmd" ? value : "svg";
  }

  function getMermaidSaveFormatLabel(format, compact = false) {
    if (format === "png") return i18n.mermaidFormatPng || localization.defaults.mermaidFormatPng;
    if (format === "mmd") return compact ? "MMD" : i18n.mermaidFormatSource || localization.defaults.mermaidFormatSource;
    return i18n.mermaidFormatSvg || localization.defaults.mermaidFormatSvg;
  }

  function getMermaidPrimarySaveLabel(format) {
    return formatTemplate(
      i18n.mermaidSaveAs || localization.defaults.mermaidSaveAs,
      getMermaidSaveFormatLabel(normalizeMermaidSaveFormat(format)),
    );
  }

  function syncMermaidSaveControlPresentation(control) {
    if (!control) return;
    const format = normalizeMermaidSaveFormat(mermaidSaveFormat);
    const label = getMermaidPrimarySaveLabel(format);
    if (control.primaryButton instanceof HTMLButtonElement) {
      control.primaryButton.dataset.mermaidSaveFormat = format;
      control.primaryButton.title = label;
      control.primaryButton.setAttribute("aria-label", label);
    }
    if (control.primaryFormat instanceof HTMLElement) {
      control.primaryFormat.textContent = getMermaidSaveFormatLabel(format, true);
    }
  }

  function syncOpenMermaidSaveMenuSelection() {
    if (branchChoiceMenuEl?.dataset.menuKind !== "mermaidSave") return;
    for (const option of branchChoiceMenuEl.querySelectorAll(".mermaidSaveMenuItem")) {
      if (!(option instanceof HTMLButtonElement)) continue;
      const current = option.dataset.mermaidSaveFormat === mermaidSaveFormat;
      option.dataset.current = current ? "true" : "false";
      option.setAttribute("aria-checked", current ? "true" : "false");
    }
  }

  function setMermaidSaveFormat(value) {
    const nextFormat = normalizeMermaidSaveFormat(value);
    if (nextFormat === mermaidSaveFormat) return;
    mermaidSaveFormat = nextFormat;
    vscode.postMessage({ type: "setMermaidSaveFormat", value: mermaidSaveFormat });
    for (const element of document.querySelectorAll(".mermaidSaveControl")) {
      if (!(element instanceof HTMLElement)) continue;
      syncMermaidSaveControlPresentation({
        primaryButton: element.querySelector(".mermaidSavePrimaryButton"),
        primaryFormat: element.querySelector(".mermaidSavePrimaryFormat"),
      });
    }
    syncOpenMermaidSaveMenuSelection();
  }

  function setMermaidSaveControlDisabled(control, disabled) {
    if (!control) return;
    if (control.primaryButton instanceof HTMLButtonElement) control.primaryButton.disabled = disabled;
    if (control.menuButton instanceof HTMLButtonElement) control.menuButton.disabled = disabled;
    if (disabled && branchChoiceMenuReturnFocus === control.menuButton) closeBranchOccurrenceMenu();
  }

  function setOpenMermaidPaneSaveControlDisabled(diagramModel, disabled) {
    if (
      !diagramModel ||
      !mermaidPaneModel ||
      mermaidPaneModel.key !== diagramModel.key ||
      !(mermaidPaneRootEl instanceof HTMLElement)
    ) {
      return;
    }
    const element = mermaidPaneRootEl.querySelector(".mermaidSaveControl");
    if (!(element instanceof HTMLElement)) return;
    setMermaidSaveControlDisabled(
      {
        menuButton: element.querySelector(".mermaidSaveMenuButton"),
        primaryButton: element.querySelector(".mermaidSavePrimaryButton"),
      },
      disabled,
    );
  }

  async function runMermaidSave(diagramModel, format, control) {
    setMermaidSaveControlDisabled(control, true);
    try {
      await requestMermaidSave(diagramModel, format);
    } finally {
      if (
        control?.element?.isConnected &&
        diagramModel?.generation === mermaidRenderGeneration &&
        diagramModel?.state === "ready"
      ) {
        setMermaidSaveControlDisabled(control, false);
      }
    }
  }

  function toggleMermaidSaveMenu(diagramModel, control) {
    if (
      branchChoiceMenuEl?.dataset.menuKind === "mermaidSave" &&
      branchChoiceMenuEl.dataset.mermaidKey === diagramModel?.key &&
      branchChoiceMenuReturnFocus === control?.menuButton
    ) {
      closeBranchOccurrenceMenu();
      return;
    }
    showMermaidSaveMenu(diagramModel, control);
  }

  function showMermaidSaveMenu(diagramModel, control) {
    if (
      !diagramModel ||
      diagramModel.state !== "ready" ||
      !(diagramModel.svg instanceof SVGElement) ||
      !(control?.menuButton instanceof HTMLButtonElement) ||
      control.menuButton.disabled ||
      !control.menuButton.isConnected
    ) {
      return;
    }

    closeBranchOccurrenceMenu();
    const menu = el("div", {
      className: "branchChoiceMenu branchChoiceMenu-portal mermaidSaveMenu",
    });
    menu.dataset.menuKind = "mermaidSave";
    menu.dataset.mermaidKey = diagramModel.key;
    menu.setAttribute("role", "menu");
    menu.setAttribute(
      "aria-label",
      i18n.mermaidSaveMenu || i18n.mermaidSaveFormat || localization.defaults["mermaidSaveMenu"],
    );

    const options = [];
    for (const format of ["svg", "png", "mmd"]) {
      const label = getMermaidSaveFormatLabel(format);
      const option = el("button", {
        className: "branchChoiceOption mermaidSaveMenuItem",
        type: "button",
        tabIndex: -1,
      });
      option.dataset.interactive = "true";
      option.dataset.menuNavigable = "true";
      option.dataset.mermaidSaveFormat = format;
      option.dataset.current = format === mermaidSaveFormat ? "true" : "false";
      option.setAttribute("role", "menuitemradio");
      option.setAttribute("aria-checked", format === mermaidSaveFormat ? "true" : "false");
      option.setAttribute("aria-label", label);
      const badge = el("span", { className: "mermaidSaveMenuBadge" });
      badge.textContent = format.toUpperCase();
      badge.setAttribute("aria-hidden", "true");
      const text = el("span", { className: "mermaidSaveMenuLabel" });
      text.textContent = label;
      option.append(badge, text);
      option.addEventListener("click", () => {
        setMermaidSaveFormat(format);
        closeBranchOccurrenceMenuAndRestoreFocus();
        void runMermaidSave(diagramModel, format, control);
      });
      menu.appendChild(option);
      options.push(option);
    }

    document.body.appendChild(menu);
    branchChoiceMenuEl = menu;
    branchChoiceMenuReturnFocus = control.menuButton;
    control.menuButton.setAttribute("aria-expanded", "true");
    addBranchChoiceViewportListeners();
    menu.addEventListener("keydown", handleBranchChoiceMenuKeydown);
    requestAnimationFrame(() => {
      if (branchChoiceMenuEl !== menu || !control.menuButton.isConnected) return;
      positionBranchChoicePortal(menu, control.menuButton);
      options[0]?.focus();
    });
    setTimeout(() => {
      if (branchChoiceMenuEl === menu) document.addEventListener("pointerdown", handleBranchChoiceOutside);
    }, 0);
  }

  function closeMermaidSaveMenu() {
    if (branchChoiceMenuEl?.dataset.menuKind === "mermaidSave") closeBranchOccurrenceMenu();
  }

  async function renderMermaidDiagram(diagramModel, options = {}) {
    if (!diagramModel || diagramModel.generation !== mermaidRenderGeneration) return;
    if (!options.force && (diagramModel.state === "rendering" || diagramModel.state === "ready")) return;

    const bridge = window.codexHistoryViewerMermaid;
    const renderThemeMode = getActiveMermaidThemeMode();
    const renderToken = diagramModel.renderToken + 1;
    diagramModel.renderToken = renderToken;
    diagramModel.state = "rendering";
    diagramModel.renderedThemeMode = "";
    diagramModel.svg = null;
    setMermaidSaveControlDisabled(diagramModel.saveControl, true);
    setOpenMermaidPaneSaveControlDisabled(diagramModel, true);
    diagramModel.expandButton.disabled = true;
    diagramModel.status.textContent = i18n.mermaidLoading || localization.defaults.mermaidLoading;
    setMermaidSurfaceTheme(diagramModel.viewport, renderThemeMode);
    setMermaidViewportAccessibility(diagramModel.viewport, "status");
    diagramModel.viewport.classList.remove("mermaidInlineScrollable");
    diagramModel.viewport.replaceChildren(diagramModel.status);

    if (!bridge || typeof bridge.render !== "function") {
      showMermaidRenderError(diagramModel);
      return;
    }

    const renderId = `chv-mermaid-${mermaidRenderGeneration.toString(36)}-${(++mermaidRenderSequence).toString(36)}`;
    try {
      const result = await bridge.render(renderId, diagramModel.source, renderThemeMode);
      if (
        diagramModel.generation !== mermaidRenderGeneration ||
        diagramModel.renderToken !== renderToken ||
        !diagramModel.block.isConnected
      ) {
        return;
      }
      const svg = sanitizeMermaidSvg(result && result.svg);
      if (!(svg instanceof SVGElement)) throw new Error("Invalid Mermaid SVG.");
      applyMermaidFlowchartPalette(
        svg,
        renderThemeMode,
        diagramModel.source,
        result && result.nodeRoles,
        renderId,
      );
      applyMermaidSequenceRegionContrast(
        svg,
        renderThemeMode,
        result && result.diagramType,
        diagramModel.source,
      );
      svg.classList.add("mermaidSvg");
      svg.setAttribute("focusable", "false");
      svg.setAttribute("aria-hidden", "true");
      diagramModel.svg = svg;
      diagramModel.state = "ready";
      diagramModel.renderedThemeMode = renderThemeMode;
      setMermaidViewportAccessibility(diagramModel.viewport, "image");
      diagramModel.viewport.replaceChildren(svg);
      scheduleMermaidInlineOverflowUpdate();
      setMermaidSaveControlDisabled(diagramModel.saveControl, false);
      diagramModel.expandButton.disabled = false;
      if (mermaidPaneModel && mermaidPaneModel.key === diagramModel.key) {
        mermaidPaneModel = diagramModel;
        renderMermaidPane({ preserveViewport: true });
      }
    } catch {
      if (
        diagramModel.generation !== mermaidRenderGeneration ||
        diagramModel.renderToken !== renderToken ||
        !diagramModel.block.isConnected
      ) {
        return;
      }
      showMermaidRenderError(diagramModel);
    }
  }

  function showMermaidRenderError(diagramModel) {
    diagramModel.state = "error";
    diagramModel.renderedThemeMode = "";
    diagramModel.svg = null;
    setMermaidSaveControlDisabled(diagramModel.saveControl, true);
    if (mermaidPaneModel && mermaidPaneModel.key === diagramModel.key) {
      setMermaidSaveControlDisabled(mermaidPaneSaveControl, true);
    }
    diagramModel.expandButton.disabled = true;
    setMermaidViewportAccessibility(diagramModel.viewport, "error");
    diagramModel.viewport.classList.remove("mermaidInlineScrollable");
    if (mermaidPaneModel && mermaidPaneModel.key === diagramModel.key) {
      closeMermaidPane({ restoreFocus: false });
    }
    const error = el("div", { className: "mermaidError", role: "alert" });
    error.textContent = i18n.mermaidRenderFailed || localization.defaults.mermaidRenderFailed;
    const fallback = el("pre", {
      className: "mermaidSourceFallback",
      "data-page-search-ignore": "true",
    });
    const code = el("code", {});
    code.textContent = diagramModel.source;
    fallback.appendChild(code);
    diagramModel.viewport.replaceChildren(error, fallback);
  }

  function isMermaidInlineVisualOverflow(viewportBounds, diagramBounds) {
    const values = [
      viewportBounds?.left,
      viewportBounds?.top,
      viewportBounds?.right,
      viewportBounds?.bottom,
      diagramBounds?.left,
      diagramBounds?.top,
      diagramBounds?.right,
      diagramBounds?.bottom,
    ].map(Number);
    if (
      values.some((value) => !Number.isFinite(value)) ||
      values[2] <= values[0] ||
      values[3] <= values[1]
    ) {
      return true;
    }
    return (
      values[4] < values[0] - MERMAID_INLINE_VISUAL_OVERFLOW_TOLERANCE_PX ||
      values[5] < values[1] - MERMAID_INLINE_VISUAL_OVERFLOW_TOLERANCE_PX ||
      values[6] > values[2] + MERMAID_INLINE_VISUAL_OVERFLOW_TOLERANCE_PX ||
      values[7] > values[3] + MERMAID_INLINE_VISUAL_OVERFLOW_TOLERANCE_PX
    );
  }

  function updateMermaidInlineOverflow(diagramModel) {
    const viewport = diagramModel?.viewport;
    const svg = diagramModel?.svg;
    if (
      !(viewport instanceof HTMLElement) ||
      !(svg instanceof SVGElement) ||
      !viewport.isConnected ||
      !svg.isConnected ||
      viewport.clientWidth < 1 ||
      viewport.clientHeight < 1
    ) {
      return;
    }

    const wasScrollable = viewport.classList.contains("mermaidInlineScrollable");
    const previousScrollLeft = viewport.scrollLeft;
    const previousScrollTop = viewport.scrollTop;
    viewport.classList.remove("mermaidInlineScrollable");
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;

    const viewportRect = viewport.getBoundingClientRect();
    const diagramRect = svg.getBoundingClientRect();
    const viewportLeft = viewportRect.left + viewport.clientLeft;
    const viewportTop = viewportRect.top + viewport.clientTop;
    const scrollable = isMermaidInlineVisualOverflow(
      {
        left: viewportLeft,
        top: viewportTop,
        right: viewportLeft + viewport.clientWidth,
        bottom: viewportTop + viewport.clientHeight,
      },
      diagramRect,
    );
    viewport.classList.toggle("mermaidInlineScrollable", scrollable);
    if (scrollable && wasScrollable) {
      viewport.scrollLeft = previousScrollLeft;
      viewport.scrollTop = previousScrollTop;
    }
  }

  function scheduleMermaidInlineOverflowUpdate() {
    if (mermaidInlineOverflowFrame) return;
    mermaidInlineOverflowFrame = requestAnimationFrame(() => {
      mermaidInlineOverflowFrame = 0;
      for (const diagramModel of mermaidModelsByKey.values()) {
        if (diagramModel.state === "ready") updateMermaidInlineOverflow(diagramModel);
      }
    });
  }

  function sanitizeMermaidSvg(rawSvg) {
    if (typeof rawSvg !== "string" || rawSvg.length < 1 || rawSvg.length > 5 * 1024 * 1024) return null;
    const parsed = new DOMParser().parseFromString(rawSvg, "image/svg+xml");
    if (parsed.querySelector("parsererror")) return null;
    const root = parsed.documentElement;
    if (!(root instanceof SVGElement) || String(root.localName).toLowerCase() !== "svg") return null;

    const elements = [];
    const pendingElements = [{ element: root, depth: 1 }];
    for (let index = 0; index < pendingElements.length; index += 1) {
      const current = pendingElements[index];
      if (
        !(current?.element instanceof Element) ||
        current.depth > MAX_MERMAID_SVG_DEPTH ||
        elements.length >= MAX_MERMAID_SVG_ELEMENTS
      ) {
        return null;
      }
      elements.push(current.element);
      for (const child of Array.from(current.element.children)) {
        const childDepth = current.depth + 1;
        if (
          childDepth > MAX_MERMAID_SVG_DEPTH ||
          pendingElements.length >= MAX_MERMAID_SVG_ELEMENTS
        ) {
          return null;
        }
        pendingElements.push({ element: child, depth: childDepth });
      }
    }

    const deniedElements = new Set([
      "animate",
      "animatemotion",
      "animatetransform",
      "audio",
      "base",
      "discard",
      "embed",
      "foreignobject",
      "handler",
      "iframe",
      "image",
      "object",
      "script",
      "set",
      "video",
    ]);
    for (const element of elements.slice(1)) {
      const localName = String(element.localName || "").toLowerCase();
      if (localName === "a") {
        element.replaceWith(...Array.from(element.childNodes));
        continue;
      }
      if (deniedElements.has(localName)) {
        element.remove();
      }
    }

    for (const element of elements) {
      if (!(element instanceof Element)) continue;
      if (String(element.localName || "").toLowerCase() === "style") {
        const cssText = element.textContent || "";
        if (!isSafeMermaidCss(cssText)) element.remove();
        continue;
      }
      for (const attribute of Array.from(element.attributes)) {
        const attributeName = attribute.name.toLowerCase();
        const localName = String(attribute.localName || attributeName).toLowerCase();
        const value = attribute.value.trim();
        if (attributeName.startsWith("on") || localName.startsWith("on")) {
          element.removeAttributeNode(attribute);
          continue;
        }
        if (localName === "base") {
          element.removeAttributeNode(attribute);
          continue;
        }
        if (localName === "href" || localName === "src") {
          if (!value.startsWith("#")) element.removeAttributeNode(attribute);
          continue;
        }
        if (
          (attributeName === "style" || value.toLowerCase().includes("url(")) &&
          !isSafeMermaidCss(value)
        ) {
          element.removeAttributeNode(attribute);
          continue;
        }
        if (
          localName !== "xmlns" &&
          attributeName !== "xmlns" &&
          !attributeName.startsWith("xmlns:") &&
          /\b(?:javascript|vbscript|data|file|https?):/iu.test(value)
        ) {
          element.removeAttributeNode(attribute);
        }
      }
    }

    const serialized = new XMLSerializer().serializeToString(root);
    const verified = new DOMParser().parseFromString(serialized, "image/svg+xml");
    if (verified.querySelector("parsererror")) return null;
    const verifiedRoot = verified.documentElement;
    return verifiedRoot instanceof SVGElement && String(verifiedRoot.localName).toLowerCase() === "svg"
      ? verifiedRoot
      : null;
  }

  function isSafeMermaidCss(value) {
    const css = String(value || "");
    if (
      css.includes("\\") ||
      css.includes("/*") ||
      css.includes("*/") ||
      css.includes("//") ||
      /javascript\s*:|expression\s*\(|@import\b/iu.test(css) ||
      /@font-face\b|\b(?:-webkit-)?image-set\s*\(|\bcross-fade\s*\(|\bpaint\s*\(/iu.test(css) ||
      /["']\s*\//u.test(css) ||
      /\b(?:blob|data|file|ftp|https?|vscode(?:-webview)?):/iu.test(css)
    ) {
      return false;
    }

    const urlPattern = /url\s*\(/giu;
    let match;
    while ((match = urlPattern.exec(css)) !== null) {
      const closingIndex = css.indexOf(")", urlPattern.lastIndex);
      if (closingIndex < 0) return false;
      let reference = css.slice(urlPattern.lastIndex, closingIndex).trim();
      if (
        (reference.startsWith('"') && reference.endsWith('"')) ||
        (reference.startsWith("'") && reference.endsWith("'"))
      ) {
        reference = reference.slice(1, -1).trim();
      } else if (reference.includes('"') || reference.includes("'")) {
        return false;
      }
      if (!/^#[A-Za-z0-9_.:-]+$/u.test(reference)) return false;
      urlPattern.lastIndex = closingIndex + 1;
    }
    return true;
  }

  // Preserve author colors unless an opaque sequence region fails light-theme contrast.
  function applyMermaidSequenceRegionContrast(svg, themeMode, rawDiagramType, rawSource) {
    if (
      !(svg instanceof SVGElement) ||
      (themeMode !== "light" && themeMode !== "highContrastLight") ||
      rawDiagramType !== "sequence"
    ) {
      return;
    }

    const authorColors = getMermaidSequenceAuthorRegionColors(rawSource);
    if (!(authorColors instanceof Set) || authorColors.size < 1) return;
    const regions = Array.from(svg.querySelectorAll("rect.rect[fill]"));
    if (regions.length < 1 || regions.length > MAX_MERMAID_SEQUENCE_REGIONS) return;

    const updates = [];
    for (const region of regions) {
      if (!(region instanceof Element)) return;
      const color = parseMermaidOpaqueRgbColor(region.getAttribute("fill"));
      if (!color || !authorColors.has(getMermaidRgbKey(color))) continue;
      const adjustedFill = getMermaidSequenceAdjustedRegionFill(color);
      if (adjustedFill) updates.push({ region, adjustedFill });
    }
    for (const update of updates) {
      update.region.setAttribute("fill", update.adjustedFill);
    }
  }

  function getMermaidSequenceAuthorRegionColors(rawSource) {
    if (typeof rawSource !== "string" || rawSource.length > MAX_MERMAID_SOURCE_LENGTH) return null;
    const colors = new Set();
    let regionCount = 0;
    for (const line of rawSource.replace(/\r\n?/gu, "\n").split("\n")) {
      const match = /^\s*(?:box|rect)\s+((?:#[0-9a-f]{3}(?:[0-9a-f]{3})?)|(?:rgb\(\s*[0-9]{1,3}\s*,\s*[0-9]{1,3}\s*,\s*[0-9]{1,3}\s*\)))(?=\s|$)/iu.exec(
        line,
      );
      if (!match) continue;
      regionCount += 1;
      if (regionCount > MAX_MERMAID_SEQUENCE_REGIONS) return null;
      const color = parseMermaidOpaqueRgbColor(match[1]);
      if (color) colors.add(getMermaidRgbKey(color));
    }
    return colors;
  }

  function parseMermaidOpaqueRgbColor(value) {
    const color = typeof value === "string" ? value.trim() : "";
    const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(color);
    if (hexMatch) {
      const hex = hexMatch[1];
      const normalized = hex.length === 3 ? hex.replace(/./gu, (digit) => `${digit}${digit}`) : hex;
      return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16));
    }

    const rgbMatch = /^rgb\(\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*,\s*([0-9]{1,3})\s*\)$/iu.exec(color);
    if (!rgbMatch) return null;
    const channels = rgbMatch.slice(1).map((channel) => Number.parseInt(channel, 10));
    return channels.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)
      ? channels
      : null;
  }

  function getMermaidRgbKey(color) {
    return color.join(",");
  }

  function getMermaidSequenceAdjustedRegionFill(color) {
    if (hasMermaidLightSequenceContrast(color)) return "";
    for (let authorColorPercent = 99; authorColorPercent >= 0; authorColorPercent -= 1) {
      const adjusted = color.map((channel) =>
        Math.round((channel * authorColorPercent + 255 * (100 - authorColorPercent)) / 100),
      );
      if (hasMermaidLightSequenceContrast(adjusted)) return formatMermaidRgbHex(adjusted);
    }
    return "#ffffff";
  }

  function hasMermaidLightSequenceContrast(color) {
    return (
      getMermaidContrastRatio(color, MERMAID_LIGHT_SEQUENCE_TEXT_RGB) >= MERMAID_MIN_TEXT_CONTRAST &&
      getMermaidContrastRatio(color, MERMAID_LIGHT_SEQUENCE_LINE_RGB) >= MERMAID_MIN_LINE_CONTRAST &&
      getMermaidContrastRatio(color, MERMAID_LIGHT_SEQUENCE_ACCENT_RGB) >= MERMAID_MIN_LINE_CONTRAST
    );
  }

  function getMermaidContrastRatio(left, right) {
    const leftLuminance = getMermaidRelativeLuminance(left);
    const rightLuminance = getMermaidRelativeLuminance(right);
    return (
      (Math.max(leftLuminance, rightLuminance) + 0.05) /
      (Math.min(leftLuminance, rightLuminance) + 0.05)
    );
  }

  function getMermaidRelativeLuminance(color) {
    const channels = color.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }

  function formatMermaidRgbHex(color) {
    return `#${color.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
  }

  function applyMermaidFlowchartPalette(svg, themeMode, rawSource, rawNodeRoles, rawRenderId) {
    if (!(svg instanceof SVGElement) || !isMermaidFlowchartSource(rawSource)) return;
    if (hasMermaidAuthorNodeStyling(rawSource)) return;

    const nodes = Array.from(svg.querySelectorAll("g.node"));
    if (nodes.length < 1 || nodes.length > MAX_MERMAID_PALETTE_NODES) return;
    const roleByDomKey = getValidMermaidFlowchartRoleMap(rawNodeRoles);
    if (roleByDomKey.size < 1) return;
    const renderId =
      typeof rawRenderId === "string" && /^chv-mermaid-[a-z0-9-]{1,96}$/u.test(rawRenderId)
        ? rawRenderId
        : "";
    if (!renderId) return;
    const palette = getMermaidFlowchartRolePalette(themeMode);
    const rules = [];
    let decoratedNodeCount = 0;
    for (const node of nodes) {
      const domKey = getMermaidFlowchartDomKey(node.getAttribute("id"), renderId);
      const role = roleByDomKey.get(domKey);
      if (!role) continue;
      node.classList.add(`chvMermaidRole-${role}`);
      decoratedNodeCount += 1;
    }
    if (decoratedNodeCount < 1) return;

    for (const [role, color] of Object.entries(palette)) {
      const className = `chvMermaidRole-${role}`;
      const shapeSelector = [
        `.${className} > .label-container`,
        `.${className} > rect`,
        `.${className} > polygon`,
        `.${className} > ellipse`,
        `.${className} > circle`,
        `.${className} > path`,
        `.${className} > g:not(.label) path`,
        `.${className} > g:not(.label) rect`,
        `.${className} > g:not(.label) polygon`,
        `.${className} > g:not(.label) ellipse`,
        `.${className} > g:not(.label) circle`,
      ].join(",\n");
      rules.push(
        `${shapeSelector} { fill: ${color.fill} !important; stroke: ${color.stroke} !important; stroke-width: ${color.strokeWidth}px !important; }`,
        `.${className} > .label text, .${className} > .label tspan, .${className} > text, .${className} > text tspan { fill: ${color.text} !important; }`,
      );
    }

    const style = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "style");
    style.setAttribute("data-chv-mermaid-palette", "true");
    style.textContent = rules.join("\n");
    svg.appendChild(style);
  }

  function getValidMermaidFlowchartRoleMap(value) {
    const allowedRoles = new Set(["data", "decision", "input-output", "process", "special", "terminal"]);
    if (!Array.isArray(value) || value.length > MAX_MERMAID_PALETTE_NODES) return new Map();
    const roles = new Map();
    for (const item of value) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return new Map();
      const domKey = typeof item.domKey === "string" ? item.domKey : "";
      const role = typeof item.role === "string" ? item.role : "";
      if (
        !domKey ||
        domKey.length > 4096 ||
        !/^flowchart-.+/u.test(domKey) ||
        !allowedRoles.has(role) ||
        roles.has(domKey)
      ) {
        return new Map();
      }
      roles.set(domKey, role);
    }
    return roles;
  }

  function getMermaidFlowchartDomKey(value, rawRenderId = "") {
    let domId = typeof value === "string" ? value : "";
    const renderId =
      typeof rawRenderId === "string" && /^chv-mermaid-[a-z0-9-]{1,96}$/u.test(rawRenderId)
        ? rawRenderId
        : "";
    if (renderId) {
      const renderPrefix = `${renderId}-`;
      if (domId.startsWith(renderPrefix)) domId = domId.slice(renderPrefix.length);
    }
    const match = /^(flowchart-.+)-\d+$/u.exec(domId);
    return match ? match[1] : "";
  }

  function isMermaidFlowchartSource(value) {
    return String(value || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .some((line) => /^\s*(?:flowchart(?:-elk)?|graph)\b/iu.test(line));
  }

  function hasMermaidAuthorNodeStyling(value) {
    const source = String(value || "").replace(/\r\n?/g, "\n");
    if (/:::[a-z_][a-z0-9_-]*/iu.test(source)) return true;
    return source
      .split(/[\n;]/u)
      .some((line) => /^\s*(?:classDef\b|class\s+\S+|style\s+\S+)/iu.test(line));
  }

  function getMermaidFlowchartRolePalette(themeMode) {
    const dark = themeMode === "dark" || themeMode === "highContrastDark";
    const highContrast = themeMode === "highContrastDark" || themeMode === "highContrastLight";
    const strokeWidth = highContrast ? 2.5 : 1.5;
    const colors = dark
      ? {
          terminal: ["#1d4ed8", "#93c5fd", "#f8fafc"],
          "input-output": ["#6d28d9", "#c4b5fd", "#faf5ff"],
          decision: ["#0f766e", "#5eead4", "#f0fdfa"],
          process: ["#155e75", "#67e8f9", "#ecfeff"],
          data: ["#92400e", "#fbbf24", "#fffbeb"],
          special: ["#4338ca", "#a5b4fc", "#eef2ff"],
        }
      : {
          terminal: ["#dbeafe", "#2563eb", "#172554"],
          "input-output": ["#ede9fe", "#7c3aed", "#2e1065"],
          decision: ["#ccfbf1", "#0f766e", "#042f2e"],
          process: ["#cffafe", "#0891b2", "#083344"],
          data: ["#fef3c7", "#d97706", "#451a03"],
          special: ["#e0e7ff", "#4f46e5", "#1e1b4b"],
        };
    return Object.fromEntries(
      Object.entries(colors).map(([role, [fill, stroke, text]]) => [
        role,
        { fill, stroke, strokeWidth, text },
      ]),
    );
  }

  function getMermaidThemeMode() {
    const classList = document.body.classList;
    if (classList.contains("vscode-high-contrast-light")) return "highContrastLight";
    if (classList.contains("vscode-high-contrast")) return "highContrastDark";
    if (classList.contains("vscode-dark")) return "dark";
    return "light";
  }

  function rerenderVisibleMermaidDiagrams() {
    const nextThemeMode = getActiveMermaidThemeMode();
    for (const diagramModel of mermaidModelsByKey.values()) {
      if (!diagramModel.block.isConnected) continue;
      const rect = diagramModel.block.getBoundingClientRect();
      const isNearViewport = rect.bottom >= -600 && rect.top <= window.innerHeight + 600;
      if (
        isNearViewport ||
        (mermaidPaneModel && mermaidPaneModel.key === diagramModel.key) ||
        !lazyMermaidObserver
      ) {
        void renderMermaidDiagram(diagramModel, { force: true });
      } else {
        deferMermaidDiagramRender(diagramModel, nextThemeMode);
      }
    }
  }

  function deferMermaidDiagramRender(diagramModel, themeMode) {
    diagramModel.renderToken += 1;
    diagramModel.state = "pending";
    diagramModel.renderedThemeMode = "";
    setMermaidSaveControlDisabled(diagramModel.saveControl, true);
    diagramModel.expandButton.disabled = true;
    if (!(diagramModel.svg instanceof SVGElement)) {
      diagramModel.status.textContent = i18n.mermaidLoading || localization.defaults.mermaidLoading;
      setMermaidSurfaceTheme(diagramModel.viewport, themeMode);
      setMermaidViewportAccessibility(diagramModel.viewport, "status");
      diagramModel.viewport.replaceChildren(diagramModel.status);
    }
    lazyMermaidObserver.observe(diagramModel.block);
  }

  function isMermaidPaneOpen() {
    return (
      mermaidPaneModel != null &&
      mermaidPaneRootEl instanceof HTMLElement &&
      mermaidPaneRootEl.hidden === false
    );
  }

  function revealMermaidSourceDiagram(diagramModel) {
    const messageIndex = Number(diagramModel && diagramModel.messageIndex);
    const diagramKey = typeof diagramModel?.key === "string" ? diagramModel.key : "";
    if (!diagramKey) return;

    let target = mermaidModelsByKey.get(diagramKey)?.block;
    if (
      (!(target instanceof HTMLElement) || !target.isConnected) &&
      Number.isSafeInteger(messageIndex) &&
      messageIndex >= 1
    ) {
      ensureTurnExpandedForReveal(getTurnIdForMessageIndex(messageIndex), { render: false });
      expandMessageForReveal(messageIndex);
      render();
      const nextTarget = mermaidModelsByKey.get(diagramKey)?.block;
      target =
        nextTarget instanceof HTMLElement && nextTarget.isConnected
          ? nextTarget
          : document.getElementById(`msg-${messageIndex}`);
    }
    if (!(target instanceof HTMLElement) || !target.isConnected) return;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!target.isConnected) return;
        clearHighlights();
        target.classList.add("highlight");
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        const root = getScrollRoot();
        if (root instanceof HTMLElement) {
          const rootRect = root.getBoundingClientRect();
          const targetRect = target.getBoundingClientRect();
          const nextTop =
            root.scrollTop +
            targetRect.top -
            rootRect.top -
            (root.clientHeight - targetRect.height) / 2;
          root.scrollTo({ top: Math.max(0, Math.round(nextTop)), behavior });
        } else {
          target.scrollIntoView({ behavior, block: "center", inline: "nearest" });
        }
        setTimeout(() => {
          target.classList.remove("highlight");
        }, 1800);
      });
    });
  }

  function openMermaidPane(diagramModel, returnFocus) {
    if (
      !diagramModel ||
      diagramModel.state !== "ready" ||
      !(diagramModel.svg instanceof SVGElement) ||
      !(mermaidPaneRootEl instanceof HTMLElement)
    ) {
      return;
    }

    hideTurnQuotaTooltip();
    if (branchOverlayOpen) closeBranchOverlay({ restoreFocus: false, restorePageSearch: false });
    if (agentRunsOverlayOpen) closeAgentRunsOverlay({ restoreFocus: false });
    if (isImagePreviewOpen()) closeImagePreview();
    if (isPageSearchOpen()) closePageSearch();
    mermaidPaneModel = diagramModel;
    mermaidPaneReturnFocus = returnFocus instanceof HTMLElement ? returnFocus : document.activeElement;
    mermaidPaneScale = 1;
    mermaidPaneScrollLeft = 0;
    mermaidPaneScrollTop = 0;
    mermaidPaneRootEl.hidden = false;
    mermaidPaneRootEl.setAttribute("role", "complementary");
    mermaidPaneRootEl.setAttribute("aria-label", i18n.mermaidPaneTitle || localization.defaults.mermaidPaneTitle);
    document.body.classList.add("mermaidPaneOpen");
    applyMermaidPaneWidth();
    renderMermaidPane({ preserveViewport: false });
  }

  function closeMermaidPane(options = {}) {
    if (!(mermaidPaneRootEl instanceof HTMLElement)) return;
    const returnFocus = mermaidPaneReturnFocus;
    closeMermaidSaveMenu();
    cancelMermaidPaneResize(mermaidPaneResizeState != null);
    cancelMermaidPanePointer();
    cancelMermaidPaneWidthAnchorRestore();
    mermaidPaneRootEl.hidden = true;
    mermaidPaneRootEl.replaceChildren();
    document.body.classList.remove("mermaidPaneOpen");
    mermaidPaneModel = null;
    mermaidPaneReturnFocus = null;
    mermaidPaneStageEl = null;
    mermaidPaneScalerEl = null;
    mermaidPaneCanvasEl = null;
    mermaidPaneSaveControl = null;
    mermaidPaneRootEl.onkeydown = null;
    scheduleMermaidInlineOverflowUpdate();
    if (options.restoreFocus !== false && returnFocus instanceof HTMLElement && returnFocus.isConnected) {
      returnFocus.focus();
    }
  }

  function syncMermaidPaneAfterTimelineRender() {
    if (!isMermaidPaneOpen() || !mermaidPaneModel) return;
    const nextModel = mermaidModelsByKey.get(mermaidPaneModel.key);
    if (!nextModel) {
      closeMermaidPane({ restoreFocus: false });
      return;
    }
    if (nextModel.state === "ready" && nextModel.svg instanceof SVGElement) {
      mermaidPaneModel = nextModel;
      renderMermaidPane({ preserveViewport: true });
    }
  }

  function renderMermaidPane(options = {}) {
    if (
      !mermaidPaneModel ||
      !(mermaidPaneModel.svg instanceof SVGElement) ||
      !(mermaidPaneRootEl instanceof HTMLElement)
    ) {
      return;
    }

    const preserveViewport = options.preserveViewport === true;
    const root = mermaidPaneRootEl;
    const activeElement = document.activeElement;
    const focusAction =
      activeElement instanceof HTMLElement && root.contains(activeElement)
        ? String(activeElement.dataset.mermaidPaneAction || "")
        : "";
    if (preserveViewport) rememberMermaidPaneViewport();
    closeMermaidSaveMenu();
    if (mermaidPaneResizeState) cancelMermaidPaneResize(true);
    cancelMermaidPanePointer();
    root.replaceChildren();
    root.onkeydown = handleMermaidPaneKeydown;
    mermaidPaneSaveControl = null;

    const resizeHandle = el("div", {
      className: "mermaidPaneResizeHandle",
      role: "separator",
      "aria-orientation": "vertical",
      "aria-label": i18n.mermaidResize || localization.defaults.mermaidResize,
      tabindex: "0",
    });
    resizeHandle.dataset.mermaidPaneAction = "resize";
    wireMermaidPaneResizeHandle(resizeHandle);
    root.appendChild(resizeHandle);

    const header = el("div", { className: "mermaidPaneHeader" });
    const title = el("div", { className: "mermaidPaneTitle" });
    title.textContent = i18n.mermaidPaneTitle || localization.defaults.mermaidPaneTitle;
    header.appendChild(title);
    const controls = el("div", {
      className: "mermaidPaneControls",
      role: "toolbar",
      "aria-label": i18n.mermaidPaneTitle || localization.defaults.mermaidPaneTitle,
    });

    const revealButton = createMermaidActionButton(
      BRANCH_CENTER_ICON_SVG,
      i18n.mermaidReveal || localization.defaults.mermaidReveal,
    );
    revealButton.dataset.mermaidPaneAction = "reveal";
    revealButton.disabled = typeof mermaidPaneModel.key !== "string" || !mermaidPaneModel.key;
    revealButton.addEventListener("click", () => {
      revealMermaidSourceDiagram(mermaidPaneModel);
    });
    const fitButton = createMermaidActionButton(BRANCH_FIT_ICON_SVG, i18n.mermaidFit || localization.defaults.mermaidFit);
    fitButton.dataset.mermaidPaneAction = "fit";
    fitButton.addEventListener("click", () => fitMermaidPaneDiagram());
    const zoomOutButton = createMermaidActionButton(BRANCH_ZOOM_OUT_ICON_SVG, i18n.mermaidZoomOut || localization.defaults.mermaidZoomOut);
    zoomOutButton.classList.add("mermaidPaneZoomOutButton");
    zoomOutButton.dataset.mermaidPaneAction = "zoomOut";
    zoomOutButton.addEventListener("click", () => zoomMermaidPane(-MERMAID_PANE_ZOOM_STEP));
    const zoomInButton = createMermaidActionButton(BRANCH_ZOOM_IN_ICON_SVG, i18n.mermaidZoomIn || localization.defaults.mermaidZoomIn);
    zoomInButton.classList.add("mermaidPaneZoomInButton");
    zoomInButton.dataset.mermaidPaneAction = "zoomIn";
    zoomInButton.addEventListener("click", () => zoomMermaidPane(MERMAID_PANE_ZOOM_STEP));
    const copyButton = createMermaidActionButton(
      COPY_ICON_SVG,
      i18n.mermaidCopySource || localization.defaults.mermaidCopySource,
    );
    copyButton.dataset.mermaidPaneAction = "copy";
    copyButton.addEventListener("click", () => {
      if (mermaidPaneModel) vscode.postMessage({ type: "copy", text: mermaidPaneModel.source });
    });

    const themeToggle = createMermaidThemeToggle();
    themeToggle.dataset.mermaidPaneAction = "theme";
    const saveControl = createMermaidSaveControl(mermaidPaneModel);
    saveControl.primaryButton.dataset.mermaidPaneAction = "save";
    saveControl.menuButton.dataset.mermaidPaneAction = "saveMenu";
    mermaidPaneSaveControl = saveControl;
    const closeButton = createMermaidActionButton(CLOSE_ICON_SVG, i18n.mermaidClose || localization.defaults.mermaidClose);
    closeButton.dataset.mermaidPaneAction = "close";
    closeButton.addEventListener("click", () => closeMermaidPane());
    controls.append(
      revealButton,
      fitButton,
      zoomOutButton,
      zoomInButton,
      themeToggle,
      copyButton,
      saveControl.element,
      closeButton,
    );
    header.appendChild(controls);
    root.appendChild(header);

    const stage = el("div", {
      className: "mermaidPaneStage",
      role: "region",
      "aria-label": i18n.mermaidLabel || localization.defaults.mermaidLabel,
      tabindex: "0",
    });
    setMermaidSurfaceTheme(stage, mermaidPaneModel.renderedThemeMode);
    const scaler = el("div", { className: "mermaidPaneScaler" });
    const canvas = el("div", { className: "mermaidPaneCanvas" });
    const svg = mermaidPaneModel.svg.cloneNode(true);
    const dimensions = getMermaidSvgDimensions(svg);
    svg.classList.add("mermaidPaneSvg");
    svg.setAttribute("width", String(dimensions.width));
    svg.setAttribute("height", String(dimensions.height));
    canvas.dataset.mermaidWidth = String(dimensions.width);
    canvas.dataset.mermaidHeight = String(dimensions.height);
    canvas.appendChild(svg);
    scaler.appendChild(canvas);
    stage.appendChild(scaler);
    root.appendChild(stage);
    mermaidPaneStageEl = stage;
    mermaidPaneScalerEl = scaler;
    mermaidPaneCanvasEl = canvas;
    applyMermaidPaneScale();
    wireMermaidPaneStage(stage);
    if (focusAction) {
      const focusTarget = root.querySelector(
        `[data-mermaid-pane-action="${cssEscape(focusAction)}"]`,
      );
      if (focusTarget instanceof HTMLElement) focusTarget.focus({ preventScroll: true });
    }
    if (preserveViewport) {
      requestAnimationFrame(() => restoreMermaidPaneViewport());
    } else {
      requestAnimationFrame(() => fitMermaidPaneDiagram());
    }
  }

  function handleMermaidPaneKeydown(event) {
    const eventTarget = event.target instanceof Element ? event.target : null;
    const activeTarget = document.activeElement instanceof Element ? document.activeElement : null;
    if (
      !isMermaidPaneOpen() ||
      event.ctrlKey === true ||
      event.metaKey === true ||
      event.altKey === true ||
      isTextInputElement(eventTarget) ||
      isTextInputElement(activeTarget)
    ) {
      return false;
    }
    const action = getMermaidPaneZoomKeyAction(event);
    if (!action) return false;
    event.preventDefault();
    event.stopPropagation();
    if (action === "in") {
      zoomMermaidPane(MERMAID_PANE_ZOOM_STEP);
      return true;
    }
    if (action === "out") {
      zoomMermaidPane(-MERMAID_PANE_ZOOM_STEP);
      return true;
    }
    resetMermaidPaneScale();
    return true;
  }

  function getMermaidPaneZoomKeyAction(event) {
    let key = typeof event?.key === "string" ? event.key : "";
    try {
      key = key.normalize("NFKC");
    } catch {
      key = "";
    }
    if (key === "+" || key === "=" || key === "Add") return "in";
    if ((key === "-" || key === "Subtract") && event?.shiftKey !== true) return "out";
    if (key === "0" && event?.shiftKey !== true) return "reset";

    const code = typeof event?.code === "string" ? event.code : "";
    if (code === "Equal" || code === "NumpadAdd") return "in";
    if (code === "Semicolon" && event?.shiftKey === true) return "in";
    if ((code === "Minus" || code === "NumpadSubtract") && event?.shiftKey !== true) return "out";
    if ((code === "Digit0" || code === "Numpad0") && event?.shiftKey !== true) return "reset";
    if (code && code !== "Unidentified") return "";

    const keyCode = Number(event?.keyCode || event?.which);
    if (keyCode === 107 || (keyCode === 187 && event?.shiftKey === true)) return "in";
    if ((keyCode === 189 || keyCode === 109) && event?.shiftKey !== true) return "out";
    if ((keyCode === 48 || keyCode === 96) && event?.shiftKey !== true) return "reset";
    return "";
  }

  function wireMermaidPaneStage(stage) {
    stage.addEventListener(
      "scroll",
      () => {
        rememberMermaidPaneViewport();
      },
      { passive: true },
    );
    stage.addEventListener(
      "wheel",
      (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
        if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return;
        event.preventDefault();
        zoomMermaidPane(
          event.deltaY < 0 ? MERMAID_PANE_ZOOM_STEP : -MERMAID_PANE_ZOOM_STEP,
          { clientX: event.clientX, clientY: event.clientY },
        );
      },
      { passive: false },
    );
    stage.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      const rect = stage.getBoundingClientRect();
      if (event.clientX - rect.left >= stage.clientWidth || event.clientY - rect.top >= stage.clientHeight) {
        return;
      }
      if (document.activeElement !== stage) stage.focus({ preventScroll: true });
      mermaidPanePointerState = {
        pointerId: event.pointerId,
        stage,
        startX: event.clientX,
        startY: event.clientY,
        startScrollLeft: stage.scrollLeft,
        startScrollTop: stage.scrollTop,
        dragging: false,
      };
    });
    stage.addEventListener("pointermove", (event) => {
      const pointerState = mermaidPanePointerState;
      if (
        !pointerState ||
        pointerState.pointerId !== event.pointerId ||
        pointerState.stage !== stage
      ) {
        return;
      }
      const deltaX = event.clientX - pointerState.startX;
      const deltaY = event.clientY - pointerState.startY;
      if (!pointerState.dragging && Math.hypot(deltaX, deltaY) < DIAGRAM_PAN_THRESHOLD_PX) return;
      if (!pointerState.dragging) {
        pointerState.dragging = true;
        stage.classList.add("panning");
        stage.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      stage.scrollLeft = pointerState.startScrollLeft - deltaX;
      stage.scrollTop = pointerState.startScrollTop - deltaY;
    });
    const finishPointer = (event, suppressClick) => {
      const pointerState = mermaidPanePointerState;
      if (
        !pointerState ||
        pointerState.pointerId !== event.pointerId ||
        pointerState.stage !== stage
      ) {
        return;
      }
      const dragged = pointerState.dragging;
      cancelMermaidPanePointer();
      if (!dragged || !suppressClick) return;
      mermaidPaneSuppressNextClick = true;
      setTimeout(() => {
        mermaidPaneSuppressNextClick = false;
      }, 0);
    };
    stage.addEventListener("pointerup", (event) => finishPointer(event, true));
    stage.addEventListener("pointercancel", (event) => finishPointer(event, false));
    stage.addEventListener("lostpointercapture", (event) => finishPointer(event, false));
    stage.addEventListener("pointerleave", (event) => {
      const pointerState = mermaidPanePointerState;
      if (
        pointerState &&
        !pointerState.dragging &&
        pointerState.pointerId === event.pointerId &&
        pointerState.stage === stage
      ) {
        mermaidPanePointerState = null;
      }
    });
    stage.addEventListener(
      "click",
      (event) => {
        if (!mermaidPaneSuppressNextClick) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        mermaidPaneSuppressNextClick = false;
      },
      true,
    );
  }

  function cancelMermaidPanePointer() {
    const pointerState = mermaidPanePointerState;
    mermaidPanePointerState = null;
    const stage = pointerState && pointerState.stage;
    if (stage instanceof HTMLElement) stage.classList.remove("panning");
    if (
      pointerState &&
      stage instanceof HTMLElement &&
      stage.hasPointerCapture(pointerState.pointerId)
    ) {
      stage.releasePointerCapture(pointerState.pointerId);
    }
  }

  function zoomMermaidPane(delta, anchorPoint = null) {
    setMermaidPaneScale(mermaidPaneScale + Number(delta || 0), anchorPoint);
  }

  function setMermaidPaneScale(value, anchorPoint = null) {
    if (!(mermaidPaneStageEl instanceof HTMLElement) || !(mermaidPaneCanvasEl instanceof HTMLElement)) return;
    const previousScale = mermaidPaneScale;
    const nextScale = Math.max(MIN_MERMAID_PANE_SCALE, Math.min(MAX_MERMAID_PANE_SCALE, Number(value)));
    if (!Number.isFinite(nextScale) || nextScale === previousScale) return;

    const stageRect = mermaidPaneStageEl.getBoundingClientRect();
    const canvasRect = mermaidPaneCanvasEl.getBoundingClientRect();
    const requestedClientX = Number(anchorPoint?.clientX);
    const requestedClientY = Number(anchorPoint?.clientY);
    const anchorClientX = Number.isFinite(requestedClientX)
      ? Math.max(stageRect.left, Math.min(stageRect.left + mermaidPaneStageEl.clientWidth, requestedClientX))
      : stageRect.left + mermaidPaneStageEl.clientWidth / 2;
    const anchorClientY = Number.isFinite(requestedClientY)
      ? Math.max(stageRect.top, Math.min(stageRect.top + mermaidPaneStageEl.clientHeight, requestedClientY))
      : stageRect.top + mermaidPaneStageEl.clientHeight / 2;
    const diagramX = (anchorClientX - canvasRect.left) / previousScale;
    const diagramY = (anchorClientY - canvasRect.top) / previousScale;

    mermaidPaneScale = nextScale;
    applyMermaidPaneScale();

    const nextCanvasRect = mermaidPaneCanvasEl.getBoundingClientRect();
    mermaidPaneStageEl.scrollLeft += nextCanvasRect.left + diagramX * nextScale - anchorClientX;
    mermaidPaneStageEl.scrollTop += nextCanvasRect.top + diagramY * nextScale - anchorClientY;
    rememberMermaidPaneViewport();
  }

  function resetMermaidPaneScale() {
    if (!(mermaidPaneStageEl instanceof HTMLElement)) return;
    mermaidPaneScale = 1;
    applyMermaidPaneScale();
    centerMermaidPaneViewport();
  }

  function fitMermaidPaneDiagram() {
    if (!(mermaidPaneStageEl instanceof HTMLElement) || !(mermaidPaneCanvasEl instanceof HTMLElement)) return;
    const dimensions = getMermaidPaneNaturalDimensions();
    if (!dimensions || mermaidPaneStageEl.clientWidth <= 0 || mermaidPaneStageEl.clientHeight <= 0) return;
    const padding = 32;
    mermaidPaneScale = Math.max(
      MIN_MERMAID_PANE_SCALE,
      Math.min(
        4,
        (mermaidPaneStageEl.clientWidth - padding) / dimensions.width,
        (mermaidPaneStageEl.clientHeight - padding) / dimensions.height,
      ),
    );
    applyMermaidPaneScale();
    centerMermaidPaneViewport();
  }

  function centerMermaidPaneViewport() {
    if (!(mermaidPaneStageEl instanceof HTMLElement)) return;
    mermaidPaneStageEl.scrollLeft = Math.max(
      0,
      (mermaidPaneStageEl.scrollWidth - mermaidPaneStageEl.clientWidth) / 2,
    );
    mermaidPaneStageEl.scrollTop = Math.max(
      0,
      (mermaidPaneStageEl.scrollHeight - mermaidPaneStageEl.clientHeight) / 2,
    );
    rememberMermaidPaneViewport();
  }

  function applyMermaidPaneScale() {
    if (
      !(mermaidPaneScalerEl instanceof HTMLElement) ||
      !(mermaidPaneCanvasEl instanceof HTMLElement)
    ) {
      return;
    }
    const dimensions = getMermaidPaneNaturalDimensions();
    const svg = mermaidPaneCanvasEl.querySelector(".mermaidPaneSvg");
    if (!dimensions || !(svg instanceof SVGElement)) return;
    mermaidPaneScale = Math.max(
      MIN_MERMAID_PANE_SCALE,
      Math.min(MAX_MERMAID_PANE_SCALE, mermaidPaneScale),
    );
    mermaidPaneCanvasEl.style.width = `${Math.ceil(dimensions.width * mermaidPaneScale)}px`;
    mermaidPaneCanvasEl.style.height = `${Math.ceil(dimensions.height * mermaidPaneScale)}px`;
    svg.style.transform = `scale(${mermaidPaneScale})`;
    updateMermaidPaneZoomControlsDisabledState();
  }

  function getMermaidPaneNaturalDimensions() {
    if (!(mermaidPaneCanvasEl instanceof HTMLElement)) return null;
    const width = Number(mermaidPaneCanvasEl.dataset.mermaidWidth);
    const height = Number(mermaidPaneCanvasEl.dataset.mermaidHeight);
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
      return null;
    }
    return { width, height };
  }

  function rememberMermaidPaneViewport() {
    if (!(mermaidPaneStageEl instanceof HTMLElement)) return;
    mermaidPaneScrollLeft = mermaidPaneStageEl.scrollLeft;
    mermaidPaneScrollTop = mermaidPaneStageEl.scrollTop;
  }

  function restoreMermaidPaneViewport() {
    if (!(mermaidPaneStageEl instanceof HTMLElement)) return;
    applyMermaidPaneScale();
    mermaidPaneStageEl.scrollLeft = Math.max(0, mermaidPaneScrollLeft);
    mermaidPaneStageEl.scrollTop = Math.max(0, mermaidPaneScrollTop);
    rememberMermaidPaneViewport();
  }

  function updateMermaidPaneZoomControlsDisabledState() {
    if (!(mermaidPaneRootEl instanceof HTMLElement)) return;
    const zoomOut = mermaidPaneRootEl.querySelector(".mermaidPaneZoomOutButton");
    const zoomIn = mermaidPaneRootEl.querySelector(".mermaidPaneZoomInButton");
    if (zoomOut instanceof HTMLButtonElement) {
      zoomOut.disabled = mermaidPaneScale <= MIN_MERMAID_PANE_SCALE + 0.000001;
    }
    if (zoomIn instanceof HTMLButtonElement) {
      zoomIn.disabled = mermaidPaneScale >= MAX_MERMAID_PANE_SCALE - 0.000001;
    }
  }

  function wireMermaidPaneResizeHandle(handle) {
    handle.addEventListener("pointerdown", (event) => {
      if (!(mermaidPaneRootEl instanceof HTMLElement)) return;
      event.preventDefault();
      event.stopPropagation();
      mermaidPaneResizeState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startWidth: mermaidPaneRootEl.getBoundingClientRect().width,
      };
      handle.setPointerCapture(event.pointerId);
      document.body.classList.add("mermaidPaneResizing");
    });
    handle.addEventListener("pointermove", (event) => {
      if (!mermaidPaneResizeState || mermaidPaneResizeState.pointerId !== event.pointerId) return;
      event.preventDefault();
      mermaidPaneWidth = clampMermaidPaneWidth(
        mermaidPaneResizeState.startWidth + (mermaidPaneResizeState.startX - event.clientX),
      );
      applyMermaidPaneWidth();
    });
    const finishResize = (event) => {
      if (!mermaidPaneResizeState || mermaidPaneResizeState.pointerId !== event.pointerId) return;
      cancelMermaidPaneResize(true);
    };
    handle.addEventListener("pointerup", finishResize);
    handle.addEventListener("pointercancel", finishResize);
    handle.addEventListener("dblclick", (event) => {
      event.preventDefault();
      mermaidPaneWidth = DEFAULT_MERMAID_PANE_WIDTH;
      applyMermaidPaneWidth();
      persistMermaidPaneWidth();
    });
    handle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? 1 : -1;
      mermaidPaneWidth = clampMermaidPaneWidth(
        (mermaidPaneRootEl instanceof HTMLElement
          ? mermaidPaneRootEl.getBoundingClientRect().width
          : DEFAULT_MERMAID_PANE_WIDTH) +
          direction * 24,
      );
      applyMermaidPaneWidth();
      persistMermaidPaneWidth();
    });
  }

  function normalizeMermaidPaneWidth(value) {
    const width = Number(value);
    if (!Number.isFinite(width) || width <= 0) return null;
    return Math.min(100000, Math.max(MIN_MERMAID_PANE_WIDTH, Math.round(width)));
  }

  function clampMermaidPaneWidth(value) {
    const available = Math.max(1, Math.floor(window.innerWidth * 0.78));
    const minimum = Math.min(MIN_MERMAID_PANE_WIDTH, available);
    const width = Number(value);
    if (!Number.isFinite(width)) return Math.min(DEFAULT_MERMAID_PANE_WIDTH, available);
    return Math.max(minimum, Math.min(Math.round(width), available));
  }

  function applyMermaidPaneWidth() {
    const viewportAnchor = mermaidPanePendingWidthAnchor || captureMermaidPaneViewportCenter();
    const width =
      window.innerWidth <= 700
        ? window.innerWidth
        : clampMermaidPaneWidth(mermaidPaneWidth || DEFAULT_MERMAID_PANE_WIDTH);
    document.documentElement.style.setProperty("--chv-mermaid-pane-width", `${Math.max(1, width)}px`);
    if (viewportAnchor) scheduleMermaidPaneWidthAnchorRestore(viewportAnchor);
    scheduleMermaidInlineOverflowUpdate();
  }

  function captureMermaidPaneViewportCenter() {
    if (
      !isMermaidPaneOpen() ||
      !(mermaidPaneStageEl instanceof HTMLElement) ||
      !(mermaidPaneCanvasEl instanceof HTMLElement) ||
      !Number.isFinite(mermaidPaneScale) ||
      mermaidPaneScale <= 0
    ) {
      return null;
    }
    const stageRect = mermaidPaneStageEl.getBoundingClientRect();
    const canvasRect = mermaidPaneCanvasEl.getBoundingClientRect();
    if (mermaidPaneStageEl.clientWidth <= 0 || mermaidPaneStageEl.clientHeight <= 0) return null;
    return {
      diagramX: (stageRect.left + mermaidPaneStageEl.clientWidth / 2 - canvasRect.left) / mermaidPaneScale,
      diagramY: (stageRect.top + mermaidPaneStageEl.clientHeight / 2 - canvasRect.top) / mermaidPaneScale,
    };
  }

  function scheduleMermaidPaneWidthAnchorRestore(anchor) {
    if (!anchor || !Number.isFinite(anchor.diagramX) || !Number.isFinite(anchor.diagramY)) return;
    mermaidPanePendingWidthAnchor = anchor;
    if (mermaidPaneWidthAnchorFrame) cancelAnimationFrame(mermaidPaneWidthAnchorFrame);
    mermaidPaneWidthAnchorFrame = requestAnimationFrame(() => {
      mermaidPaneWidthAnchorFrame = 0;
      const pendingAnchor = mermaidPanePendingWidthAnchor;
      mermaidPanePendingWidthAnchor = null;
      restoreMermaidPaneViewportCenter(pendingAnchor);
    });
  }

  function restoreMermaidPaneViewportCenter(anchor) {
    if (
      !anchor ||
      !(mermaidPaneStageEl instanceof HTMLElement) ||
      !(mermaidPaneCanvasEl instanceof HTMLElement)
    ) {
      return;
    }
    const stageRect = mermaidPaneStageEl.getBoundingClientRect();
    const canvasRect = mermaidPaneCanvasEl.getBoundingClientRect();
    const targetClientX = stageRect.left + mermaidPaneStageEl.clientWidth / 2;
    const targetClientY = stageRect.top + mermaidPaneStageEl.clientHeight / 2;
    mermaidPaneStageEl.scrollLeft += canvasRect.left + anchor.diagramX * mermaidPaneScale - targetClientX;
    mermaidPaneStageEl.scrollTop += canvasRect.top + anchor.diagramY * mermaidPaneScale - targetClientY;
    rememberMermaidPaneViewport();
  }

  function cancelMermaidPaneWidthAnchorRestore() {
    if (mermaidPaneWidthAnchorFrame) cancelAnimationFrame(mermaidPaneWidthAnchorFrame);
    mermaidPaneWidthAnchorFrame = 0;
    mermaidPanePendingWidthAnchor = null;
  }

  function cancelMermaidPaneResize(persist) {
    const resizeState = mermaidPaneResizeState;
    mermaidPaneResizeState = null;
    document.body.classList.remove("mermaidPaneResizing");
    const handle = mermaidPaneRootEl && mermaidPaneRootEl.querySelector(".mermaidPaneResizeHandle");
    if (
      resizeState &&
      handle instanceof HTMLElement &&
      handle.hasPointerCapture(resizeState.pointerId)
    ) {
      handle.releasePointerCapture(resizeState.pointerId);
    }
    if (persist) persistMermaidPaneWidth();
  }

  function persistMermaidPaneWidth() {
    if (typeof vscode.setState !== "function") return;
    webviewState = {
      ...(webviewState && typeof webviewState === "object" ? webviewState : {}),
      mermaidPaneWidth,
    };
    vscode.setState(webviewState);
  }

  async function requestMermaidSave(diagramModel, format) {
    if (
      !diagramModel ||
      diagramModel.state !== "ready" ||
      !(diagramModel.svg instanceof SVGElement) ||
      (format !== "svg" && format !== "png" && format !== "mmd")
    ) {
      showToast(i18n.mermaidExportFailed || localization.defaults.mermaidExportFailed);
      return;
    }

    try {
      let payload;
      const sourceSvg = diagramModel.svg;
      const renderedThemeMode = normalizeMermaidRenderedThemeMode(diagramModel.renderedThemeMode);
      if (format === "mmd") {
        payload = diagramModel.source;
      } else {
        if (!renderedThemeMode) throw new Error("Invalid Mermaid theme.");
        const svgText = serializeMermaidSvgForExport(sourceSvg, renderedThemeMode);
        if (!svgText) throw new Error("Invalid Mermaid SVG.");
        if (new TextEncoder().encode(svgText).byteLength > MAX_MERMAID_SVG_BYTES) {
          throw new Error("Mermaid SVG is too large.");
        }
        payload =
          format === "png"
            ? await renderMermaidSvgToPngDataUri(svgText, sourceSvg, renderedThemeMode)
            : svgText;
      }
      if (!diagramModel.fsPath || typeof payload !== "string" || !payload) {
        throw new Error("Invalid Mermaid export.");
      }
      vscode.postMessage({
        type: "saveMermaid",
        fsPath: diagramModel.fsPath,
        diagramOrdinal: diagramModel.diagramOrdinal,
        diagramScope: diagramModel.diagramScope,
        diagramScopeNumber: diagramModel.diagramScopeNumber,
        format,
        payload,
      });
    } catch {
      showToast(i18n.mermaidExportFailed || localization.defaults.mermaidExportFailed);
    }
  }

  function serializeMermaidSvgForExport(sourceSvg, renderedThemeMode) {
    if (!(sourceSvg instanceof SVGElement)) return "";
    const backgroundColor = getMermaidExportBackground(renderedThemeMode);
    if (!backgroundColor) return "";
    const clone = sourceSvg.cloneNode(true);
    if (!(clone instanceof SVGElement)) return "";
    const dimensions = getMermaidSvgDimensions(clone);
    const viewBox = getMermaidSvgViewBox(clone, dimensions);
    clone.classList.remove("mermaidSvg", "mermaidPaneSvg");
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(Math.ceil(dimensions.width)));
    clone.setAttribute("height", String(Math.ceil(dimensions.height)));
    clone.setAttribute("viewBox", `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`);

    const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    background.setAttribute("x", String(viewBox.x));
    background.setAttribute("y", String(viewBox.y));
    background.setAttribute("width", String(viewBox.width));
    background.setAttribute("height", String(viewBox.height));
    background.setAttribute("fill", backgroundColor);
    clone.insertBefore(background, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  }

  function getMermaidExportBackground(renderedThemeMode) {
    const variant = getMermaidThemeVariant(renderedThemeMode);
    if (variant === "light") return "#ffffff";
    if (variant === "dark") return "#0f172a";
    return "";
  }

  function getMermaidSvgDimensions(svg) {
    const viewBox = getMermaidSvgViewBox(svg);
    const rawWidth = viewBox && viewBox.width > 0 ? viewBox.width : parseMermaidSvgLength(svg.getAttribute("width"));
    const rawHeight = viewBox && viewBox.height > 0 ? viewBox.height : parseMermaidSvgLength(svg.getAttribute("height"));
    const width = Math.max(1, rawWidth || 800);
    const height = Math.max(1, rawHeight || 600);
    const scale = Math.min(
      1,
      MAX_MERMAID_DISPLAY_DIMENSION / width,
      MAX_MERMAID_DISPLAY_DIMENSION / height,
      Math.sqrt(MAX_MERMAID_DISPLAY_PIXELS / (width * height)),
    );
    return {
      width: Math.max(1, width * scale),
      height: Math.max(1, height * scale),
    };
  }

  function getMermaidSvgViewBox(svg, fallbackDimensions) {
    const raw = String(svg && svg.getAttribute("viewBox") ? svg.getAttribute("viewBox") : "").trim();
    const parts = raw.split(/[\s,]+/u).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
    if (!fallbackDimensions) return null;
    return { x: 0, y: 0, width: fallbackDimensions.width, height: fallbackDimensions.height };
  }

  function parseMermaidSvgLength(value) {
    const match = String(value || "").trim().match(/^([0-9]+(?:\.[0-9]+)?)(?:px)?$/u);
    if (!match) return 0;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  async function renderMermaidSvgToPngDataUri(svgText, sourceSvg, renderedThemeMode) {
    const backgroundColor = getMermaidExportBackground(renderedThemeMode);
    if (!backgroundColor) throw new Error("Invalid Mermaid theme.");
    const natural = getMermaidSvgDimensions(sourceSvg);
    let scale = Math.min(
      2,
      MAX_MERMAID_PNG_DIMENSION / natural.width,
      MAX_MERMAID_PNG_DIMENSION / natural.height,
      Math.sqrt(MAX_MERMAID_PNG_PIXELS / (natural.width * natural.height)),
    );
    if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    const width = Math.max(1, Math.min(MAX_MERMAID_PNG_DIMENSION, Math.round(natural.width * scale)));
    const height = Math.max(1, Math.min(MAX_MERMAID_PNG_DIMENSION, Math.round(natural.height * scale)));
    if (width * height > MAX_MERMAID_PNG_PIXELS) throw new Error("Mermaid PNG is too large.");

    const svgDataUri = await readBlobAsDataUri(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
    const image = await loadMermaidExportImage(svgDataUri);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas is unavailable.");
    context.fillStyle = backgroundColor;
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    const dataUri = canvas.toDataURL("image/png");
    const encoded = dataUri.startsWith("data:image/png;base64,")
      ? dataUri.slice("data:image/png;base64,".length)
      : "";
    if (!encoded || encoded.length > Math.ceil((MAX_MERMAID_PNG_BYTES * 4) / 3) + 4) {
      throw new Error("Mermaid PNG is too large.");
    }
    return dataUri;
  }

  function readBlobAsDataUri(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read Mermaid SVG."));
      reader.onload = () =>
        typeof reader.result === "string"
          ? resolve(reader.result)
          : reject(new Error("Could not read Mermaid SVG."));
      reader.readAsDataURL(blob);
    });
  }

  function loadMermaidExportImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const timeoutId = setTimeout(() => {
        image.src = "";
        reject(new Error("Mermaid SVG image timed out."));
      }, 15000);
      image.onload = () => {
        clearTimeout(timeoutId);
        resolve(image);
      };
      image.onerror = () => {
        clearTimeout(timeoutId);
        reject(new Error("Mermaid SVG image could not be loaded."));
      };
      image.src = src;
    });
  }

  function inferMarkdownCodeLanguage(codeEl) {
    if (!codeEl) return "";
    const cls = String(codeEl.className || "");
    const m = cls.match(/(?:^|\s)language-([a-z0-9_+#-]+)(?:\s|$)/i);
    return m ? m[1] : "";
  }

  function resolveMarkdownCodeLabel(lang, codeText) {
    const shiki = getShikiHighlighter();
    if (shiki && typeof shiki.getLanguageLabel === "function") {
      const label = shiki.getLanguageLabel(lang, codeText);
      if (typeof label === "string" && label.trim().length > 0) return label.trim();
    }
    return lang ? String(lang) : "";
  }

  function createHighlightedCodeBlockElement(codeText, lang) {
    const shiki = getShikiHighlighter();
    if (!shiki || typeof shiki.highlightCodeToHtml !== "function") return null;

    let html = "";
    try {
      html = shiki.highlightCodeToHtml(codeText, lang) || "";
    } catch {
      return null;
    }
    if (!html) return null;

    const tmp = el("div", {});
    tmp.innerHTML = html.trim();
    const highlightedPre = tmp.firstElementChild;
    if (!(highlightedPre instanceof HTMLElement)) return null;
    if (highlightedPre.tagName.toLowerCase() !== "pre") return null;

    removeShikiLineBreakTextNodes(highlightedPre);
    highlightedPre.classList.add("codePre");
    highlightedPre.setAttribute("dir", "ltr");
    if (!registerPageSearchTextUnit(highlightedPre, String(codeText ?? ""), "shiki-lines")) return null;
    return highlightedPre;
  }

  function registerPageSearchTextUnit(element, sourceText, mode) {
    const core = getPageSearchCore();
    if (!core || typeof core.registerTextUnit !== "function") return false;
    try {
      return core.registerTextUnit(element, String(sourceText ?? ""), { mode }) === true;
    } catch {
      return false;
    }
  }

  function removeShikiLineBreakTextNodes(highlightedPre) {
    const codeEl = highlightedPre.querySelector("code");
    if (!(codeEl instanceof HTMLElement)) return;

    for (const node of Array.from(codeEl.childNodes)) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      if (!/^\s*$/.test(node.textContent || "")) continue;
      codeEl.removeChild(node);
    }
  }

  function getShikiHighlighter() {
    const candidate = window.codexHistoryViewerShiki;
    if (!candidate || typeof candidate !== "object") return null;
    return candidate;
  }

  function renderMathExpression(mdi, content, displayMode) {
    const rawContent = String(content ?? "");
    const normalizedContent = rawContent.trim();
    const escapeHtml =
      mdi && mdi.utils && typeof mdi.utils.escapeHtml === "function" ? mdi.utils.escapeHtml : fallbackEscapeHtml;
    const fallbackClass = displayMode ? "mathFallback mathFallback-block" : "mathFallback mathFallback-inline";
    const fallbackTag = displayMode ? "div" : "code";
    const fallbackHtml = `<${fallbackTag} class="${fallbackClass}">${escapeHtml(rawContent)}</${fallbackTag}>`;
    const katex = window.katex;

    if (!normalizedContent || !katex || typeof katex.renderToString !== "function") return fallbackHtml;

    try {
      return katex.renderToString(normalizedContent, {
        displayMode,
        output: "htmlAndMathml",
        throwOnError: false,
        strict: "ignore",
        trust: false,
      });
    } catch {
      return fallbackHtml;
    }
  }

  function installMathRenderer(mdi) {
    mdi.inline.ruler.before("escape", "math_inline", (state, silent) => {
      const start = state.pos;
      if (start >= state.posMax) return false;

      const marker = state.src.charCodeAt(start);
      if (marker === 0x24) return tokenizeDollarMath(state, silent);
      if (marker === 0x5c) return tokenizeParenthesisMath(state, silent);
      return false;
    });

    mdi.block.ruler.before("fence", "math_block", (state, startLine, endLine, silent) => {
      const start = state.bMarks[startLine] + state.tShift[startLine];
      const max = state.eMarks[startLine];
      if (start + 1 >= max) return false;
      if (state.sCount[startLine] - state.blkIndent >= 4) return false;

      let openDelimiter = "";
      let closeDelimiter = "";
      if (state.src.startsWith("$$", start)) {
        openDelimiter = "$$";
        closeDelimiter = "$$";
      } else if (state.src.startsWith("\\[", start)) {
        openDelimiter = "\\[";
        closeDelimiter = "\\]";
      } else {
        return false;
      }

      const firstLineText = state.src.slice(start + openDelimiter.length, max);
      const sameLineContent = extractClosedBlockMathLine(firstLineText, closeDelimiter);
      if (sameLineContent != null) {
        if (!silent) {
          const token = state.push("math_block", "math", 0);
          token.block = true;
          token.content = sameLineContent;
          token.map = [startLine, startLine + 1];
          token.markup = openDelimiter;
        }
        state.line = startLine + 1;
        return true;
      }

      const contentLines = [];
      if (firstLineText.length > 0) contentLines.push(firstLineText);

      let nextLine = startLine;
      while (nextLine + 1 < endLine) {
        nextLine += 1;
        const lineStart = state.bMarks[nextLine] + state.tShift[nextLine];
        const lineMax = state.eMarks[nextLine];
        const lineText = state.src.slice(lineStart, lineMax);
        const closingContent = extractClosedBlockMathLine(lineText, closeDelimiter);

        if (closingContent != null) {
          if (closingContent.length > 0) contentLines.push(closingContent);
          if (!silent) {
            const token = state.push("math_block", "math", 0);
            token.block = true;
            token.content = contentLines.join("\n");
            token.map = [startLine, nextLine + 1];
            token.markup = openDelimiter;
          }
          state.line = nextLine + 1;
          return true;
        }

        contentLines.push(lineText);
      }

      return false;
    });

    mdi.renderer.rules.math_inline = (tokens, idx) => renderMathExpression(mdi, tokens[idx]?.content, false);
    mdi.renderer.rules.math_block = (tokens, idx) => `${renderMathExpression(mdi, tokens[idx]?.content, true)}\n`;
  }

  function tokenizeDollarMath(state, silent) {
    const start = state.pos;
    if (start + 1 >= state.posMax) return false;
    if (state.src.charCodeAt(start + 1) === 0x24) return false;

    const nextChar = state.src.charCodeAt(start + 1);
    if (isMarkdownWhitespace(nextChar)) return false;

    let match = start + 1;
    while (match < state.posMax) {
      match = state.src.indexOf("$", match);
      if (match < 0 || match >= state.posMax) return false;
      if (isEscapedMarker(state.src, match)) {
        match += 1;
        continue;
      }

      const prevChar = state.src.charCodeAt(match - 1);
      const afterChar = match + 1 < state.posMax ? state.src.charCodeAt(match + 1) : -1;
      if (isMarkdownWhitespace(prevChar) || isAsciiDigit(afterChar)) {
        match += 1;
        continue;
      }

      const content = state.src.slice(start + 1, match);
      if (content.includes("\n") || !content.trim()) return false;

      if (!silent) {
        const token = state.push("math_inline", "math", 0);
        token.content = content;
        token.markup = "$";
      }

      state.pos = match + 1;
      return true;
    }

    return false;
  }

  function tokenizeParenthesisMath(state, silent) {
    const start = state.pos;
    if (!state.src.startsWith("\\(", start)) return false;

    let match = start + 2;
    while (match < state.posMax) {
      match = state.src.indexOf("\\)", match);
      if (match < 0 || match >= state.posMax) return false;
      if (isEscapedMarker(state.src, match)) {
        match += 2;
        continue;
      }

      const content = state.src.slice(start + 2, match);
      if (content.includes("\n") || !content.trim()) return false;

      if (!silent) {
        const token = state.push("math_inline", "math", 0);
        token.content = content;
        token.markup = "\\(";
      }

      state.pos = match + 2;
      return true;
    }

    return false;
  }

  function extractClosedBlockMathLine(lineText, closeDelimiter) {
    const text = String(lineText ?? "");
    if (text.trim() === closeDelimiter) return "";

    if (closeDelimiter === "$$") {
      const match = text.match(/^(.*?)(?:\s*\$\$\s*)$/);
      return match ? match[1] : null;
    }

    const match = text.match(/^(.*?)(?:\s*\\\]\s*)$/);
    return match ? match[1] : null;
  }

  function isEscapedMarker(text, index) {
    let slashCount = 0;
    for (let i = index - 1; i >= 0 && text.charCodeAt(i) === 0x5c; i -= 1) {
      slashCount += 1;
    }
    return slashCount % 2 === 1;
  }

  function isMarkdownWhitespace(code) {
    return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
  }

  function isAsciiDigit(code) {
    return code >= 0x30 && code <= 0x39;
  }

  function fallbackEscapeHtml(text) {
    return String(text ?? "").replace(/[&<>"']/g, (char) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#39;";
        default:
          return char;
      }
    });
  }

  function createMarkdownRenderer() {
    if (typeof window.markdownit !== "function") return null;
    const mdi = window.markdownit({
      html: false,
      linkify: false,
      breaks: true,
    });
    mdi.options.linkify = configureSafeMarkdownLinkify(mdi);

    const baseValidateLink = mdi.validateLink;
    mdi.validateLink = (url) => {
      const s = String(url ?? "").trim().toLowerCase();
      if (s.startsWith("command:")) return false;
      return baseValidateLink(url);
    };

    const defaultLinkOpen =
      mdi.renderer.rules.link_open ||
      function (tokens, idx, options, _env, self) {
        return self.renderToken(tokens, idx, options);
      };
    mdi.renderer.rules.link_open = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      if (!token) return defaultLinkOpen(tokens, idx, options, env, self);

      const setAttr = (name, value) => {
        const i = token.attrIndex(name);
        if (i < 0) token.attrPush([name, value]);
        else token.attrs[i][1] = value;
      };

      const href = String(token.attrGet("href") || "");
      if (/^codex:/iu.test(href)) {
        setAttr("href", "#");
        if (/^codex:\/\/threads\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(href)) {
          setAttr("data-codex-history-thread", href);
        }
      } else {
        setAttr("target", "_blank");
        setAttr("rel", "noreferrer noopener");
      }
      return defaultLinkOpen(tokens, idx, options, env, self);
    };
    const renderImage = mdi.renderer.rules.image;
    mdi.renderer.rules.image = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      if (/^codex:/iu.test(String(token?.attrGet("src") || ""))) return "";
      return renderImage(tokens, idx, options, env, self);
    };

    installTaskListRenderer(mdi);
    installMathRenderer(mdi);
    installAdjacentJapanesePortLinks(mdi);
    return mdi;
  }

  function installTaskListRenderer(mdi) {
    const ruler = mdi?.core?.ruler;
    const rendererRules = mdi?.renderer?.rules;
    if (typeof ruler?.after !== "function" || !rendererRules) return false;

    try {
      ruler.after("inline", "chv_task_lists", (state) => {
        if (typeof state?.Token !== "function") return;
        const tokens = Array.isArray(state?.tokens) ? state.tokens : [];
        const listItemStack = [];
        const visitedListItems = new Set();

        for (const token of tokens) {
          if (token?.type === "list_item_open") {
            listItemStack.push(token);
            continue;
          }
          if (token?.type === "list_item_close") {
            listItemStack.pop();
            continue;
          }
          if (token?.type !== "inline" || listItemStack.length === 0) continue;

          const listItem = listItemStack[listItemStack.length - 1];
          if (visitedListItems.has(listItem)) continue;
          visitedListItems.add(listItem);

          const marker = /^\[([ xX])\](?:[ \t]+|(?=\r?\n|$))/u.exec(String(token.content || ""));
          const firstChild = Array.isArray(token.children) ? token.children[0] : null;
          const childMarker = firstChild?.type === "text"
            ? /^\[([ xX])\](?:[ \t]+|$)/u.exec(String(firstChild.content || ""))
            : null;
          if (!marker || !childMarker) continue;

          firstChild.content = String(firstChild.content || "").slice(childMarker[0].length);
          const checkbox = new state.Token("task_checkbox", "", 0);
          checkbox.meta = { checked: marker[1].toLowerCase() === "x" };
          token.children.unshift(checkbox);
          if (typeof listItem.attrJoin === "function") listItem.attrJoin("class", "taskListItem");
        }
      });
      rendererRules.task_checkbox = (tokens, idx) => {
        const checked = tokens[idx]?.meta?.checked === true ? " checked" : "";
        return `<input class="taskListCheckbox" type="checkbox" disabled${checked}> `;
      };
      return true;
    } catch {
      return false;
    }
  }

  function configureSafeMarkdownLinkify(mdi) {
    const linkify = mdi?.linkify;
    if (typeof linkify?.set !== "function" || typeof linkify?.add !== "function") return false;
    try {
      // Disable vulnerable email auto-detection while preserving ordinary URL linkification.
      linkify.set({ fuzzyEmail: false });
      linkify.add("mailto:", null);
      return true;
    } catch {
      return false;
    }
  }

  function installAdjacentJapanesePortLinks(mdi) {
    // Let Markdown-it recognize normal links before recovering a port followed by Japanese prose.
    const candidate = /(?<![^\s([{"'「『【（［｛〈《〔“‘])https?:\/\/[\p{L}\p{M}\p{N}.-]{1,253}:([0-9]{1,5})(?=[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}ー])/giu;
    mdi.core.ruler.after("linkify", "chv_adjacent_japanese_port_links", (state) => {
      if (!mdi.options.linkify) return;
      const textToken = (content, level) => {
        const token = new state.Token("text", "", 0);
        token.content = content;
        token.level = level;
        return token;
      };

      for (const inline of state.tokens) {
        if (inline.type !== "inline" || !/https?:\/\//iu.test(inline.content)) continue;
        const children = inline.children;
        const rendered = [];
        let linkDepth = 0;
        let changed = false;
        for (let i = 0; i < children.length; i++) {
          const token = children[i];
          if (token.type === "link_open") linkDepth++;
          if (token.type === "link_close") linkDepth--;
          if (token.type !== "text" || linkDepth !== 0) {
            rendered.push(token);
            continue;
          }

          let cursor = 0;
          for (const match of token.content.matchAll(candidate)) {
            const [raw, port] = match;
            const start = match.index;
            const end = start + raw.length;
            if (start === 0 && children[i - 1]?.type === "text_special") continue;
            if (hasAmbiguousPortLinkAuthority(children, i, end)) continue;
            if (mdi.linkify.match(raw)?.[0]?.raw !== raw) continue;

            let url;
            try {
              url = new URL(raw);
            } catch {
              continue;
            }
            // Keep the browser's host normalization, including IDN case and Unicode composition.
            const href = mdi.normalizeLink(url.protocol + "//" + url.hostname + ":" + port);
            if (!mdi.validateLink(href)) continue;

            if (start > cursor) rendered.push(textToken(token.content.slice(cursor, start), token.level));
            const open = new state.Token("link_open", "a", 1);
            open.level = token.level;
            open.markup = "linkify";
            open.info = "auto";
            open.attrSet("href", href);
            const close = new state.Token("link_close", "a", -1);
            close.level = token.level;
            close.markup = "linkify";
            close.info = "auto";
            rendered.push(open, textToken(raw, token.level + 1), close);
            cursor = end;
            changed = true;
          }
          if (cursor === 0) rendered.push(token);
          else if (cursor < token.content.length) {
            rendered.push(textToken(token.content.slice(cursor), token.level));
          }
        }
        if (changed) inline.children = rendered;
      }
    });
  }

  function hasAmbiguousPortLinkAuthority(tokens, index, offset) {
    // Transparent formatting can split user information into several text tokens.
    const delimiter = /[@\s/?#\\]/gu;
    for (let i = index; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type === "text") {
        delimiter.lastIndex = i === index ? offset : 0;
        const boundary = delimiter.exec(token.content);
        if (boundary) return boundary[0] === "@";
      } else if (token.type === "softbreak" || token.type === "hardbreak") {
        return false;
      } else if (!/^(?:em|strong|s)_(?:open|close)$/u.test(token.type)) {
        return true;
      }
    }
    return false;
  }

  function tryParseLocalFileLink(rawHref) {
    const href = String(rawHref || "").trim();
    if (!href || href.startsWith("command:")) return null;

    const fromVscodeCdn = parseFromVscodeResourceCdn(href);
    if (fromVscodeCdn) return fromVscodeCdn;

    const fromFileUri = parseFromFileUri(href);
    if (fromFileUri) return fromFileUri;

    return splitPathAndLocation(safeDecodeURIComponent(href));
  }

  function parseFromVscodeResourceCdn(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }
    if (url.protocol !== "https:") return null;
    if (url.hostname !== "file+.vscode-resource.vscode-cdn.net") return null;

    let decodedPath = safeDecodeURIComponent(`${url.pathname || ""}${url.hash || ""}`);
    decodedPath = decodedPath.replace(/^\/+/, "");
    if (!decodedPath) return null;
    return splitPathAndLocation(decodedPath, { allowHashSuffix: !!url.hash });
  }

  function parseFromFileUri(href) {
    if (!href.toLowerCase().startsWith("file://")) return null;
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }

    let decodedPath = safeDecodeURIComponent(`${url.pathname || ""}${url.hash || ""}`);
    if (/^\/[a-zA-Z]:\//.test(decodedPath)) decodedPath = decodedPath.slice(1);
    if (!decodedPath) return null;
    return splitPathAndLocation(decodedPath, { allowHashSuffix: !!url.hash });
  }

  function splitPathAndLocation(pathLike, options) {
    const text = String(pathLike || "").trim();

    const hashTarget = options && options.allowHashSuffix === false ? null : parseHashPathLocation(text);
    if (hashTarget) return hashTarget;

    const colonTarget = options && options.allowColonSuffix === false ? null : parseColonPathLocation(text);
    if (colonTarget) return colonTarget;

    const kind = detectPathKind(text);
    return kind ? { fsPath: text, kind } : null;
  }

  function parseHashPathLocation(text) {
    // Support GitHub / VS Code style locations such as #L39, #L39C2, and #L39-L45.
    const m = text.match(/^(.*?)(?:#L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?)$/i);
    if (!m) return null;
    return buildPathLocationTarget(m[1], m[2], m[3], text);
  }

  function parseColonPathLocation(text) {
    const m = text.match(/^(.*?):(\d+)(?::(\d+)|-\d+)?$/);
    if (!m) return null;
    return buildPathLocationTarget(m[1], m[2], m[3], text);
  }

  function buildPathLocationTarget(fsPathLike, lineText, columnText, fallbackFsPath) {
    const fsPath = String(fsPathLike || "").trim();
    const kind = detectPathKind(fsPath);
    if (!kind) return null;

    const line = Number(lineText);
    const column = columnText ? Number(columnText) : undefined;
    if (!Number.isFinite(line) || line < 1) return { fsPath: fallbackFsPath, kind };

    return {
      fsPath,
      line,
      kind,
      column: Number.isFinite(column) && column >= 1 ? column : undefined,
    };
  }

  function detectPathKind(s) {
    const text = String(s || "").trim();
    if (!text || /[\u0000-\u001f\u007f\u2028\u2029]/u.test(text)) return null;
    if (isAbsolutePathLike(text)) return "absolute";
    return looksLikeRelativePath(text) ? "relative" : null;
  }

  function isAbsolutePathLike(s) {
    const text = String(s || "").trim();
    if (!text) return false;
    if (/^[a-zA-Z]:[\\/]/.test(text)) return true;
    if (text.startsWith("\\\\")) return true;
    return text.startsWith("/");
  }

  function looksLikeRelativePath(s) {
    const text = String(s || "").trim();
    if (!text) return false;
    if (isAbsolutePathLike(text)) return false;
    if (text.startsWith("#") || text.startsWith("?")) return false;
    if (text.startsWith("//")) return false;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(text)) return false;
    if (text.startsWith("./") || text.startsWith("../") || text.startsWith(".\\") || text.startsWith("..\\")) return true;
    if (text.includes("/") || text.includes("\\")) return true;

    const body = text.replace(/[?#].*$/u, "");
    return /^[^\\/]+\.[^\s.\\/]+$/u.test(body);
  }

  function safeDecodeURIComponent(s) {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  }
})();
