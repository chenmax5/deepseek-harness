/**
 * host domain zod schemas (names derived from map keys).
 */

import { z } from 'zod'
import type { DirectoryEntry, PatchApplyRequest } from './host.ts'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import { sessionIdSchema } from './sessions.schema.ts'

/** host.describe request payload (empty object literal). */
export const hostDescribeRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'host.describe'>>>

/** host.describe response value. */
export const hostDescribeValueSchema = z.object({
  version: z.string(),
  cwd: z.string(),
  provider: z.string().optional(),
  model: z.string().optional(),
  attachedSessions: z.number().int().nonnegative(),
  canOpenPath: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.describe'>>>

/** host.pickDirectory request payload (empty object literal). */
export const hostPickDirectoryRequestSchema = z.object({}) satisfies z.ZodType<Wire<RequestPayload<'host.pickDirectory'>>>

/** host.pickDirectory response value; null means the user cancelled. */
export const hostPickDirectoryValueSchema = z.object({
  path: z.string().nullable(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.pickDirectory'>>>

/** Directory row shared by listing entries and breadcrumb crumbs. */
export const directoryEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  hidden: z.boolean(),
}) satisfies z.ZodType<Wire<DirectoryEntry>>

/** host.listDirectory request payload; an absent path lists the home directory. */
export const hostListDirectoryRequestSchema = z.object({
  path: z.string().optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'host.listDirectory'>>>

/** host.listDirectory response value. */
export const hostListDirectoryValueSchema = z.object({
  path: z.string(),
  home: z.string(),
  crumbs: z.array(directoryEntrySchema),
  entries: z.array(directoryEntrySchema),
  truncated: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.listDirectory'>>>

/** host.createDirectory request payload: name must be one plain path segment. */
export const hostCreateDirectoryRequestSchema = z.object({
  path: z.string(),
  name: z.string(),
}).refine(
  payload => payload.name.trim() !== '' && payload.name !== '.' && payload.name !== '..'
    && !/[/\\]/.test(payload.name),
  { message: 'host.createDirectory requires a single non-blank path segment name' },
) satisfies z.ZodType<Wire<RequestPayload<'host.createDirectory'>>>

/** host.createDirectory response value: the created directory's absolute path. */
export const hostCreateDirectoryValueSchema = z.object({
  path: z.string(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.createDirectory'>>>
/** host.openPath request payload. */
export const hostOpenPathRequestSchema = z.object({
  path: z.string().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'host.openPath'>>>

/** host.openPath response value. */
export const hostOpenPathValueSchema = z.object({
  opened: z.literal(true),
}) satisfies z.ZodType<Wire<ResponseValue<'host.openPath'>>>

/** host.openTerminal request payload. */
export const hostOpenTerminalRequestSchema = z.object({
  sessionId: sessionIdSchema,
}) satisfies z.ZodType<Wire<RequestPayload<'host.openTerminal'>>>

/** host.openTerminal response value. */
export const hostOpenTerminalValueSchema = z.object({
  opened: z.literal(true),
}) satisfies z.ZodType<Wire<ResponseValue<'host.openTerminal'>>>

/** One diff hunk, verbatim from the write/edit tool views. */
export const patchHunkSchema = z.object({
  path: z.string().min(1),
  oldText: z.string().nullable(),
  newText: z.string(),
}) satisfies z.ZodType<Wire<NonNullable<PatchApplyRequest['hunk']>>>

/** host.applyPatch request payload. */
export const hostApplyPatchRequestSchema = z.object({
  sessionId: sessionIdSchema,
  hunk: patchHunkSchema,
  direction: z.enum(['apply', 'revert']),
}) satisfies z.ZodType<Wire<RequestPayload<'host.applyPatch'>>>

/** host.applyPatch response value: the display path of the mutated target. */
export const hostApplyPatchValueSchema = z.object({
  path: z.string(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.applyPatch'>>>

/** host.search request payload. */
export const hostSearchRequestSchema = z.object({
  root: z.string().min(1),
  query: z.string(),
  limit: z.number().int().positive().max(200).optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'host.search'>>>

/** One host.search result row. */
const hostSearchEntrySchema = z.object({
  path: z.string(),
  name: z.string(),
  type: z.enum(['file', 'directory']),
  relative: z.string(),
})

/** host.search response value: the bounded hit list plus the cut flag. */
export const hostSearchValueSchema = z.object({
  items: z.array(hostSearchEntrySchema),
  truncated: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.search'>>>

/** One file-addressed request (shared by readFile/writeFile/listFiles). */
export const hostFileRequestSchema = z.object({
  path: z.string().min(1),
  cwd: z.string().optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'host.readFile'>>>

/** host.readFile response value. */
export const hostReadFileValueSchema = z.object({
  path: z.string(),
  content: z.string(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.readFile'>>>

/** host.writeFile request payload. */
export const hostWriteFileRequestSchema = hostFileRequestSchema.extend({
  content: z.string(),
}) satisfies z.ZodType<Wire<RequestPayload<'host.writeFile'>>>

/** host.writeFile response value. */
export const hostWriteFileValueSchema = z.object({
  path: z.string(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.writeFile'>>>

/** host.setStagedWrites request payload. */
export const hostSetStagedWritesRequestSchema = z.object({
  sessionId: sessionIdSchema,
  enabled: z.boolean(),
}) satisfies z.ZodType<Wire<RequestPayload<'host.setStagedWrites'>>>

/** host.setStagedWrites response value. */
export const hostSetStagedWritesValueSchema = z.object({
  enabled: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.setStagedWrites'>>>

/** One host.listFiles result row. */
const hostListFilesEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  type: z.enum(['file', 'directory']),
  hidden: z.boolean(),
})

/** host.listFiles response value. */
export const hostListFilesValueSchema = z.object({
  path: z.string(),
  entries: z.array(hostListFilesEntrySchema),
  truncated: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'host.listFiles'>>>
