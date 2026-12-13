import { jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core'

// An immutable snapshot is written only on an explicit request by the player.
export const voyages = pgTable('tideborn_voyages', {
  id: uuid('id').primaryKey().defaultRandom(),
  snapshot: jsonb('snapshot').notNull(),
  created: timestamp('created', { withTimezone: true }).defaultNow().notNull(),
})

// Anonymous playtest summaries are stored only when the player chooses Record run.
export const playtests = pgTable('tideborn_playtests', {
  id: uuid('id').primaryKey().defaultRandom(),
  run: jsonb('run').notNull(),
  created: timestamp('created', { withTimezone: true }).defaultNow().notNull(),
})
