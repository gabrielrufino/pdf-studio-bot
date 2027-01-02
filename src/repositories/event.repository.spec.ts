import { MongoClient, MongoServerError } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EventEntity } from '../entities/event.entity'
import { EventEnum } from '../enums/event.enum'
import { EventRepository } from './event.repository'

describe(EventRepository.name, () => {
  let eventRepository: EventRepository
  let client: MongoClient

  beforeAll(async () => {
    const uri = process.env.__MONGODB_URI__!
    process.env.MONGODB_CONNECTION_STRING = uri
    client = new MongoClient(uri)
    const database = client.db('pdf_studio_test')

    eventRepository = new EventRepository(database)
    await eventRepository.init()
  })

  afterAll(async () => {
    await client.close()
  })

  it('should insert event successfully', async () => {
    const returned = await eventRepository.create(new EventEntity({
      event: EventEnum.CommandStart,
      telegram_user: { id: 123, is_bot: false, first_name: 'John' },
    }))

    expect(returned).toBeDefined()
    expect(returned.event).toBe(EventEnum.CommandStart)
  })

  it('should fail schema validation if event is invalid', async () => {
    await expect(
      eventRepository.create(new EventEntity({
        event: 'invalid_event' as EventEnum,
        telegram_user: { id: 123, is_bot: false, first_name: 'John' },
      })),
    ).rejects.toThrowError(MongoServerError)
  })

  it('should create indexes for telegram_user.id and created_at', async () => {
    const database = client.db('pdf_studio_test')
    const indexes = await database.collection('events').indexes()
    const indexKeys = indexes.flatMap(index => Object.keys(index.key))
    expect(indexKeys).toContain('telegram_user.id')
    expect(indexKeys).toContain('created_at')
  })

  describe('indexes introspection', () => {
    it('should have telegram_user.id in indexes array', () => {
      const repo = new EventRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('telegram_user.id')
    })

    it('should have created_at in indexes array', () => {
      const repo = new EventRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('created_at')
    })
  })
})
