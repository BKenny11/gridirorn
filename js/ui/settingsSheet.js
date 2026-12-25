// Settings and playtest tools: seed, restart, rules, run log, debug mode.

export function settingsSheet(getContext) {
  return () => {
    const { state, ui } = getContext();
    // Skip two-tap confirmation when the run is already over
    const confirmRestart = state.outcome ? '' : 'data-confirm="Tap again to restart"';
    const confirmNew = state.outcome ? '' : 'data-confirm="Tap again to start over"';
    return {
      title: 'Settings',
      body: `
        <section class="card setting">
          <label for="seed-input">Seed</label>
          <input id="seed-input" data-key="seed-input" type="number" min="0" step="1" value="${state.seed}">
          <p class="note">The same seed and the same choices always give the same season.</p>
          <div class="button-row">
            <button class="pill primary" data-action="restart" ${confirmRestart}
                    data-key="restart">Restart this seed</button>
            <button class="pill glass" data-action="new-season" ${confirmNew}
                    data-key="new-season">New random season</button>
          </div>
        </section>
        <section class="card setting">
          <div class="button-row">
            <button class="pill glass" data-action="rules" data-key="rules">Read the rules</button>
            <button class="pill glass" data-action="copy-log" data-key="copy-log">Copy run log</button>
          </div>
        </section>
        <section class="card setting">
          <label class="switch">
            <input type="checkbox" id="debug-toggle" data-key="debug-toggle" ${ui.debug ? 'checked' : ''}>
            <span>Debug mode</span>
          </label>
          <p class="note">Shows what each player is about to score and adds <code>window.GAC</code> for the console.</p>
        </section>`,
    };
  };
}

/** Shown only when the browser refuses clipboard access. */
export function manualCopySheet(text) {
  return () => ({
    title: 'Run log',
    body: `
      <p class="note">Copying was blocked. Select all of the text below and copy it.</p>
      <textarea class="log-text" readonly>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</textarea>`,
  });
}
