// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import type { Names } from '@/utils/types'
import { validateNameField } from '../utils'

type Category = keyof Names
type FieldType = 'deadname' | 'properName'

/** Renders the input and error elements the options page provides for the first row of a category. */
function renderField(category: Category) {
  const input = document.createElement('input')
  const error = document.createElement('p')
  error.id = `nameField-error-${category}-0`
  document.body.replaceChildren(input, error)
  return { input, error }
}

function validate(input: HTMLInputElement, category: Category, type: FieldType, mappings: [string, string]) {
  const names: Names = { first: [], middle: [], last: [], email: [] }
  names[category] = [{ mappings }]
  input.value = type === 'deadname' ? mappings[0] : mappings[1]
  validateNameField({ target: input, type, nameCategory: category, index: 0, names })
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('validateNameField', () => {
  it.each(['', '  '])('should allow a blank middle proper name (%j)', (properName) => {
    const { input, error } = renderField('middle')
    validate(input, 'middle', 'properName', ['Marie', properName])

    expect(error.textContent).toBe('')
    expect(input.ariaInvalid).not.toBe('true')
  })

  it('should clear an existing error when a middle proper name is blanked', () => {
    const { input, error } = renderField('middle')
    validate(input, 'middle', 'properName', ['Marie', 'Marie'])
    expect(error.textContent).toBe('Cannot set deadname to proper name')
    expect(input.ariaInvalid).toBe('true')

    validate(input, 'middle', 'properName', ['Marie', ''])
    expect(error.textContent).toBe('')
    expect(input.ariaInvalid).toBe('false')
    expect(input.hasAttribute('aria-describedby')).toBe(false)
  })

  it.each([
    ['first', 'Jane', 'Proper name must not be empty'],
    ['last', 'Doe', 'Proper name must not be empty'],
    ['email', 'jane@example.com', 'New email must not be empty'],
  ] as const)('should reject a blank proper name for %s', (category, deadname, message) => {
    const { input, error } = renderField(category)
    validate(input, category, 'properName', [deadname, ''])

    expect(error.textContent).toBe(message)
    expect(input.ariaInvalid).toBe('true')
  })

  it.each([
    ['first', 'Deadname must not be empty'],
    ['middle', 'Deadname must not be empty'],
    ['last', 'Deadname must not be empty'],
    ['email', 'Old email must not be empty'],
  ] as const)('should reject a blank deadname for %s', (category, message) => {
    const { input, error } = renderField(category)
    validate(input, category, 'deadname', ['', 'Alex'])

    expect(error.textContent).toBe(message)
    expect(input.ariaInvalid).toBe('true')
  })
})
