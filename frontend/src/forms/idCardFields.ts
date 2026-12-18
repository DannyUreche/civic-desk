import type { IdCardData } from '../api/documentApi'
import type { FieldDefinition } from '../api/types'

/** Form fields the card can fill, by field name (a request type opts in by naming its fields so). */
export const FROM_CARD: Record<string, (card: IdCardData) => string | null> = {
  cnp: (card) => card.cnp,
  address: (card) => card.address,
  lastName: (card) => card.lastName,
  firstName: (card) => card.firstName,
  fullName: (card) => [card.firstName, card.lastName].filter(Boolean).join(' ') || null,
}

/** True when the form has at least one field the identity card can fill. */
export function canAutofill(fields: FieldDefinition[]): boolean {
  return fields.some((f) => f.name in FROM_CARD)
}

