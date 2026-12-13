import { pgTable, uuid, jsonb, timestamp, bigint } from 'drizzle-orm/pg-core'
import type { Journey } from '@/game/world'

export const expeditions = pgTable('sovereign_expeditions', {
  id: uuid('id').primaryKey(),
  journey: jsonb('journey').$type<Journey>().notNull(),
  revision: bigint('revision', { mode: 'number' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})
