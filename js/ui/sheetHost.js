// The single bottom sheet. It is a native <dialog>, so Escape, focus trapping
// and the dimmed backdrop come from the browser.

export function createSheetHost(dialog) {
  let render = null; // returns { title, body, wide?, kind? } for what is showing

  function paint() {
    const { title, body, wide, kind } = render();
    dialog.classList.toggle('wide', Boolean(wide));
    // Hide the inline Matchup result behind the Result sheet so scores aren't shown twice
    document.body.classList.toggle('sheet-result-open', kind === 'result');
    dialog.innerHTML = `
      <div class="sheet-bar">
        <span class="grabber" aria-hidden="true"></span>
        <h2 id="sheet-title">${title}</h2>
        <button class="pill quiet" data-action="close-sheet" data-key="close-sheet">Close</button>
      </div>
      <div class="sheet-body">${body}</div>`;
  }

  // A tap on the dimmed area (the dialog itself, not its contents) closes it
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    // This event arrives a moment after close(). If another sheet has been
    // opened in the meantime, leave it alone.
    if (dialog.open) return;
    render = null;
    document.body.classList.remove('sheet-result-open');
    dialog.innerHTML = '';
  });

  return {
    open(renderContent) {
      render = renderContent;
      paint();
      if (!dialog.open) dialog.showModal();
      dialog.querySelector('.sheet-body').scrollTop = 0;
    },
    /** Redraw after the game state changes. */
    refresh() {
      if (!render || !dialog.open) return;
      const scroll = dialog.querySelector('.sheet-body').scrollTop;
      paint();
      dialog.querySelector('.sheet-body').scrollTop = scroll;
    },
    close() {
      if (dialog.open) dialog.close();
    },
    element: dialog,
  };
}
