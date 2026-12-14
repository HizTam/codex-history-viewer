// Share the toggle indicator and side-by-side row alignment across the history views.
(function () {
  const svgStart = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">';
  const nowrapIcon = svgStart + '<path data-word-wrap-icon="off" fill="none" d="M2.5 4h11M2.5 8h11M2.5 12h11"/></svg>';
  const wrapIcon = svgStart + '<path data-word-wrap-icon="on" fill="none" d="M2.5 4h11M2.5 7.75h8.25a2.5 2.5 0 0 1 0 5H7.5m1.75-1.75-1.75 1.75 1.75 1.75M2.5 11.5h2.25"/></svg>';
  const diffColumns = [
    ".patchDiffLineColumn-left .patchDiffLineNo",
    ".patchDiffLineColumn-right .patchDiffLineNo",
    ".patchDiffTextColumn-left .patchDiffText",
    ".patchDiffTextColumn-right .patchDiffText",
  ];

  function syncButton(button, wrapped) {
    const pressed = String(wrapped);
    if (button.getAttribute("aria-pressed") === pressed) return;
    button.innerHTML = wrapped ? wrapIcon : nowrapIcon;
    button.setAttribute("aria-pressed", pressed);
  }

  function alignDiffHunks(hunks, align = true) {
    const columnsByHunk = Array.from(hunks, hunk => diffColumns.map(selector => hunk.querySelectorAll(selector)));
    for (const columns of columnsByHunk) {
      for (const column of columns) {
        for (const cell of column) cell.style.minHeight = "";
      }
    }
    if (!align) return;

    // Measure every hunk before writing heights, so each hunk does not force another layout.
    const heightsByHunk = columnsByHunk.map(columns => {
      const rowCount = Math.max(...columns.map(column => column.length));
      return Array.from({ length: rowCount }, (_, index) => {
        return Math.ceil(Math.max(...columns.map(column => column[index]?.getBoundingClientRect().height ?? 0)));
      });
    });
    columnsByHunk.forEach((columns, hunkIndex) => {
      const heights = heightsByHunk[hunkIndex];
      for (const column of columns) {
        column.forEach((cell, rowIndex) => { cell.style.minHeight = `${heights[rowIndex]}px`; });
      }
    });
  }

  function alignDiffRows(hunk, align = true) {
    alignDiffHunks([hunk], align);
  }

  globalThis.CHVWordWrap = Object.freeze({ syncButton, alignDiffRows, alignDiffHunks });
})();
