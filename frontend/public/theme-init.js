// Applies the saved theme before the first paint (same rule as src/theme.ts). Loaded by index.html.
try {
  var saved = localStorage.getItem('civicdesk.theme')
  if (saved === 'dark' || (!saved && matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark')
  }
} catch {
  // No storage (private mode): the light theme stays.
}
