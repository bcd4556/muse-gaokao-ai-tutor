import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const wrongQuestions = sqliteTable("wrong_questions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grade: text("grade").notNull(),
  subject: text("subject").notNull(),
  knowledgePoint: text("knowledge_point").notNull().default(""),
  question: text("question").notNull(),
  myAnswer: text("my_answer").notNull().default(""),
  correctAnswer: text("correct_answer").notNull().default(""),
  source: text("source").notNull().default("manual"),
  mastered: integer("mastered").notNull().default(0),
  explanationJson: text("explanation_json"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const practiceSets = sqliteTable("practice_sets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grade: text("grade").notNull(),
  subject: text("subject").notNull(),
  questionsJson: text("questions_json").notNull(),
  answersJson: text("answers_json"),
  score: integer("score"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }),
});

export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  board: text("board").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  author: text("author").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastReplyAt: integer("last_reply_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const replies = sqliteTable("replies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id").notNull(),
  body: text("body").notNull(),
  author: text("author").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
