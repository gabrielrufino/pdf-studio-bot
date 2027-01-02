import { z } from 'zod'

export const BroadcastParamsSchema = z.object({
  step: z.enum([
    'prompt_pt',
    'prompt_en',
    'prompt_es',
    'confirm',
  ]),
  messages: z.object({
    pt: z.string().nullable(),
    en: z.string().nullable(),
    es: z.string().nullable(),
  }),
  preview_message_id: z.number().nullable().optional(),
})

export type BroadcastParams = z.infer<typeof BroadcastParamsSchema>
