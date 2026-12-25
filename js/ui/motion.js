// Score count-up on the result sheet.

const DURATION = 900;

export function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const element of root.querySelectorAll('[data-count-to]')) {
    const target = Number(element.dataset.countTo);
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / DURATION);
      const eased = 1 - (1 - t) ** 3;
      element.textContent = (target * eased).toFixed(2);
      if (t < 1 && element.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // Frames pause in background tabs: always land on the real number
    setTimeout(() => (element.textContent = target.toFixed(2)), DURATION + 100);
  }
}
