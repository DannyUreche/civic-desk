import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MetaList } from './MetaList'

describe('MetaList', () => {
  it('lists each fact on its own and leaves out the empty ones', () => {
    render(<MetaList items={['Taxe și impozite', null, false, '', 'Ghișeul 2', undefined]} />)

    const facts = screen.getAllByRole('listitem')
    expect(facts.map((fact) => fact.textContent)).toEqual(['Taxe și impozite', 'Ghișeul 2'])
    expect(screen.getByRole('list').textContent).not.toContain('·')
  })
})
