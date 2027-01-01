import { MongoClient, MongoServerError, ObjectId } from 'mongodb'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FeedbackEntity } from '../entities/feedback.entity'
import { FeedbackRepository } from './feedback.repository'

describe(FeedbackRepository.name, () => {
  let feedbackRepository: FeedbackRepository
  let client: MongoClient

  beforeAll(async () => {
    const uri = process.env.__MONGODB_URI__!
    client = new MongoClient(uri)
    await client.connect()

    const database = client.db('pdf_studio_test')

    feedbackRepository = new FeedbackRepository(database)
    await feedbackRepository.init()
  })

  afterAll(async () => {
    await client.close()
  })

  it('should create a feedback', async () => {
    const returned = await feedbackRepository.create(new FeedbackEntity({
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

  describe('count', () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('feedbacks').deleteMany({})
    })

    it('should return 0 for empty collection', async () => {
      const count = await feedbackRepository.count()
      expect(count).toBe(0)
    })

    it('should count all documents', async () => {
      await feedbackRepository.create(new FeedbackEntity({
        telegram_user: { id: 1, is_bot: false, first_name: 'User 1' },
        text: 'Feedback 1',
      }))
      await feedbackRepository.create(new FeedbackEntity({
        telegram_user: { id: 2, is_bot: false, first_name: 'User 2' },
        text: 'Feedback 2',
      }))

      const count = await feedbackRepository.count()
      expect(count).toBe(2)
    })
  })

  it('should reject a feedback with invalid text type', async () => {
    const database = client.db('pdf_studio_test')
    await expect(
      database.collection('feedbacks').insertOne({
        telegram_user: { id: 1, is_bot: false, first_name: 'Test' },
        text: 123,
        created_at: new Date(),
      }),
    ).rejects.toThrowError(MongoServerError)
  })

  describe('validator introspection', () => {
    it('should have correct bsonType for text field', () => {
      const repo = new FeedbackRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.text.bsonType).toBe('string')
    })

    it('should have correct bsonType for telegram_user field', () => {
      const repo = new FeedbackRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.telegram_user.bsonType).toBe('object')
    })

    it('should have correct bsonType for created_at field', () => {
      const repo = new FeedbackRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.created_at.bsonType).toBe('date')
    })
  })
})
