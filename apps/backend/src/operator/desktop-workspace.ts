/** Presentation-only navigation for role-specific desktop workspaces. */
export function createDesktopWorkspace(
  root: HTMLElement,
  title: string,
  items: readonly { label: string; panel: string }[],
  navigate: (panel: string) => void,
) {
  const brand = document.createElement('div');
  brand.className = 'admin-brand';
  const name = document.createElement('strong');
  name.textContent = 'نوردکاران';
  const subtitle = document.createElement('span');
  subtitle.textContent = title;
  brand.append(name, subtitle);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'جمع‌کردن منو';
  toggle.setAttribute('aria-expanded', 'true');
  const nav = document.createElement('nav');
  nav.id = 'procurement-navigation';
  nav.setAttribute('aria-label', 'ناوبری خرید');
  toggle.setAttribute('aria-controls', nav.id);
  toggle.addEventListener('click', () => {
    nav.hidden = !nav.hidden;
    toggle.setAttribute('aria-expanded', String(!nav.hidden));
    toggle.textContent = nav.hidden ? 'نمایش منو' : 'جمع‌کردن منو';
  });
  const buttons = new Map<string, HTMLButtonElement>();
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.label;
    button.dataset.panel = item.panel;
    button.addEventListener('click', () => navigate(item.panel));
    nav.append(button);
    buttons.set(item.panel, button);
  }
  root.replaceChildren(brand, toggle, nav);
  return {
    active(panel: string) {
      for (const [key, button] of buttons) {
        if (key === panel) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      }
    },
  };
}
