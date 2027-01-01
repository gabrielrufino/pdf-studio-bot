import { MongoClient, ObjectId } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PaymentEntity } from '../entities/payment.entity'
import { CurrencyEnum } from '../enums/currency.enum'
import { PaymentRepository } from './payment.repository'

describe(PaymentRepository.name, () => {
  let paymentRepository: PaymentRepository
  let client: MongoClient

  beforeAll(async () => {
    const uri = process.env.__MONGODB_URI__!
    client = new MongoClient(uri)
    await client.connect()
    const database = client.db('pdf_studio_test')
    paymentRepository = new PaymentRepository(database)
  })

  afterAll(async () => {
    await client.close()
  })

  it('should create a payment', async () => {
    const userId = new ObjectId()
    const payment = new PaymentEntity({
      user_id: userId,
      amount: 100,
      currency: CurrencyEnum.XTR,
    })

    const created = await paymentRepository.create(payment)

    expect(created).toMatchObject({
      _id: expect.any(ObjectId),
      user_id: userId,
      amount: 100,
      currency: CurrencyEnum.XTR,
      created_at: expect.any(Date),
      updated_at: expect.any(Date),
    })
  })

  it('should create the correct indexes', async () => {
    const userId = new ObjectId()
    await paymentRepository.create(new PaymentEntity({
      user_id: userId,
      amount: 50,
      currency: CurrencyEnum.XTR,
    }))

    const indexes = await client.db('pdf_studio_test').collection('payments').indexes()
    expect(indexes.some(idx => idx.key.user_id === 1)).toBe(true)
  })

  it('should enforce schema — reject invalid currency', async () => {
    const userId = new ObjectId()
    const db = client.db('pdf_studio_test')

    // Ensure collection is initialized
    await paymentRepository.create(new PaymentEntity({
      user_id: userId,
      amount: 10,
      currency: CurrencyEnum.XTR,
    }))

    await expect(
      db.collection('payments').insertOne({
        user_id: userId,
        amount: 10,
        currency: 'INVALID',
        created_at: new Date(),
        updated_at: new Date(),
      }),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-ObjectId user_id', async () => {
    const db = client.db('pdf_studio_test')

    // Ensure collection is initialized
    await paymentRepository.create(new PaymentEntity({
      user_id: new ObjectId(),
      amount: 10,
      currency: CurrencyEnum.XTR,
    }))

    await expect(
      db.collection('payments').insertOne({
        user_id: 'not-an-objectid',
        amount: 10,
        currency: CurrencyEnum.XTR,
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-int amount', async () => {
    const db = client.db('pdf_studio_test')

    // Ensure collection is initialized
    await paymentRepository.create(new PaymentEntity({
      user_id: new ObjectId(),
      amount: 10,
      currency: CurrencyEnum.XTR,
    }))

    await expect(
      db.collection('payments').insertOne({
        user_id: new ObjectId(),
        amount: 10.5,
        currency: CurrencyEnum.XTR,
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-date created_at', async () => {
    const db = client.db('pdf_studio_test')

    // Ensure collection is initialized
    await paymentRepository.create(new PaymentEntity({
      user_id: new ObjectId(),
      amount: 10,
      currency: CurrencyEnum.XTR,
    }))

    await expect(
      db.collection('payments').insertOne({
        user_id: new ObjectId(),
        amount: 10,
        currency: CurrencyEnum.XTR,
        created_at: 'not-a-date',
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-date updated_at', async () => {
    const db = client.db('pdf_studio_test')

    // Ensure collection is initialized
    await paymentRepository.create(new PaymentEntity({
      user_id: new ObjectId(),
      amount: 10,
      currency: CurrencyEnum.XTR,
    }))

    await expect(
      db.collection('payments').insertOne({
        user_id: new ObjectId(),
        amount: 10,
        currency: CurrencyEnum.XTR,
        created_at: new Date(),
        updated_at: 'not-a-date',
      } as any),
    ).rejects.toThrow()
  })

  it('should create indexes on fresh collection', async () => {
    const db = client.db('pdf_studio_test')

    // Drop the collection to ensure clean state
    await db.dropCollection('payments').catch(() => {})

    // Create a new repository instance
    const freshRepo = new PaymentRepository(db)
    await freshRepo.create(new PaymentEntity({
      user_id: new ObjectId(),
      amount: 100,
      currency: CurrencyEnum.XTR,
    }))

    const indexes = await db.collection('payments').indexes()
    expect(indexes.some(idx => idx.key.user_id === 1)).toBe(true)
  })

  describe('validator introspection', () => {
    it('should have correct bsonType for user_id field', () => {
      const repo = new PaymentRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.user_id.bsonType).toBe('objectId')
    })

    it('should have correct bsonType for amount field', () => {
      const repo = new PaymentRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.amount.bsonType).toBe('int')
    })

    it('should have correct bsonType for created_at field', () => {
      const repo = new PaymentRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.created_at.bsonType).toBe('date')
    })

    it('should have correct bsonType for updated_at field', () => {
      const repo = new PaymentRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.updated_at.bsonType).toBe('date')
    })
  })

  describe('indexes introspection', () => {
    it('should have user_id in indexes array', () => {
      const repo = new PaymentRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('user_id')
    })
  })
})
