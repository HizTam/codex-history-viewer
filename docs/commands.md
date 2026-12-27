# Command Reference

This document lists user-facing command IDs and what each command does.

Notes:

- Extension menus follow `codexHistoryViewer.ui.language` and the bundled languages, currently English and Japanese. Labels in the standard settings editor and ordinary Command Palette entries follow VS Code's display language.
- This page focuses on base command IDs (for example, `codexHistoryViewer.search`) and excludes internal UI alias commands (`codexHistoryViewer.ui.*`).
- Language-specific UI aliases forward to the same base command IDs and arguments.

Starting with 2.15.0, the Command Palette groups History and Pinned view options into **Filter...**, **Change Sort Order...**, and **Change Presentation...** commands for each view. Individual sort, layout, project display/scope, source, display-target, tag, and compression choices remain in the pane menus instead of appearing separately in the palette. The existing command IDs listed below remain available for custom keybindings. Clear-filter commands and primary actions such as settings, search, and refresh remain in the palette.

## Refresh and Maintenance

File-based caching is the default. To opt in to SQLite on a compatible runtime, turn on **Use SQLite cache** under **Open Settings > General > Cache** and reload the window or restart VS Code. If SQLite mode is enabled but cannot be used, the extension uses file-based caching. **Open Settings > Maintenance** shows the active cache mode and any fallback reason. See [Cache backend](https://github.com/hiztam/codex-history-viewer/blob/HEAD/README.md#cache-backend).

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Refresh All | `codexHistoryViewer.refresh` | Refreshes all extension views and reloads session data. |
| Refresh Pinned | `codexHistoryViewer.refreshPinned` | Refreshes only the Pinned view. |
| Refresh History | `codexHistoryViewer.refreshHistoryPane` | Refreshes only the History view. |
| Refresh Status | `codexHistoryViewer.refreshStatusPane` | Refreshes only the Status view. |
| Open Settings | `codexHistoryViewer.openSettings` | Opens the categorized settings page. Its Maintenance page provides scope-specific settings backups and access to VS Code Settings for advanced editing. On Linux Remote SSH with the Codex history source enabled, Troubleshooting also offers experimental, individually confirmed termination of a VS Code Codex App Server. Requires Python 3.9+ in the remote extension host's PATH or a standard installation location, and Linux pidfd support. Candidates use three aligned rows for PID/connection/individual Stop buttons, timestamps, and process/build details. After a stop attempt, the list refreshes automatically once; cancellation does not trigger a refresh. Previous rows remain visible with actions disabled until inspection succeeds. Inspection failures are shown separately from the stop result and can be retried with Refresh. Servers used by the current VS Code can be stopped after confirmation; unverified process ancestry remains protected. Stopping can interrupt all conversations and tasks on that server. Retry in the desired Codex app or extension afterward. Stopping a server marked This VS Code causes the official extension to show an error; its Try again action reloads the entire VS Code window. |
| Rebuild Cache | `codexHistoryViewer.rebuildCache` | Rebuilds the history, search, and analysis caches from the current source sessions, using the active cache backend. |
| Rebuild Search Index | `codexHistoryViewer.rebuildSearchIndex` | Rebuilds only the local search index from source files, using the current cache backend. |
| Remove Missing Pins | `codexHistoryViewer.cleanupMissingPins` | Removes pinned entries whose source files no longer exist. |
| Delete Handoff Files | `codexHistoryViewer.cleanupHandoffs` | Deletes generated handoff files from extension global storage after confirmation. |
| Delete Legacy Data | `codexHistoryViewer.deleteLegacyData` | Appears under **Open Settings > Maintenance** when eligible files left by earlier versions, obsolete caches, or stale temporary files exist. Shows counts by category and clears those files after confirmation. `codexHistoryViewer.emptyTrash` remains a hidden alias. |
| Copy Path | `codexHistoryViewer.copyStatusPath` | Copies the selected Status view path or value to the clipboard. |
| Undo Last Action | `codexHistoryViewer.undoLastAction` | Reverts the latest undoable operation up to the most recent permanent deletion. To revert an earlier operation, use **Undo** in its original notification if that operation remains available. A partial undo reports how many sessions were included. |

## History, Pinned, and Source Filters

For history source setup, see [Quick Start](https://github.com/hiztam/codex-history-viewer/blob/HEAD/README.md#quick-start).

Use **Open Settings > History List > History startup display** or **Pinned startup display** to configure each view's startup behavior. These user-level [startup settings](https://github.com/hiztam/codex-history-viewer/blob/HEAD/README.md#startup-display) take effect after **Reload Window** or a VS Code restart. The presentation commands below update the current view and its saved workspace state.

Each source toggle requires its named source to be enabled. With two history sources enabled, that toggle switches between **All** and the other enabled source. With three enabled, the legacy toggles select the other Codex/Claude Code source from **All**, select **All** from either of those two sources, and select the named source from **Antigravity**. Use the source menu to select any enabled source.

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Filter History... | `codexHistoryViewer.filterHistory` | Opens the History filter picker (date range/projects/source/display target/tags/compression/metadata-only Codex sessions). |
| Hide Metadata-only Codex Sessions | `codexHistoryViewer.toggleHistoryMetadataOnlyFilter` | Toggles the History tree filter from **Filter History...** or **... > Codex > Hide Metadata-only Sessions** in the History toolbar. Off by default. |
| Change History Presentation... | `codexHistoryViewer.configureHistoryView` | Chooses a layout, project display, or project scope option to change while preserving other conditions. |
| Change Pinned Presentation... | `codexHistoryViewer.configurePinnedView` | Chooses a Pinned project display or scope option to change without affecting History. |
| History Compression: Compressed + Uncompressed | `codexHistoryViewer.setHistoryCompressionAll` | Clears the compression filter. Available from History's **... > Compression** menu. |
| History Compression: Compressed Only | `codexHistoryViewer.setHistoryCompressionCompressed` | Shows compressed histories only. If compressed histories are disabled, explains why this option is unavailable and leaves the filters unchanged. |
| History Compression: Uncompressed Only | `codexHistoryViewer.setHistoryCompressionUncompressed` | Shows uncompressed histories only, combined with the other History filters. |
| Filter History by Tags... | `codexHistoryViewer.filterHistoryByTag` | Applies a tag-based filter to the History view. |
| Filter by Current Project | `codexHistoryViewer.filterHistoryCurrentProject` | Switches History to the session-list display and toggles its scope between all projects and the current project group. |
| Show by Project | `codexHistoryViewer.showHistoryProjectGrouped` | Groups History sessions by project and clears the current-project-group scope. |
| Clear Project Mode | `codexHistoryViewer.clearHistoryProjectMode` | Returns History to the ungrouped session list across all projects and clears an explicit project selection. |
| Toggle History Project Display | `codexHistoryViewer.toggleHistoryProjectDisplay` | Toggles History between the session list and project-grouped display. |
| Toggle History Current Project Group Scope | `codexHistoryViewer.toggleHistoryProjectScope` | Toggles History between all projects and the current workspace's associated project group. |
| Show Sessions List | `codexHistoryViewer.showHistoryLatestView` | Switches History to the flat session-list view (`sessionsList`) while preserving the selected sort order. The existing command ID is retained for compatibility. |
| Show by Date | `codexHistoryViewer.showHistoryDateView` | Switches History to the date-grouped view. |
| Toggle History View Format | `codexHistoryViewer.toggleHistoryViewMode` | Toggles History between the flat session-list and date-grouped views while preserving the selected sort order. |
| Show Codex History Only | `codexHistoryViewer.filterHistorySourceCodex` | Limits History to Codex sessions only. |
| Show Claude Code History Only | `codexHistoryViewer.filterHistorySourceClaude` | Limits History to Claude Code sessions only. |
| Toggle Codex Source Filter | `codexHistoryViewer.toggleHistorySourceCodex` | Toggles Codex in the active source filter. |
| Toggle Claude Code Source Filter | `codexHistoryViewer.toggleHistorySourceClaude` | Toggles Claude Code in the active source filter. |
| Cycle Source Filter | `codexHistoryViewer.cycleHistorySourceFilter` | Cycles History through all enabled sources and each enabled source individually, including Antigravity. |
| Show All Sources | `codexHistoryViewer.clearHistorySourceFilter` | Clears source-only filtering and shows enabled sources. |
| Clear History Filters | `codexHistoryViewer.clearHistoryFilter` | Resets History date, explicit project, source, display-target, tag, compression, and metadata-only filters. The Current Project Group scope remains active when selected. |
| Clear History Tag Filter | `codexHistoryViewer.clearHistoryTagFilter` | Removes the active History tag filter. |
| Cycle History Display Target | `codexHistoryViewer.filterHistoryDisplayTarget` | Cycles History and its Search scope through the available display targets. With Codex archive support enabled, the order is active only, active + archived, archived only, hidden only, and all. |
| History Display Target: Active Only | `codexHistoryViewer.setHistoryDisplayTargetActiveVisible` | Shows non-hidden sessions from normal session locations only. |
| History Display Target: Active + Archived | `codexHistoryViewer.setHistoryDisplayTargetVisibleAllLocations` | Shows non-hidden sessions from normal session locations and the Codex archive. |
| History Display Target: Archived Only | `codexHistoryViewer.setHistoryDisplayTargetArchivedVisible` | Shows non-hidden Codex sessions from the archive only. |
| History Display Target: Hidden Only | `codexHistoryViewer.setHistoryDisplayTargetHiddenAllLocations` | Shows hidden sessions from every available session location. |
| History Display Target: All | `codexHistoryViewer.setHistoryDisplayTargetAll` | Shows visible and hidden sessions from every available session location. |
| Filter Pinned... | `codexHistoryViewer.filterPinned` | Opens the independent Pinned filter picker (date/project/source/display target/tags). |
| Filter Pinned by Current Project | `codexHistoryViewer.filterPinnedCurrentProject` | Switches Pinned to the session-list display and toggles its scope between all projects and the current project group. |
| Show Pinned by Project | `codexHistoryViewer.showPinnedProjectGrouped` | Groups pinned sessions by project and clears the current-project-group scope. |
| Clear Pinned Project Mode | `codexHistoryViewer.clearPinnedProjectMode` | Returns Pinned to the ungrouped session list across all projects and clears an explicit project selection. |
| Toggle Pinned Project Display | `codexHistoryViewer.togglePinnedProjectDisplay` | Toggles Pinned between the session list and project-grouped display. |
| Toggle Pinned Current Project Group Scope | `codexHistoryViewer.togglePinnedProjectScope` | Toggles Pinned between all projects and the current workspace's associated project group. |
| Filter Pinned by Tags... | `codexHistoryViewer.filterPinnedByTag` | Applies a tag filter to the Pinned view. |
| Clear Pinned Filters | `codexHistoryViewer.clearPinnedFilter` | Resets Pinned date, explicit project, source, display-target, and tag filters. The Current Project Group scope remains active when selected. |
| Clear Pinned Tag Filter | `codexHistoryViewer.clearPinnedTagFilter` | Removes the active Pinned tag filter. |
| Cycle Pinned Display Target | `codexHistoryViewer.filterPinnedDisplayTarget` | Independently cycles Pinned through the available display targets. With Codex archive support enabled, the order is active only, active + archived, archived only, hidden only, and all. |
| Pinned Display Target: Active Only | `codexHistoryViewer.setPinnedDisplayTargetActiveVisible` | Shows non-hidden pinned sessions from normal session locations only. |
| Pinned Display Target: Active + Archived | `codexHistoryViewer.setPinnedDisplayTargetVisibleAllLocations` | Shows non-hidden pinned sessions from normal session locations and the Codex archive. |
| Pinned Display Target: Archived Only | `codexHistoryViewer.setPinnedDisplayTargetArchivedVisible` | Shows non-hidden pinned Codex sessions from the archive only. |
| Pinned Display Target: Hidden Only | `codexHistoryViewer.setPinnedDisplayTargetHiddenAllLocations` | Shows hidden pinned sessions from every available session location. |
| Pinned Display Target: All | `codexHistoryViewer.setPinnedDisplayTargetAll` | Shows visible and hidden pinned sessions from every available session location. |

Archived display targets are unavailable when Codex archived sessions are disabled or a view is limited to Claude Code or Antigravity. In those cases, the cycle contains Active Only, Hidden Only, and All.

Compression choices are also available in **Filter History...**. They affect the History target used by Search and History Insights; Pinned retains its own filters. Reading Codex `.jsonl.zst` files requires the experimental **Include compressed Codex histories** setting, which is disabled by default.

The **Codex** submenu is available whenever Codex is enabled in the extension's source settings. **Filter History...** offers the metadata-only option when the current History source filter includes Codex. The metadata-only filter applies to the History tree. Its saved setting applies across the projects you browse in the same VS Code workspace and is restored in both startup modes. Metadata-only sessions may appear at startup until the current Codex history has been verified. After a message is added and History refreshes, the session can appear again if it meets the other active filters.

## Sorting Commands

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Change History Sort Order... | `codexHistoryViewer.changeHistorySortOrder` | Chooses from eight History sort orders, marks the current choice, and leaves it unchanged on cancellation. |
| Change Pinned Sort Order... | `codexHistoryViewer.changePinnedSortMode` | Chooses from ten Pinned sort orders, marks the current choice, and leaves it unchanged on cancellation. |
| Sort History by Started Date (Newest First) | `codexHistoryViewer.setHistorySortCreatedDesc` | Sorts History by session start time, newest first. |
| Sort History by Started Date (Oldest First) | `codexHistoryViewer.setHistorySortCreatedAsc` | Sorts History by session start time, oldest first. |
| Sort History by Last Activity Date (Newest First) | `codexHistoryViewer.setHistorySortLastActivityDesc` | Sorts History by last activity time, newest first. |
| Sort History by Last Activity Date (Oldest First) | `codexHistoryViewer.setHistorySortLastActivityAsc` | Sorts History by last activity time, oldest first. |
| Sort History by Name (A to Z) | `codexHistoryViewer.setHistorySortTitleAsc` | Sorts History by display title in ascending order. |
| Sort History by Name (Z to A) | `codexHistoryViewer.setHistorySortTitleDesc` | Sorts History by display title in descending order. |
| Sort History by File Size (Largest First) | `codexHistoryViewer.setHistorySortFileSizeDesc` | Sorts History by source session file size, placing unavailable sizes last. In project display, projects use the total size of the sessions included in the current view. |
| Sort History by File Size (Smallest First) | `codexHistoryViewer.setHistorySortFileSizeAsc` | Sorts History by source session file size, placing unavailable sizes last. In project display, projects use the total size of the sessions included in the current view. |
| Sort Pinned by Pin Date (Newest First) | `codexHistoryViewer.setPinnedSortPinnedAtDesc` | Sorts Pinned by pin time, newest first. |
| Sort Pinned by Pin Date (Oldest First) | `codexHistoryViewer.setPinnedSortPinnedAtAsc` | Sorts Pinned by pin time, oldest first. |
| Sort Pinned by Started Date (Newest First) | `codexHistoryViewer.setPinnedSortCreatedDesc` | Sorts Pinned by session start time, newest first. |
| Sort Pinned by Started Date (Oldest First) | `codexHistoryViewer.setPinnedSortCreatedAsc` | Sorts Pinned by session start time, oldest first. |
| Sort Pinned by Last Activity Date (Newest First) | `codexHistoryViewer.setPinnedSortLastActivityDesc` | Sorts Pinned by last activity time, newest first. |
| Sort Pinned by Last Activity Date (Oldest First) | `codexHistoryViewer.setPinnedSortLastActivityAsc` | Sorts Pinned by last activity time, oldest first. |
| Sort Pinned by Name (A to Z) | `codexHistoryViewer.setPinnedSortTitleAsc` | Sorts Pinned by display title in ascending order. |
| Sort Pinned by Name (Z to A) | `codexHistoryViewer.setPinnedSortTitleDesc` | Sorts Pinned by display title in descending order. |
| Sort Pinned by File Size (Largest First) | `codexHistoryViewer.setPinnedSortFileSizeDesc` | Sorts Pinned by source session file size, placing missing or unavailable files last. In project display, projects use the total size of the pinned sessions included in the current view. |
| Sort Pinned by File Size (Smallest First) | `codexHistoryViewer.setPinnedSortFileSizeAsc` | Sorts Pinned by source session file size, placing missing or unavailable files last. In project display, projects use the total size of the pinned sessions included in the current view. |

## Search Commands

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Search... | `codexHistoryViewer.search` | Opens the search input flow and runs a full-text search. |
| Configure Default Search Roles... | `codexHistoryViewer.searchConfigureDefaultRoles` | Selects default roles included in Search. |
| Rerun Search | `codexHistoryViewer.searchRerun` | Re-runs the last query with its saved role and case options against the current History target. |
| Filter Search by Tags... | `codexHistoryViewer.searchFilterByTag` | Updates the History tag filter used as the Search scope. |
| Clear Search Tag Filter | `codexHistoryViewer.clearSearchTagFilter` | Clears the History tag filter used as the Search scope. |
| Run Saved Search... | `codexHistoryViewer.searchRunPreset` | Opens the saved-search picker; selecting an item runs it, and the trash button deletes that saved search. |
| Run from Search History... | `codexHistoryViewer.searchRunRecent` | Selects and reruns a query from the current project's search history. |
| Clear Project Search History... | `codexHistoryViewer.searchClearHistory` | Clears the current project's stored search history after confirmation. |
| Manage Search History... | `codexHistoryViewer.searchManageHistory` | Opens the current project's search history for rerunning or deleting individual queries. |
| Initialize Search Pane | `codexHistoryViewer.searchClearResults` | Clears current Search results and resets the Search root node. |
| Save Current Search... | `codexHistoryViewer.searchSavePreset` | Saves the displayed search query alone or together with the filters used for its results. |

Saved Claude Code progress updates and thinking text are searchable with the Assistant role. Selecting a matching result opens the corresponding card and expands thinking text when needed. In-page search also includes collapsed thinking text. Existing answer numbers and diff navigation targets are preserved.

Saved Claude Code additional user input is searchable with the User role. Selecting a matching result opens its **Additional user input** card.

Saved Claude Code **Plugin note** text is searchable with the Assistant role. Selecting a matching result opens the corresponding note in the Session Viewer's detailed view. In-page search uses the Assistant role for the note body when **Show details** is on.

Starting with 2.15.0, saving a search offers **Query only** or **Query and filters**. Filters include date, project, source, display target, tags, and compression. Running a preset with filters reapplies them to History and Search without changing Pinned. Saved dates keep their captured values; query-only presets use the current History filters. Both types use the current role and case-sensitivity settings. A preset that requires disabled sources, archived sessions, or compressed histories cannot run until those settings are enabled; the extension explains the missing requirement without widening the scope.

## Archive Actions

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Move to Codex History | `codexHistoryViewer.restoreArchivedSession` | Unarchives verified sessions through the official Codex App Server in a trusted window. After the viewer confirms that the old file is gone, it closes the old tab. Reopen the session from normal History. |
| Move to Archive | `codexHistoryViewer.archiveSession` | Moves selected active Codex sessions to the archive through the official Codex App Server. |

## File AI Change History

The view includes recorded changes from enabled providers. For Antigravity, it shows available saved diff information and marks incomplete change records.

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Show File AI Change History | `codexHistoryViewer.openFileChangeHistory` | Opens AI-related change history for a selected workspace file. |

The **File AI Change History** icon on Session Viewer diff cards opens the same view at the selected change, initially loading up to 100 nearby changes. Use **Load more** for the remaining history. A row combining multiple changes jumps to its first included change; an unavailable match displays a notice. The icon is available on both collapsed and expanded file rows when the target can be resolved to a file in the current workspace, independently of the optional Explorer context-menu setting.

Use the wrap button in a diff hunk header to toggle word wrap for that hunk. The `codexHistoryViewer.chat.codeBlock.wordWrap` setting supplies the default for diffs in File AI Change History and the Session Viewer. Changes to the default apply to hunks that have no individual override.

**Open in History** on a change card focuses an existing Session Viewer tab for that history and reveals the selected diff, preserving its temporary or dedicated mode and editor group. If no matching tab is open, it creates a dedicated tab in the current editor group.

When opening changes in quick succession, the last selected change takes precedence.

## History Insights and Agent Runs

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Show History Insights | `codexHistoryViewer.showHistoryInsights` | Opens an analytics snapshot for the sessions matching the current History conditions. It is available from the History view header and the Command Palette. |
| Open Parent Session | `codexHistoryViewer.openCodexAgentParent` | Opens the available parent of a selected Codex or Claude Code agent session. When Agent Runs is enabled, this action appears only in the context menu for an agent whose parent can be resolved; it is hidden from the Command Palette. |

Codex automatic approval reviews (Guardian) with explicit parent metadata use the same Agent Runs actions and visibility rules as other Codex agent sessions. Codex and Claude Code share the existing `codexHistoryViewer.agentRuns.enabled` setting, so an enabled setting also applies to Claude Code. Agent Runs is disabled by default.

Codex and Claude Code sub-agent histories are included in Search, History Insights, and File AI Change History whether Agent Runs is enabled or disabled, subject to each feature's filters. Disabling Agent Runs hides the relationship controls while keeping these histories available.

Claude Code Agent Runs includes child agents, descendants, and delegated worker forks. Child histories have independent pins, titles, and annotations.

Claude Code session forks can also contain previously saved Agent Runs histories.

Use **Open Parent Session** to open a sub-agent's parent session.

Use the open icon on an Agent Runs node to open that history. An already open target keeps its tab mode. A new target opens in a separate tab with the source viewer's dedicated or temporary mode; the source viewer and other temporary tabs keep their contents.

Use **Load more** in Agent Runs to display additional items beyond the initial display limits for Codex or Claude Code.

## Usage Limits

For Codex, use **Open Settings > Session View > Usage limits** to select **Weekly limit**, **5-hour limit**, and **Credits** individually. The display is off by default and requires Basic or Live turn timeline mode.

## Session Actions

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Collapse Message | `codexHistoryViewer.collapseMessage` | Collapses the message selected through the Session Viewer context menu. |
| Expand Message | `codexHistoryViewer.expandMessage` | Expands the message selected through the Session Viewer context menu. |
| Toggle Message Folding | `codexHistoryViewer.toggleMessageFold` | Toggles the focused foldable message or a text selection within one foldable message. Default binding **Ctrl+Alt+Shift+Enter** on Windows and Linux, **Cmd+Alt+Shift+Enter** on macOS. Customize it in VS Code Keyboard Shortcuts. |

The context menu and shortcut apply to eligible long user and assistant messages while details are hidden. Set `codexHistoryViewer.chat.userLongMessageFolding` or `codexHistoryViewer.chat.assistantLongMessageFolding` to `manual` (**Manual only**) to start with the full message and use the manual controls. **Off** disables folding for that role. Double-click the background of a collapsed message to expand it. Enable `codexHistoryViewer.chat.middleClickMessageFolding` to toggle folding with a middle-click away from links, code blocks, and interactive controls.

Use the line-number and word wrap controls in the header of a code block, tool argument or result, or terminal output to change that display. Set the defaults in **Open Settings > Session View** with `codexHistoryViewer.chat.codeBlock.lineNumbers` and `codexHistoryViewer.chat.codeBlock.wordWrap`. Terminal output wraps by default when the word wrap setting has no explicit value.

The session toolbar's automatic refresh button cycles between Off, Preserve Position, and Follow Latest. To allow refresh while VS Code is unfocused, enable **Refresh while the window is unfocused** under **Open Settings > History List > Automatic refresh**. This setting applies to History and to session tabs in Preserve Position or Follow Latest mode. It requires automatic history refresh to be enabled.

When the Session Viewer timeline is empty, the card's **Show details** button opens any available details, such as environment or tool records. When the session has no conversation or details to display, the card shows an empty-state message.

The toggle immediately to the right of **Custom Title** switches the current viewer between a dedicated tab and a temporary tab. Its tooltip shows the current state: **Dedicated tab** or **Temporary tab**. It preserves the displayed history and its scroll, selection, search, and expanded cards. Other temporary tabs remain unchanged. Selecting a new history reuses the most recently active temporary tab; an already open dedicated tab for that history takes precedence. Multiple temporary tabs survive window restoration when **Restore extension tabs after reload** is enabled, and changing tab mode preserves Branch Navigation. This header control has no Command Palette command and is independent of pinning.

When editing the last prompt in Codex changes the session file for the same conversation, the open Session Viewer keeps displaying its current JSONL file. Auto-refresh and manual reload continue to use that file. When a newer main history is detected, a notice below the header offers **Go to main history**, and the resume button is replaced by the same action. This also covers a first-prompt edit that creates a standalone JSONL without an inherited history reference. This switches the history displayed inside the viewer. Use the usual resume button after switching to resume through the Codex extension or CLI. The notice is available even when Branch Navigation is disabled; switching to the main history has no Command Palette command.

Custom titles, pins, and hidden state continue to follow the conversation. Notes and tags are copied once to each new main history, while bookmarks and saved positions are inherited only where they still refer to the shared history before the edited prompt. If the main history already has an annotation, its note is kept, including an empty note, and tags are merged. The previous history retains its information; later changes to it are not synchronized to the main history. Existing values and later edits or deletions on the main history take precedence. If the history used as the last inheritance checkpoint has been deleted, the current main history becomes the new starting point without copying older information. Subsequent prompt edits inherit from that point onward. Search, History Insights, and File AI Change History use the conversation's main history. Regular Forks remain separate conversations.

In a Session Viewer displaying a previous history, editing notes or tags updates that history, while custom-title actions update the shared conversation title. An unavailable explicit target does not redirect the action to another open conversation. File AI Change History rechecks the conversation when its main history changes, including when it previously had no matching changes.

Branch Navigation is disabled by default. Enable `codexHistoryViewer.branchNavigation.enabled` to move between the histories before and after an edit. On cards in the Session Viewer's history selector and previews on the previous/next buttons, **Before edit** and **After edit** identify revisions of the same conversation, while **Fork** identifies a separate conversation. Navigation does not modify the stored session files.

Commands entered in Claude Code's shell mode appear as user messages with a **Terminal input** badge. Their results appear in collapsed **Terminal output** cards.

For history search, commands use the User role. Terminal output uses the Tool role and is included only when `codexHistoryViewer.search.indexToolContent` is set to **Messages + Tool Calls + Results** (`toolCallsAndOutputs`). History Insights counts commands as user requests, excluding their output. **Open Session as Markdown** includes the displayed output, while generated resume excerpts and handoff files omit terminal output. These display and extraction rules leave the original session files unchanged.

Saved Claude Code progress updates are displayed directly, while thinking text is expandable. Both support search, bookmarks, copying, and **Open Session as Markdown** without enabling **Show details**. Progress text does not change the tool records used for diff cards or File AI Change History.

Files sent by Claude Code show file names, descriptions, and delivery status in the Session Viewer. Click a valid file name to open the local file in VS Code; this card action has no Command Palette command. File contents are not loaded automatically. Recorded paths and descriptions follow the tool-call search setting, and results follow the tool-output search setting. Sending a file alone is not a file change.

Claude Code conversation compaction summaries appear as **Context compaction summary** in the Session Viewer when **Show details** is on. **Open Session as Markdown** includes them as context. Previous and next user-prompt navigation and the sticky prompt skip summaries. From a summary card, you can move to the previous or next user prompt. Opening a session at a specific message, including an existing bookmark's position, turns on details if that message would otherwise be hidden. These summaries are excluded from ordinary user-message search, previews, and request counts, and are not treated as the current request in **Copy Quick Prompt** or Handoff.

Saved Claude Code **Plugin note** and **Automatic model switch** cards appear with **Show details** and are included in **Open Session as Markdown**. These notices can appear between records of the same response while the response remains in one turn. Model switch notices show the previous and replacement models, along with the reason when recognized.

Messages and tool results explicitly preserved during compaction in Claude Code child agent histories remain available in the Session Viewer, search, and analysis. Recognized session and agent process shutdown interruptions are excluded from ordinary user-message search and human request counts, including request extraction for **Copy Quick Prompt** and Handoff.

User text sent while Claude Code was running appears as **Additional user input** when its human origin is recorded. These cards also support search, bookmarks, copying, and **Open Session as Markdown** without enabling **Show details**. Repeated delivery records and matching ordinary user messages appear only once, and existing message numbers and bookmarks are preserved.

Use **Open Settings > History Sources > Claude Code > Display Claude Code bookmarks** to automatically display bookmarks from the Claude Code extension. This option is disabled by default and requires the Claude Code source and **Show date guide and bookmarks**. In main Claude Code session histories, matching cards and date-guide markers show blue read-only marks separately from this extension's yellow bookmarks. To remove a Claude Code mark, remove the bookmark in the Claude Code extension; changes are reflected automatically. This setting does not add a Command Palette command.

Tree context-menu targets follow these rules:

| Scope | Commands | Behavior |
| --- | --- | --- |
| Single session | Resume actions, CLI resume-command preparation, **Handoff to Other AI**, **Session Information**, **Custom Title...** | Always operates on the explicitly right-clicked session. |
| Multi-session | Open in a dedicated tab, open as Markdown, edit tags/note, export, pin/unpin, hide/unhide | Uses the same-view multi-selection when it contains the right-clicked row. Otherwise it operates on that row alone. |
| Codex only | Delete | Every target must be an eligible Codex session. |
| Validated Codex multi-session | Move to Archive, Move to Codex History | Uses the same target rule as other multi-session actions, but rejects the whole selection unless every target is a Codex session in the required archive state. |

Menu availability is based on the right-clicked row. Selections from History, Pinned, and Search are never combined.
Opening multiple sessions requires confirmation and opens at most the first 10 unique sessions.

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Open Session in Dedicated Tab | `codexHistoryViewer.openSession` | Opens a selected session in a dedicated tab that is not replaced by later tree selections, or activates an existing matching session tab. |
| Open Session as Markdown | `codexHistoryViewer.openSessionMarkdown` | Opens selected sessions as virtual Markdown transcript documents. Opening a transcript uses the current session title, including a custom title just saved or cleared. An existing tab for the same session can be reused when its title matches the current title. Use Save As to save a file. |
| Copy Quick Prompt | `codexHistoryViewer.copyResumePrompt` | Copies a compact resume prompt from the selected session view. |
| Copy Session ID | `codexHistoryViewer.copySessionId` | Copies the target session's validated resume ID. Available under **Session Information**. |
| Copy Session File Path | `codexHistoryViewer.copySessionFilePath` | Copies the target session file's full path. Available under **Session Information**. |
| Reveal Session File | `codexHistoryViewer.revealSessionFile` | Reveals the target session file in its containing folder. Available under **Session Information**. |
| Resume in Codex | `codexHistoryViewer.resumeSessionInCodex` | Sends the target Codex session to the Codex extension. |
| Resume in Claude Code | `codexHistoryViewer.resumeSessionInClaude` | Opens the target Claude Code session in Claude Code. |
| Resume in Antigravity | `codexHistoryViewer.resumeSessionInAntigravity` | Passes the verified conversation ID to the official Antigravity extension in a trusted local window. The official extension resolves it in its own history location; the viewer does not pass or change that location. Command completion does not confirm that the conversation was displayed. |
| Prepare Codex CLI Resume Command | `codexHistoryViewer.resumeSessionInCodexCli` | Creates a new terminal at the target session CWD and enters `codex resume <SESSION_ID>` without pressing Enter. |
| Prepare Claude Code CLI Resume Command | `codexHistoryViewer.resumeSessionInClaudeCli` | Creates a new terminal at the target session CWD and enters `claude --resume <SESSION_ID>` without pressing Enter. |
| Prepare Antigravity CLI Resume Command | `codexHistoryViewer.resumeSessionInAntigravityCli` | Creates a new terminal and enters `agy --conversation <UUID>` without pressing Enter. Requires the verified standard `~/.gemini/antigravity-cli` namespace; custom and IDE history stores are not CLI resume targets. |
| Pin | `codexHistoryViewer.pinSession` | Pins selected sessions for quick access. |
| Unpin | `codexHistoryViewer.unpinSession` | Removes selected sessions from Pinned. |
| Hide Sessions | `codexHistoryViewer.hideSessions` | Hides selected sessions from visible-only History, Pinned, and Search results without moving or deleting their source files. |
| Show Sessions | `codexHistoryViewer.unhideSessions` | Makes selected hidden sessions visible again. Use the Hidden Only or All display target to select them. |
| Delete | `codexHistoryViewer.deleteSessions` | Permanently deletes verified Codex threads through the official App Server. Deleted history bypasses the trash and cannot be undone or restored. The confirmation reminds you to export any history you need as **Original Data** before deleting it. |
| Custom Title... | `codexHistoryViewer.manageCustomTitle` | Opens the shared custom-title picker for setting or clearing a session title. |
| Set Custom Title... | `codexHistoryViewer.setCustomTitle` | Sets an extension-local display title for the selected session. |
| Clear Custom Title | `codexHistoryViewer.clearCustomTitle` | Removes the extension-local custom title from the selected session. |
| Edit Session Tags/Note... | `codexHistoryViewer.editSessionAnnotation` | Edits tags and note annotations for the selected sessions. Multi-session direct editing applies the same tags and note to every target. |

### Deleting sessions

In 3.2.1, **Delete** is available for eligible Codex sessions in trusted workspaces. For a year, month, or day, every session in the group must be eligible and pass the current view filters. Deletion addresses the whole saved thread and requires the selected file to match the App Server's file. [Deletion safeguards](../SECURITY.md#official-history-deletion-and-codex-unarchive)

If Codex is still writing history and the deletion check fails, wait for the write to finish, refresh the History list, and try again.

Claude Code deletion is paused. A supported public command that this viewer can use to delete a single local conversation through the installed Claude Code CLI or VS Code extension could not be verified. The official Claude Agent SDK provides a deletion API. We did not include the SDK in the public VSIX because we could not confirm the terms for bundling and redistributing it. [Claude Agent SDK license and terms](https://code.claude.com/docs/en/agent-sdk/overview#license-and-terms)

### Transcript links

In the Session Viewer or Markdown transcript for a local Codex session, follow an inline link such as `[Related session](codex://threads/<UUID>)` to open the matching conversation in a separate tab. A file link such as `file.ts:25-27` or `file.ts#L25-L27` selects lines 25 through 27.

## Handoff Actions

Handoff context-menu actions are shown only when `codexHistoryViewer.handoff.enabled` is enabled. `Delete Handoff Files` remains available from the Control view even when handoff context-menu actions are hidden.

Handoff files omit the saved text used for Claude Code progress and thinking cards. Progress reports recorded as ordinary assistant messages remain eligible for the transcript excerpt, subject to its length limit.

**Copy Quick Prompt** and Handoff generation include saved Claude Code additional user input as user context, subject to their excerpt limits. Internal queue notifications remain excluded.

Recreate an existing handoff file to include this input; reusing a previously generated file keeps its saved content.

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Handoff to Claude Code | `codexHistoryViewer.handoffToClaude` | Creates or reuses a Codex or Antigravity handoff file, then requests an unsent Claude Code draft pointing to it. |
| Prepare Handoff to Antigravity... | `codexHistoryViewer.handoffToAntigravity` | Creates or reuses a Codex or Claude Code handoff file, requests a new conversation through the official extension, and copies the prompt. Verify the target conversation, then paste and send it yourself. |
| Prepare Codex Handoff... | `codexHistoryViewer.handoffToCodex` | Creates or reuses an Antigravity handoff file and copies the prompt for manual use in Codex. |
| Create Handoff File | `codexHistoryViewer.createHandoffFile` | Creates or reuses the target session's `handoff.md` without opening another agent. Its completion notification can open the file, copy the handoff prompt, or copy the file's absolute path. |
| Copy Handoff Prompt to Clipboard | `codexHistoryViewer.copyHandoffPrompt` | Copies a prompt that tells the target agent to read the target session's handoff file, creating it first if needed. |
| Copy Handoff File Path to Clipboard | `codexHistoryViewer.copyHandoffPath` | Copies the full path of an active target session's handoff file, creating or refreshing the file first if needed. |
| Open Handoff File | `codexHistoryViewer.openSessionHandoff` | Opens the target session's handoff file, with an option to create it if it does not exist. |

## Tag Operations

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Bulk Rename Tag... | `codexHistoryViewer.renameTagGlobally` | Renames one tag across all annotated sessions. |
| Bulk Delete Tags... | `codexHistoryViewer.deleteTagsGlobally` | Removes selected tags across all annotated sessions. |

## Project Associations

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Project Association... | `codexHistoryViewer.manageProjectAssociation` | Selects a project and manages its workspace or project association, display mode, and association target. |
| Clear Project Association... | `codexHistoryViewer.clearProjectAssociation` | Selects a project and removes its applicable project association after confirmation. |

## Session Export

| Command (EN label) | Command ID | Description |
| --- | --- | --- |
| Export Sessions... | `codexHistoryViewer.exportSessions` | Opens a modal dialog that explains **Markdown**, **Original Data**, and **Metadata Only** for all supported sources. Markdown masks recognized sensitive text. Original Data preserves Codex and Claude Code history files and their metadata. For Antigravity, it exports an unmasked conversation JSONL. [Export masking details](../SECURITY.md#exported-files) |

Markdown files use `<session-id>.md` in the source folder (`codex`, `claude`, or `antigravity`). Antigravity JSONL is saved as `antigravity/<session-id>.jsonl` for any selection. It starts with a versioned session header that includes the title and data-quality notices. Subsequent lines contain user and assistant messages. The title and messages can contain sensitive information. The original-data manifest lists the original Codex and Claude Code files.

Exports from a year, month, or day group include the conversations shown by the current History filters. If a Codex conversation needs a history file outside that selection, Original Data skips that conversation and explains why. Selecting individual conversations allows Original Data to include their required history files.

Original-data export preserves Codex `.jsonl.zst` histories. Markdown export reads compressed data with the bundled Zstandard decoder. [Decoder details](../SECURITY.md#compressed-codex-histories)

Markdown output includes saved Claude Code progress updates, thinking text, additional user input, supported voice call transcripts, named plugin notes, and automatic model switch notices. Metadata exports include only bookmarks created in Codex History Viewer.
