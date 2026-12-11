import type { Requirement } from '../../api/dossierApi'

/**
 * What the agent does with one file, in order: read it, recognise the kind, then only the rules this
 * requirement really has (the same ones DossierChecker applies on the server).
 */
export function agentStepKeys(requirement: Requirement): string[] {
  return [
    'read',
    'kind',
    requirement.maxPages ? 'pages' : null,
    requirement.maxAgeMonths ? 'issued' : null,
    requirement.mustBeValid ? 'valid' : null,
    requirement.nameMustMatch ? 'name' : null,
  ].filter((key): key is string => key !== null)
}
