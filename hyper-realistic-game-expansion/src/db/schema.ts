import { jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

// A journey belongs to a private, server-issued browser profile, not a global slot.
export const journeys = pgTable('araya_journeys', {
  profile: uuid('profile').primaryKey(),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
  updated: timestamp('updated', { withTimezone: true }).notNull().defaultNow(),
});
