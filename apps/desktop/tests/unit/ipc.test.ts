import { describe, expect, it } from 'vitest'
import { dispatch, type IpcHandlers } from '../../src/main/ipc/router'

const handlers: Partial<IpcHandlers> = {
  'app:ping': ({ message }) => ({ reply: `pong: ${message}`, receivedAt: 'now' }),
  'app:info': () => ({ name: 'Job Finder', version: '0.0.0', platform: 'test', dataDir: '/tmp' }),
  'db:health': () => {
    throw new Error('database closed')
  }
}

describe('ipc dispatch', () => {
  it('round-trips a valid request', async () => {
    const result = await dispatch(handlers, 'app:ping', { message: 'hi' })
    expect(result).toEqual({ ok: true, data: { reply: 'pong: hi', receivedAt: 'now' } })
  })

  it('accepts channels without a payload', async () => {
    const result = await dispatch(handlers, 'app:info', undefined)
    expect(result.ok).toBe(true)
  })

  it('rejects unknown channels', async () => {
    const result = await dispatch(handlers, 'fs:delete', {})
    expect(result).toMatchObject({ ok: false })
  })

  it('rejects invalid payloads', async () => {
    const result = await dispatch(handlers, 'app:ping', { message: 42 })
    expect(result.ok).toBe(false)
  })

  it('turns handler errors into error results', async () => {
    const result = await dispatch(handlers, 'db:health', undefined)
    expect(result).toEqual({ ok: false, error: 'database closed' })
  })
})
