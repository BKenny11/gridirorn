// Short messages ("Not enough gold"). The element is a popover so that it can
// appear above an open sheet.

let timer = 0;

export function toast(message) {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.hidePopover?.();
  element.showPopover?.();
  element.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => {
    element.classList.remove('show');
    element.hidePopover?.();
  }, 3200);
}
