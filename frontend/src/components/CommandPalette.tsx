import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { useNavigate } from 'react-router'
import { useRoles } from '../auth/useRoles'
import { currentTheme, setTheme } from '../theme'
import { COMMAND_PALETTE_EVENT, navItems } from './navigation'

interface Command {
  id: string
  label: string
  hint: string
  run: () => void
}

const REGISTRATION_NUMBER = /^CD-\d{4}-\d{6}$/i

/** Lower-case, without Romanian diacritics, so "cerere" finds "Cererile mele" and "angajari" finds "Angajări". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/**
 * Ctrl+K (Cmd+K) opens a search over every page and a few actions. A modal dialog with a combobox:
 * arrows move through the list, Enter runs the command, Escape closes and focus returns to where it was.
 */
export function CommandPalette() {
  const { t, i18n } = useTranslation()
  const auth = useAuth()
  const { roles } = useRoles()
  const navigate = useNavigate()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(COMMAND_PALETTE_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(COMMAND_PALETTE_EVENT, onOpen)
    }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || typeof dialog.showModal !== 'function') return
    if (open && !dialog.open) {
      setQuery('')
      setActive(0)
      dialog.showModal()
      inputRef.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  const commands = useMemo<Command[]>(() => {
    const go = (to: string) => () => void navigate(to)
    const list: Command[] = navItems(roles, auth.isAuthenticated).map((item) => ({
      id: `nav-${item.key}`,
      label: t(`nav.${item.key}`),
      hint: t('palette.page'),
      run: go(item.to),
    }))
    if (auth.isAuthenticated) {
      list.push({ id: 'notifications', label: t('nav.notifications'), hint: t('palette.page'), run: go('/notifications') })
    }
    list.push(
      {
        id: 'theme',
        label: currentTheme() === 'dark' ? t('palette.lightTheme') : t('palette.darkTheme'),
        hint: t('palette.action'),
        run: () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'language',
        label: t('palette.language', { language: t('language.other') }),
        hint: t('palette.action'),
        run: () => void i18n.changeLanguage(i18n.language === 'ro' ? 'en' : 'ro'),
      },
    )
    return list
    // open: the theme label is read again each time the palette opens.
  }, [roles, auth.isAuthenticated, t, i18n, navigate, open]) // eslint-disable-line react-hooks/exhaustive-deps

  const trimmed = query.trim()
  const results = useMemo(() => {
    const found = trimmed ? commands.filter((command) => fold(command.label).includes(fold(trimmed))) : commands
    if (REGISTRATION_NUMBER.test(trimmed)) {
      const number = trimmed.toUpperCase()
      return [
        { id: 'track-number', label: t('palette.trackNumber', { number }), hint: t('palette.action'), run: () => void navigate(`/track?number=${number}`) },
        ...found,
      ]
    }
    return found
  }, [commands, trimmed, t, navigate])

  const run = (command: Command | undefined) => {
    if (!command) return
    setOpen(false)
    command.run()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => (results.length === 0 ? 0 : (i + 1) % results.length))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => (results.length === 0 ? 0 : (i - 1 + results.length) % results.length))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      run(results[active])
    }
  }

  const activeId = results[active] ? `${listId}-${results[active].id}` : undefined

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('palette.title')}
      onClose={() => setOpen(false)}
      onClick={(event) => {
        if (event.target === dialogRef.current) setOpen(false)
      }}
      className="m-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] rounded-surface border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-brand-950/50"
    >
      <div className="border-b border-slate-200 p-3">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          aria-label={t('palette.search')}
          placeholder={t('palette.placeholder')}
          className="input border-0"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul id={listId} role="listbox" aria-label={t('palette.results')} className="max-h-80 overflow-y-auto p-2">
        {results.map((command, index) => (
          <li
            key={command.id}
            id={`${listId}-${command.id}`}
            role="option"
            aria-selected={index === active}
            className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-2 ${
              index === active ? 'bg-brand-100 text-brand-900' : 'text-slate-900'
            }`}
            onMouseMove={() => setActive(index)}
            onClick={() => run(command)}
          >
            <span className="font-medium">{command.label}</span>
            <span className="text-sm text-slate-700">{command.hint}</span>
          </li>
        ))}
        {results.length === 0 && <li className="px-3 py-2 text-slate-700">{t('palette.empty')}</li>}
      </ul>
      <p className="border-t border-slate-200 px-4 py-2 text-sm text-slate-700">{t('palette.help')}</p>
    </dialog>
  )
}
