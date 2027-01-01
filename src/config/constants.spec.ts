import { describe, expect, it } from 'vitest'

import { PlanTypeEnum } from '../enums/plan-type.enum'
import {
  DAILY_LIMITS,
  MAX_FILE_SIZE,
  MAX_PAGES,
  MAX_PRO_FILE_SIZE,
  MAX_PRO_PAGES,
} from './constants'

describe('constants', () => {
  it('should define MAX_FILE_SIZE as exactly 10MB (10485760 bytes)', () => {
    expect(MAX_FILE_SIZE).toBe(10485760)
  })

  it('should define MAX_PRO_FILE_SIZE as exactly 50MB (52428800 bytes)', () => {
    expect(MAX_PRO_FILE_SIZE).toBe(52428800)
  })

  it('should define MAX_PAGES as exactly 50', () => {
    expect(MAX_PAGES).toBe(50)
  })

  it('should define MAX_PRO_PAGES as exactly 1000', () => {
    expect(MAX_PRO_PAGES).toBe(1000)
  })

  it('should define DAILY_LIMITS[Free] as exactly 3', () => {
    expect(DAILY_LIMITS[PlanTypeEnum.Free]).toBe(3)
  })

  it('should define DAILY_LIMITS[Pro] as exactly 50', () => {
    expect(DAILY_LIMITS[PlanTypeEnum.Pro]).toBe(50)
  })
})
