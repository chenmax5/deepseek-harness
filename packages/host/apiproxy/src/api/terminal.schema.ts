/**
 * terminal domain zod schemas (names derived from map keys).
 */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import { sessionIdSchema } from './sessions.schema.ts'

/** Wire PTY status union. */
const terminalStatusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('running') }),
  z.object({
    kind: z.literal('exited'),
    exitCode: z.number().nullable(),
    signal: z.string().nullable(),
  }),
])

/** One owner-visible terminal row. */
export const terminalSnapshotSchema = z.object({
  sessionId: z.string().min(1),
  name: z.string().optional(),
  type: z.string(),
  pid: z.number().optional(),
  status: terminalStatusSchema,
})

/** terminal.open request payload. */
export const terminalOpenRequestSchema = z.object({
  sessionId: sessionIdSchema,
  type: z.string().min(1),
  name: z.string().optional(),
  cwd: z.string().optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.open'>>>

/** terminal.open response value. */
export const terminalOpenValueSchema = terminalSnapshotSchema
  .extend({ motd: z.string() }) satisfies z.ZodType<Wire<ResponseValue<'terminal.open'>>>

/** terminal.read request payload. */
export const terminalReadRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
  offset: z.number().int().nonnegative().optional(),
  count: z.number().int().positive().optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.read'>>>

/** terminal.read response value. */
export const terminalReadValueSchema = z.object({
  text: z.string(),
  totalLines: z.number().int().nonnegative(),
  lineBegin: z.number().int().nonnegative(),
  lineEnd: z.number().int().nonnegative(),
  truncated: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.read'>>>

/** terminal.readRaw request payload. */
export const terminalReadRawRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
  offset: z.number().int().nonnegative(),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.readRaw'>>>

/** terminal.readRaw response value. */
export const terminalReadRawValueSchema = z.object({
  text: z.string(),
  next: z.number().int().nonnegative(),
  truncated: z.boolean(),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.readRaw'>>>

/** terminal.write request payload. */
export const terminalWriteRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
  text: z.string(),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.write'>>>

/** terminal.write response value. */
export const terminalWriteValueSchema = z.object({
  delivered: z.literal(true),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.write'>>>

/** terminal.resize request payload. */
export const terminalResizeRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
  rows: z.number().int().positive(),
  cols: z.number().int().positive(),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.resize'>>>

/** terminal.resize response value. */
export const terminalResizeValueSchema = z.object({
  rows: z.number().int().positive(),
  cols: z.number().int().positive(),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.resize'>>>

/** terminal.send request payload. */
export const terminalSendRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
  text: z.string(),
  submit: z.boolean().optional(),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.send'>>>

/** terminal.send response value. */
export const terminalSendValueSchema = z.object({
  sessionId: z.string(),
  viewport: z.string(),
  waitReason: z.enum(['stdin_read', 'inferred_idle', 'timeout', 'session_exit']),
  sessionStatus: terminalStatusSchema,
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.send'>>>

/** terminal.signal request payload. */
export const terminalSignalRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
  signal: z.enum(['SIGINT', 'SIGTERM', 'SIGKILL', 'SIGTSTP', 'SIGHUP']),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.signal'>>>

/** terminal.signal response value. */
export const terminalSignalValueSchema = z.object({
  delivered: z.literal(true),
  targetPgid: z.number().int(),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.signal'>>>

/** terminal.close request payload. */
export const terminalCloseRequestSchema = z.object({
  sessionId: sessionIdSchema,
  terminalId: z.string().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.close'>>>

/** terminal.close response value. */
export const terminalCloseValueSchema = z.object({
  sessionId: z.string(),
  outcome: z.enum(['closed', 'already-closing']),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.close'>>>

/** terminal.list request payload. */
export const terminalListRequestSchema = z.object({
  sessionId: sessionIdSchema,
}) satisfies z.ZodType<Wire<RequestPayload<'terminal.list'>>>

/** terminal.list response value. */
export const terminalListValueSchema = z.object({
  items: z.array(terminalSnapshotSchema),
}) satisfies z.ZodType<Wire<ResponseValue<'terminal.list'>>>
