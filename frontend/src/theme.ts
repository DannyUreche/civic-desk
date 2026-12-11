export type Theme = 'light' | 'dark'

const KEY = 'civicdesk.theme'

/** The saved choice, else the system preference. index.html applies the same rule before React starts. */
export function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

export function setTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  window.dispatchEvent(new Event('civicdesk:theme'))
}
