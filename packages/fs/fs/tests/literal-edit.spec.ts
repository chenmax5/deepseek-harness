/**
 * Tests for the seam's pure literal-edit helpers: the LF normalization,
 * occurrence counting, and guarded replacement shared by the local backend and
 * the staged-write path. These semantics have exactly one home here; the
 * backend tests exercise the same functions through the fs-local re-exports.
 */

import { describe, expect, it } from 'vitest'
import { applyLiteralEdit, normalizeLineEndings } from '@deepseek-ai/dsh-fs'

describe('normalizeLineEndings', () => {
  it('collapses CRLF to LF and leaves lone CR bytes untouched', () => {
    expect(normalizeLineEndings('one\r\ntwo')).toBe('one\ntwo')
    expect(normalizeLineEndings('a\rb')).toBe('a\rb')
    expect(normalizeLineEndings('plain')).toBe('plain')
  })
})

describe('applyLiteralEdit', () => {
  it('replaces a unique match', () => {
    expect(applyLiteralEdit('a b c', 'b', 'X', false, 'f')).toEqual({ content: 'a X c', replacements: 1 })
  })

  it('rejects zero matches', () => {
    expect(() => applyLiteralEdit('a b c', 'z', 'X', false, 'f')).toThrow(expect.objectContaining({ code: 'FS_EDIT_NOT_FOUND' }))
  })

  it('rejects an empty oldString without scanning forever', () => {
    expect(() => applyLiteralEdit('a b c', '', 'X', false, 'f')).toThrow(expect.objectContaining({ code: 'FS_EDIT_NOT_FOUND' }))
  })

  it('rejects multiple matches without replaceAll', () => {
    expect(() => applyLiteralEdit('a a a', 'a', 'X', false, 'f')).toThrow(expect.objectContaining({ code: 'FS_AMBIGUOUS_EDIT' }))
  })

  it('replaces all matches with replaceAll', () => {
    expect(applyLiteralEdit('a a a', 'a', 'X', true, 'f')).toEqual({ content: 'X X X', replacements: 3 })
  })

  it('matches across normalized line endings', () => {
    expect(applyLiteralEdit('one\ntwo', 'one\ntwo', 'x', false, 'f').replacements).toBe(1)
  })
})
