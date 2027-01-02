import { MongoClient, MongoServerError, ObjectId } from 'mongodb'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MessageEntity } from '../entities/message.entity'
import { MessageRepository } from './message.repository'

describe(MessageRepository.name, () => {
  let messageRepository: MessageRepository
  let client: MongoClient

  beforeAll(async () => {
    const uri = process.env.__MONGODB_URI__!
    client = new MongoClient(uri)
    await client.connect()

    const database = client.db('pdf_studio_test')

    messageRepository = new MessageRepository(database)
    await messageRepository.init()
  })

  afterAll(async () => {
    await client.close()
  })

  it('should create a message', async () => {
    const returned = await messageRepository.create(new MessageEntity({
      telegram_user: { id: 1, is_bot: false, first_name: 'Test' },
      text: 'Hello, world!',
    }))

    expect(returned).toEqual({
      _id: expect.any(ObjectId),
      telegram_user: { id: 1, is_bot: false, first_name: 'Test' },
      text: 'Hello, world!',
      created_at: expect.any(Date),
      updated_at: expect.any(Date),
    })
  })

  it('should reject a message with invalid text type', async () => {
    const database = client.db('pdf_studio_test')
    await expect(
      database.collection('messages').insertOne({
        telegram_user: { id: 1, is_bot: false, first_name: 'Test' },
        text: 123,
        created_at: new Date(),
        updated_at: new Date(),
      }),
    ).rejects.toThrowError(MongoServerError)
  })

  it('should create indexes for telegram_user.id and created_at', async () => {
    const database = client.db('pdf_studio_test')
    const indexes = await database.collection('messages').indexes()
    const indexKeys = indexes.flatMap(index => Object.keys(index.key))
    expect(indexKeys).toContain('telegram_user.id')
    expect(indexKeys).toContain('created_at')
  })

  describe('validator introspection', () => {
    it('should have correct bsonType for text field', () => {
      const repo = new MessageRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.text.bsonType).toBe('string')
    })

    it('should have correct bsonType for telegram_user field', () => {
      const repo = new MessageRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.telegram_user.bsonType).toBe('object')
    })

    it('should have correct bsonType for created_at field', () => {
      const repo = new MessageRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.created_at.bsonType).toBe('date')
    })

    it('should have correct bsonType for updated_at field', () => {
      const repo = new MessageRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.updated_at.bsonType).toBe('date')
    })
  })

  describe('indexes introspection', () => {
    it('should have telegram_user.id in indexes array', () => {
      const repo = new MessageRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('telegram_user.id')
    })

    it('should have created_at in indexes array', () => {
      const repo = new MessageRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('created_at')
    })
  })
})
