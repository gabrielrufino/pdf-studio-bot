import { MongoClient } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ConfigurationRepository } from './configuration.repository'

describe(ConfigurationRepository.name, () => {
  let configurationRepository: ConfigurationRepository
  let client: MongoClient

  beforeAll(async () => {
    const uri = process.env.__MONGODB_URI__!
    client = new MongoClient(uri)
    await client.connect()
    const database = client.db('pdf_studio_test')
    configurationRepository = new ConfigurationRepository(database)
    await configurationRepository.init()
  })

  afterAll(async () => {
    await client.close()
  })

  describe(ConfigurationRepository.prototype.findGlobalConfig.name, () => {
    beforeAll(() => {
      vi.useFakeTimers()
    })

    afterAll(() => {
      vi.useRealTimers()
    })

    it('should return the global_config document after init', async () => {
      const result = await configurationRepository.findGlobalConfig()

      expect(result).toMatchObject({
        _id: 'global_config',
        pro_price: 350,
        maintenance_mode: false,
      })
    })

    it('should not create a duplicate document when init is called again', async () => {
      await configurationRepository.init()

      const docs = await client
        .db('pdf_studio_test')
        .collection('configurations')
        .find({ _id: 'global_config' } as any)
        .toArray()

      expect(docs).toHaveLength(1)
    })

    it('should migrate existing configuration missing maintenance fields', async () => {
      const db = client.db('pdf_studio_test')
      const coll = db.collection('configurations')

      // Remove the validator temporarily to insert an incomplete document
      await db.command({ collMod: 'configurations', validator: {} })

      await coll.deleteOne({ _id: 'global_config' } as any)
      await coll.insertOne({
        _id: 'global_config',
        pro_price: 400,
        created_at: new Date(),
        updated_at: new Date(),
      } as any)

      // Re-apply validator via init
      await configurationRepository.init()

      const result = await configurationRepository.findGlobalConfig()
      expect(result).toMatchObject({
        _id: 'global_config',
        pro_price: 400,
        maintenance_mode: false,
      })
    })

    it('should use cached config within TTL and not query DB again', async () => {
      configurationRepository.clearCache()

      // Need to spy on the collection's findOne method via prototype or the instance
      const findSpy = vi.spyOn((configurationRepository as any).collection, 'findOne')

      await configurationRepository.findGlobalConfig()
      await configurationRepository.findGlobalConfig()

      expect(findSpy).toHaveBeenCalledTimes(1)

      findSpy.mockRestore()
    })

    it('should return cached config at exact TTL boundary', async () => {
      configurationRepository.clearCache()

      const findSpy = vi.spyOn((configurationRepository as any).collection, 'findOne')

      await configurationRepository.findGlobalConfig()
      vi.advanceTimersByTime(30_000)
      await configurationRepository.findGlobalConfig()

      expect(findSpy).toHaveBeenCalledTimes(1)

      findSpy.mockRestore()
    })

    it('should refresh cache after TTL expires', async () => {
      configurationRepository.clearCache()

      const findSpy = vi.spyOn((configurationRepository as any).collection, 'findOne')

      await configurationRepository.findGlobalConfig()
      vi.advanceTimersByTime(31_000)
      await configurationRepository.findGlobalConfig()

      expect(findSpy).toHaveBeenCalledTimes(2)

      findSpy.mockRestore()
    })

    it('should respect clearCache and re-fetch', async () => {
      configurationRepository.clearCache()

      const findSpy = vi.spyOn((configurationRepository as any).collection, 'findOne')

      await configurationRepository.findGlobalConfig()
      configurationRepository.clearCache()
      await configurationRepository.findGlobalConfig()

      expect(findSpy).toHaveBeenCalledTimes(2)

      findSpy.mockRestore()
    })
  })

  it('should enforce schema — reject document missing required fields', async () => {
    const db = client.db('pdf_studio_test')

    await expect(
      db.collection('configurations').insertOne({
        _id: 'bad_doc',
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject pro_price <= 0', async () => {
    const db = client.db('pdf_studio_test')

    await expect(
      db.collection('configurations').insertOne({
        _id: 'bad_price_doc',
        pro_price: 0,
        maintenance_mode: false,
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject pro_price below minimum with all required fields', async () => {
    const db = client.db('pdf_studio_test')

    await expect(
      db.collection('configurations').insertOne({
        _id: 'low_price_doc',
        pro_price: 0.5,
        maintenance_mode: false,
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-string _id', async () => {
    const db = client.db('pdf_studio_test')
    const { ObjectId } = await import('mongodb')

    await expect(
      db.collection('configurations').insertOne({
        _id: new ObjectId(),
        pro_price: 350,
        maintenance_mode: false,
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-bool maintenance_mode', async () => {
    const db = client.db('pdf_studio_test')

    await expect(
      db.collection('configurations').insertOne({
        _id: 'bad_maintenance_doc',
        pro_price: 350,
        maintenance_mode: 'yes',
        created_at: new Date(),
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-date created_at', async () => {
    const db = client.db('pdf_studio_test')

    await expect(
      db.collection('configurations').insertOne({
        _id: 'bad_created_at_doc',
        pro_price: 350,
        maintenance_mode: false,
        created_at: 'not-a-date',
        updated_at: new Date(),
      } as any),
    ).rejects.toThrow()
  })

  it('should enforce schema — reject non-date updated_at', async () => {
    const db = client.db('pdf_studio_test')

    await expect(
      db.collection('configurations').insertOne({
        _id: 'bad_updated_at_doc',
        pro_price: 350,
        maintenance_mode: false,
        created_at: new Date(),
        updated_at: 'not-a-date',
      } as any),
    ).rejects.toThrow()
  })

  it('should not overwrite maintenance_mode when it already exists', async () => {
    const db = client.db('pdf_studio_test')
    const coll = db.collection('configurations')

    // Remove validator temporarily
    await db.command({ collMod: 'configurations', validator: {} })

    // Insert a document with maintenance_mode already set to true
    await coll.deleteOne({ _id: 'global_config' } as any)
    await coll.insertOne({
      _id: 'global_config',
      pro_price: 500,
      maintenance_mode: true,
      created_at: new Date(),
      updated_at: new Date(),
    } as any)

    // Re-apply validator via init
    await configurationRepository.init()

    const result = await configurationRepository.findGlobalConfig()
    expect(result.maintenance_mode).toBe(true)
    expect(result.pro_price).toBe(500)
  })

  describe('validator introspection', () => {
    it('should have correct bsonType for _id field', () => {
      const repo = new ConfigurationRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties._id.bsonType).toBe('string')
    })

    it('should have correct bsonType and minimum for pro_price field', () => {
      const repo = new ConfigurationRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.pro_price.bsonType).toBe('number')
      expect(validator.$jsonSchema.properties.pro_price.minimum).toBe(1)
    })

    it('should have correct bsonType for maintenance_mode field', () => {
      const repo = new ConfigurationRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.maintenance_mode.bsonType).toBe('bool')
    })

    it('should have correct bsonType for created_at field', () => {
      const repo = new ConfigurationRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.created_at.bsonType).toBe('date')
    })

    it('should have correct bsonType for updated_at field', () => {
      const repo = new ConfigurationRepository(client.db('test'))
      const validator = (repo as any).validator
      expect(validator.$jsonSchema.properties.updated_at.bsonType).toBe('date')
    })
  })
})
