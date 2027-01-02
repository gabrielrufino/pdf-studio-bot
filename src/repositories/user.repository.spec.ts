import { MongoClient, ObjectId } from 'mongodb'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { UserEntity } from '../entities/user.entity'
import { LanguageEnum } from '../enums/language.enum'
import { PlanTypeEnum } from '../enums/plan-type.enum'
import { UserRepository } from './user.repository'

describe(UserRepository.name, () => {
  let userRepository: UserRepository
  let client: MongoClient

  beforeAll(async () => {
    const uri = process.env.__MONGODB_URI__!

    process.env.MONGODB_CONNECTION_STRING = uri
    client = new MongoClient(uri)
    const database = client.db('pdf_studio_test')

    userRepository = new UserRepository(database)
  })

  afterAll(async () => {
    await client.close()
  })

  it('should create a user', async () => {
    const returned = await userRepository.create(new UserEntity({
      telegram_user: { id: 1, is_bot: false, first_name: 'Test' },
    }))

    expect(returned).toEqual({
      _id: expect.any(ObjectId),
      telegram_user: { id: 1, is_bot: false, first_name: 'Test' },
      is_blocked: false,
      is_bot_blocked: false,
      is_admin: false,
      plan_type: PlanTypeEnum.Free,
      plan_started_at: expect.any(Date),
      daily_usage_count: 0,
      last_usage_date: undefined,
      language: 'en',
      created_at: expect.any(Date),
      updated_at: expect.any(Date),
    })
  })

  describe(UserRepository.prototype.findByTelegramId.name, () => {
    it('should find a user by telegram id', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 2, is_bot: false, first_name: 'Second' },
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 3, is_bot: false, first_name: 'Third' },
      }))

      const user = await userRepository.findByTelegramId(2)

      expect(user).toBeDefined()
      expect(user?.telegram_user?.id).toBe(2)
      expect(user?.telegram_user?.first_name).toBe('Second')
    })

    it('should return null if user is not found', async () => {
      const user = await userRepository.findByTelegramId(999)

      expect(user).toBeNull()
    })
  })
  describe('mongoDB Schema and Indexes', () => {
    it('should validate collection schema', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 10, is_bot: false, first_name: 'Test' },
      })) // Ensure collection is initialized

      const db = client.db('pdf_studio_test')
      const collection = db.collection('users')

      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: 'string',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        plan_type: 'invalid',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        plan_started_at: 'string',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        created_at: 'string',
        updated_at: new Date(),
      })).rejects.toThrow()
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        created_at: new Date(),
        updated_at: 'string',
      })).rejects.toThrow()
      // telegram_user must be an object
      await expect(collection.insertOne({
        telegram_user: 'not-an-object',
        is_blocked: false,
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      // is_bot_blocked must be bool
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        is_bot_blocked: 'not-a-bool',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      // is_admin must be bool
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        is_admin: 'not-a-bool',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      // daily_usage_count must be int
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        daily_usage_count: 'not-an-int',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      // last_usage_date must be string or null
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        last_usage_date: 12345,
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
      // language must be a valid enum value
      await expect(collection.insertOne({
        telegram_user: { id: 1 },
        is_blocked: false,
        language: 'invalid-lang',
        created_at: new Date(),
        updated_at: new Date(),
      })).rejects.toThrow()
    })

    it('should create the correct indexes', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 11, is_bot: false, first_name: 'Test' },
      }))

      const db = client.db('pdf_studio_test')
      const indexes = await db.collection('users').indexes()

      // _id index + 3 custom indexes
      expect(indexes).toHaveLength(4)
      expect(indexes.some(idx => idx.key['telegram_user.id'] === 1)).toBe(true)
      expect(indexes.some(idx => idx.key.last_usage_date === 1)).toBe(true)
      expect(indexes.some(idx => idx.key.created_at === 1)).toBe(true)
    })
  })

  describe(UserRepository.prototype.incrementUsage.name, () => {
    it('should increment usage for an existing user', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 20, is_bot: false, first_name: 'Test' },
      }))

      const user = await userRepository.incrementUsage(20, 3)

      expect(user).toBeDefined()
      expect(user?.daily_usage_count).toBe(1)
      expect(user?.last_usage_date).toBe(new Date().toISOString().split('T')[0])
    })

    it('should reset usage if it is a new day', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 21, is_bot: false, first_name: 'Test' },
        daily_usage_count: 3,
        last_usage_date: '2000-01-01',
      }))

      const user = await userRepository.incrementUsage(21, 3)

      expect(user).toBeDefined()
      expect(user?.daily_usage_count).toBe(1)
      expect(user?.last_usage_date).toBe(new Date().toISOString().split('T')[0])
    })

    it('should return null if limit is reached', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 22, is_bot: false, first_name: 'Test' },
        daily_usage_count: 3,
        last_usage_date: new Date().toISOString().split('T')[0],
      }))

      const user = await userRepository.incrementUsage(22, 3)

      expect(user).toBeNull()
    })

    it('should return null if user does not exist', async () => {
      const user = await userRepository.incrementUsage(9999, 3)

      expect(user).toBeNull()
    })

    it('should increment without limit check if limit is not provided', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 30, is_bot: false, first_name: 'Test' },
        daily_usage_count: 5,
        last_usage_date: new Date().toISOString().split('T')[0],
      }))

      const user = await userRepository.incrementUsage(30)

      expect(user).toBeDefined()
      expect(user?.daily_usage_count).toBe(6)
    })

    it('should increment when count is below limit on the same day', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 31, is_bot: false, first_name: 'Test' },
        daily_usage_count: 2,
        last_usage_date: new Date().toISOString().split('T')[0],
      }))

      const user = await userRepository.incrementUsage(31, 3)

      expect(user).toBeDefined()
      expect(user?.daily_usage_count).toBe(3)
      expect(user?.last_usage_date).toBe(new Date().toISOString().split('T')[0])
    })
  })

  describe(UserRepository.prototype.findInactiveUsers.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should return users inactive for more than 30 days', async () => {
      const inWindowDate = new Date()
      inWindowDate.setDate(inWindowDate.getDate() - 33)
      const inWindowDateStr = inWindowDate.toISOString().split('T')[0]

      const tooOldDate = new Date()
      tooOldDate.setDate(tooOldDate.getDate() - 40)
      const tooOldDateStr = tooOldDate.toISOString().split('T')[0]

      await userRepository.create(new UserEntity({
        telegram_user: { id: 101, is_bot: false, first_name: 'Inactive' },
        last_usage_date: inWindowDateStr,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 102, is_bot: false, first_name: 'Active' },
        last_usage_date: new Date().toISOString().split('T')[0],
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 103, is_bot: false, first_name: 'Also Inactive' },
        last_usage_date: tooOldDateStr,
      }))
      // User with last_usage_date: null and created_at: 40 days ago (Inactive)
      await userRepository.create(new UserEntity({
        telegram_user: { id: 104, is_bot: false, first_name: 'Never Active Old' },
        last_usage_date: undefined,
        created_at: tooOldDate,
      }))
      // User with last_usage_date: null and created_at: 5 days ago (Active)
      const recentDate = new Date()
      recentDate.setDate(recentDate.getDate() - 5)
      await userRepository.create(new UserEntity({
        telegram_user: { id: 105, is_bot: false, first_name: 'Never Active New' },
        last_usage_date: undefined,
        created_at: recentDate,
      }))

      const cursor = await userRepository.findInactiveUsers(30)
      const inactiveUsers: UserEntity[] = []
      for await (const user of cursor) inactiveUsers.push(user)

      expect(inactiveUsers).toHaveLength(3)
      expect(inactiveUsers.some(u => u.telegram_user?.id === 101)).toBe(true)
      expect(inactiveUsers.some(u => u.telegram_user?.id === 103)).toBe(true)
      expect(inactiveUsers.some(u => u.telegram_user?.id === 104)).toBe(true)
    })

    it('should not return users with recent activity', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 107, is_bot: false, first_name: 'Active User' },
        last_usage_date: new Date().toISOString().split('T')[0],
      }))

      const cursor = await userRepository.findInactiveUsers(30)
      const inactiveUsers: UserEntity[] = []
      for await (const user of cursor) inactiveUsers.push(user)

      expect(inactiveUsers).toHaveLength(0)
    })
  })

  describe(UserRepository.prototype.decrementUsage.name, () => {
    it('should decrement usage for an existing user', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 200, is_bot: false, first_name: 'Test' },
        daily_usage_count: 2,
        last_usage_date: new Date().toISOString().split('T')[0],
      }))

      const user = await userRepository.decrementUsage(200)

      expect(user).toBeDefined()
      expect(user?.daily_usage_count).toBe(1)
    })

    it('should return null if user does not have any usage today', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 201, is_bot: false, first_name: 'Test' },
        daily_usage_count: 0,
        last_usage_date: new Date().toISOString().split('T')[0],
      }))

      const user = await userRepository.decrementUsage(201)

      expect(user).toBeNull()
    })

    it('should return null if last usage was on a different day', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 202, is_bot: false, first_name: 'Test' },
        daily_usage_count: 3,
        last_usage_date: '2000-01-01',
      }))

      const user = await userRepository.decrementUsage(202)

      expect(user).toBeNull()
    })

    it('should update the updated_at timestamp', async () => {
      const oldDate = new Date('2000-01-01')
      const today = new Date().toISOString().split('T')[0]
      const db = client.db('pdf_studio_test')

      await db.collection('users').insertOne({
        telegram_user: { id: 203, is_bot: false, first_name: 'Test' },
        is_blocked: false,
        is_bot_blocked: false,
        is_admin: false,
        plan_type: PlanTypeEnum.Free,
        plan_started_at: new Date(),
        daily_usage_count: 5,
        last_usage_date: today,
        language: LanguageEnum.English,
        created_at: new Date(),
        updated_at: oldDate,
      } as any)

      const user = await userRepository.decrementUsage(203)

      expect(user).toBeDefined()
      expect(user?.daily_usage_count).toBe(4)
      expect(user?.updated_at.getTime()).toBeGreaterThan(oldDate.getTime())
    })
  })

  describe(UserRepository.prototype.findActiveUsers.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should return only active users', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 301, is_bot: false, first_name: 'Active' },
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 302, is_bot: false, first_name: 'Blocked' },
        is_blocked: true,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 303, is_bot: false, first_name: 'Bot Blocked' },
        is_bot_blocked: true,
      }))

      const cursor = await userRepository.findActiveUsers()
      const users: UserEntity[] = []
      for await (const user of cursor) users.push(user)

      expect(users).toHaveLength(1)
      expect(users[0].telegram_user?.id).toBe(301)
    })

    it('should return empty iterator when no active users', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 304, is_bot: false, first_name: 'Blocked' },
        is_blocked: true,
      }))

      const cursor = await userRepository.findActiveUsers()
      const users: UserEntity[] = []
      for await (const user of cursor) users.push(user)

      expect(users).toHaveLength(0)
    })
  })

  describe(UserRepository.prototype.countAll.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should return 0 for empty collection', async () => {
      const count = await userRepository.countAll()
      expect(count).toBe(0)
    })

    it('should count all users', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 401, is_bot: false, first_name: 'User 1' },
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 402, is_bot: false, first_name: 'User 2' },
      }))

      const count = await userRepository.countAll()
      expect(count).toBe(2)
    })
  })

  describe(UserRepository.prototype.countActiveToday.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should count only users active today', async () => {
      const today = new Date().toISOString().split('T')[0]
      await userRepository.create(new UserEntity({
        telegram_user: { id: 501, is_bot: false, first_name: 'Active' },
        last_usage_date: today,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 502, is_bot: false, first_name: 'Inactive' },
        last_usage_date: '2000-01-01',
      }))

      const count = await userRepository.countActiveToday()
      expect(count).toBe(1)
    })

    it('should return 0 when no users are active today', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 503, is_bot: false, first_name: 'Inactive' },
        last_usage_date: '2000-01-01',
      }))

      const count = await userRepository.countActiveToday()
      expect(count).toBe(0)
    })
  })

  describe(UserRepository.prototype.countBlocked.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should count only blocked users', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 601, is_bot: false, first_name: 'Blocked' },
        is_bot_blocked: true,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 602, is_bot: false, first_name: 'Active' },
      }))

      const count = await userRepository.countBlocked()
      expect(count).toBe(1)
    })

    it('should return 0 when no users are blocked', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 603, is_bot: false, first_name: 'Active' },
      }))

      const count = await userRepository.countBlocked()
      expect(count).toBe(0)
    })
  })

  describe(UserRepository.prototype.countByPlanType.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should group users by plan type', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 701, is_bot: false, first_name: 'Free 1' },
        plan_type: PlanTypeEnum.Free,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 702, is_bot: false, first_name: 'Free 2' },
        plan_type: PlanTypeEnum.Free,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 703, is_bot: false, first_name: 'Pro' },
        plan_type: PlanTypeEnum.Pro,
      }))

      const counts = await userRepository.countByPlanType()
      expect(counts[PlanTypeEnum.Free]).toBe(2)
      expect(counts[PlanTypeEnum.Pro]).toBe(1)
    })

    it('should return 0 for plans with no users', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 704, is_bot: false, first_name: 'Free' },
        plan_type: PlanTypeEnum.Free,
      }))

      const counts = await userRepository.countByPlanType()
      expect(counts[PlanTypeEnum.Free]).toBe(1)
      expect(counts[PlanTypeEnum.Pro]).toBe(0)
    })

    it('should not count entries with falsy plan_type', async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').insertOne({
        telegram_user: { id: 705, is_bot: false, first_name: 'Empty Plan' },
        is_blocked: false,
        is_bot_blocked: false,
        is_admin: false,
        plan_type: '',
        plan_started_at: new Date(),
        daily_usage_count: 0,
        language: LanguageEnum.English,
        created_at: new Date(),
        updated_at: new Date(),
      } as any, { bypassDocumentValidation: true })

      const counts = await userRepository.countByPlanType()
      expect(Object.keys(counts)).toHaveLength(2)
      expect(counts[PlanTypeEnum.Free]).toBe(0)
      expect(counts[PlanTypeEnum.Pro]).toBe(0)
    })
  })

  describe(UserRepository.prototype.countByLanguage.name, () => {
    beforeEach(async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').deleteMany({})
    })

    it('should group users by language', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 801, is_bot: false, first_name: 'PT 1' },
        language: LanguageEnum.Portuguese,
      }))
      await userRepository.create(new UserEntity({
        telegram_user: { id: 802, is_bot: false, first_name: 'EN' },
        language: LanguageEnum.English,
      }))

      const counts = await userRepository.countByLanguage()
      expect(counts[LanguageEnum.Portuguese]).toBe(1)
      expect(counts[LanguageEnum.English]).toBe(1)
    })

    it('should return 0 for languages with no users', async () => {
      await userRepository.create(new UserEntity({
        telegram_user: { id: 803, is_bot: false, first_name: 'PT' },
        language: LanguageEnum.Portuguese,
      }))

      const counts = await userRepository.countByLanguage()
      expect(counts[LanguageEnum.Portuguese]).toBe(1)
      expect(counts[LanguageEnum.English]).toBe(0)
      expect(counts[LanguageEnum.Spanish]).toBe(0)
    })

    it('should not count entries with falsy language', async () => {
      const db = client.db('pdf_studio_test')
      await db.collection('users').insertOne({
        telegram_user: { id: 804, is_bot: false, first_name: 'Empty Lang' },
        is_blocked: false,
        is_bot_blocked: false,
        is_admin: false,
        plan_type: PlanTypeEnum.Free,
        plan_started_at: new Date(),
        daily_usage_count: 0,
        language: '',
        created_at: new Date(),
        updated_at: new Date(),
      } as any, { bypassDocumentValidation: true })

      const counts = await userRepository.countByLanguage()
      expect(Object.keys(counts)).toHaveLength(3)
      expect(counts[LanguageEnum.English]).toBe(0)
      expect(counts[LanguageEnum.Portuguese]).toBe(0)
      expect(counts[LanguageEnum.Spanish]).toBe(0)
    })
  })

  describe('validator introspection', () => {
    it('should have correct bsonType for telegram_user field', () => {
      const repo = new UserRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.telegram_user.bsonType).toBe('object')
    })

    it('should have correct bsonType for is_bot_blocked field', () => {
      const repo = new UserRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.is_bot_blocked.bsonType).toBe('bool')
    })

    it('should have correct bsonType for is_admin field', () => {
      const repo = new UserRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.is_admin.bsonType).toBe('bool')
    })

    it('should have correct bsonType for daily_usage_count field', () => {
      const repo = new UserRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.daily_usage_count.bsonType).toBe('int')
    })

    it('should have correct bsonType for last_usage_date field', () => {
      const repo = new UserRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.last_usage_date.bsonType).toEqual(['string', 'null'])
    })

    it('should have correct bsonType and enum for language field', () => {
      const repo = new UserRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.language.bsonType).toBe('string')
      expect(validator.$jsonSchema.properties.language.enum).toEqual(Object.values(LanguageEnum))
    })
  })

  describe('indexes introspection', () => {
    it('should have telegram_user.id in indexes array', () => {
      const repo = new UserRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('telegram_user.id')
    })

    it('should have last_usage_date in indexes array', () => {
      const repo = new UserRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('last_usage_date')
    })

    it('should have created_at in indexes array', () => {
      const repo = new UserRepository(client.db('test'))
      const indexes = (repo as any).indexes
      expect(indexes).toContain('created_at')
    })
  })
})
