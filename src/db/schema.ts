import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const chats = pgTable(
  "chats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    type: text("type").notNull().default("group"), // dm | group
    passcodeHash: text("passcode_hash"),
    maxMembers: integer("max_members").notNull().default(50),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    disappearingTimer: integer("disappearing_timer").notNull().default(0), // seconds, 0=off
    encrypted: boolean("encrypted").notNull().default(false),
    approvalRequired: boolean("approval_required").notNull().default(false),
    allowForward: boolean("allow_forward").notNull().default(true),
    noScreenshot: boolean("no_screenshot").notNull().default(false),
    closed: boolean("closed").notNull().default(false),
    pinnedMessageId: uuid("pinned_message_id"),
    createdByAnonId: text("created_by_anon_id"),
    wallpaper: text("wallpaper").notNull().default("default"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("chats_last_activity_idx").on(t.lastActivityAt)]
);

export const chatMembers = pgTable(
  "chat_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    anonId: text("anon_id").notNull(),
    displayName: text("display_name").notNull(),
    avatarColor: text("avatar_color").notNull().default("#25D366"),
    role: text("role").notNull().default("member"), // creator | admin | member | pending
    banned: boolean("banned").notNull().default(false),
    statusLine: text("status_line").notNull().default(""),
    showOnline: boolean("show_online").notNull().default(true),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow(),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }).defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("members_chat_anon_idx").on(t.chatId, t.anonId),
    index("members_chat_idx").on(t.chatId),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    senderAnonId: text("sender_anon_id").notNull(),
    senderName: text("sender_name").notNull(),
    senderColor: text("sender_color").notNull().default("#25D366"),
    kind: text("kind").notNull().default("text"), // text | image | file | audio | video | system | call
    content: text("content").notNull().default(""),
    replyToId: uuid("reply_to_id"),
    forwarded: boolean("forwarded").notNull().default(false),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedForEveryone: boolean("deleted_for_everyone").notNull().default(false),
    deletedFor: text("deleted_for").notNull().default("[]"), // JSON array of anonIds
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    fileUrl: text("file_url"),
    fileName: text("file_name"),
    fileSize: integer("file_size").default(0),
    fileMime: text("file_mime"),
    thumbUrl: text("thumb_url"),
    durationSec: integer("duration_sec").default(0),
    waveform: text("waveform").default("[]"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("messages_chat_created_idx").on(t.chatId, t.createdAt),
    index("messages_chat_idx").on(t.chatId),
  ]
);

export const reactions = pgTable(
  "reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    anonId: text("anon_id").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("reactions_unique_idx").on(t.messageId, t.anonId, t.emoji),
    index("reactions_msg_idx").on(t.messageId),
  ]
);

export const reads = pgTable(
  "reads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    anonId: text("anon_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("reads_unique_idx").on(t.messageId, t.anonId),
    index("reads_msg_idx").on(t.messageId),
  ]
);

export const stars = pgTable(
  "stars",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    anonId: text("anon_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("stars_unique_idx").on(t.messageId, t.anonId),
    index("stars_chat_anon_idx").on(t.chatId, t.anonId),
  ]
);

export const joinRequests = pgTable(
  "join_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    anonId: text("anon_id").notNull(),
    displayName: text("display_name").notNull(),
    avatarColor: text("avatar_color").notNull().default("#25D366"),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("joinreq_chat_idx").on(t.chatId)]
);

export const blocks = pgTable(
  "blocks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    blockerAnonId: text("blocker_anon_id").notNull(),
    blockedAnonId: text("blocked_anon_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("blocks_unique_idx").on(t.chatId, t.blockerAnonId, t.blockedAnonId)]
);

export const calls = pgTable("calls", {
  id: uuid("id").defaultRandom().primaryKey(),
  chatId: uuid("chat_id")
    .notNull()
    .references(() => chats.id, { onDelete: "cascade" }),
  callerAnonId: text("caller_anon_id").notNull(),
  callerName: text("caller_name").notNull(),
  kind: text("kind").notNull().default("video"), // audio | video | screen
  status: text("status").notNull().default("ringing"), // ringing | accepted | ended | rejected
  offer: text("offer").default(""),
  answer: text("answer").default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
