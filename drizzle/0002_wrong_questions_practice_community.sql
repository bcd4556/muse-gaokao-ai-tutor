DROP TABLE IF EXISTS entries;
--> statement-breakpoint
DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
CREATE TABLE wrong_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grade TEXT NOT NULL,
  subject TEXT NOT NULL,
  knowledge_point TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL,
  my_answer TEXT NOT NULL DEFAULT '',
  correct_answer TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  mastered INTEGER NOT NULL DEFAULT 0,
  explanation_json TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE practice_sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grade TEXT NOT NULL,
  subject TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  answers_json TEXT,
  score INTEGER,
  created_at INTEGER NOT NULL,
  submitted_at INTEGER
);
--> statement-breakpoint
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_reply_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
