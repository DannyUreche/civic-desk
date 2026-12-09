/** DOM id of a dynamic form field: shared by the form, the error summary and the wizard. */
export function fieldId(name: string): string {
  return `field-${name}`
}
