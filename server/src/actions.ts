import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const GRADES = ["高一", "高二", "高三"] as const;
const SUBJECTS = [
  "语文", "数学", "英语", "物理", "化学", "生物", "历史", "政治", "地理",
] as const;

const gradeEnum = z.enum(GRADES);
const subjectEnum = z.enum(SUBJECTS);

const explanationSchema = z.object({
  title: z.string(),
  mistakeAnalysis: z.string(),
  knowledgePoints: z.array(z.string()).min(1).max(6),
  scenes: z
    .array(
      z.object({
        heading: z.string(),
        board: z.string(),
        narration: z.string(),
      }),
    )
    .min(3)
    .max(8),
  similarQuestion: z.object({
    question: z.string(),
    answer: z.string(),
    hint: z.string(),
  }),
});
type Explanation = z.infer<typeof explanationSchema>;

const practiceQuestionSchema = z.object({
  question: z.string(),
  options: z.array(z.string()).length(4),
  answerIndex: z.number().int().min(0).max(3),
  explanation: z.string(),
  knowledgePoint: z.string(),
  reference: z.string(),
});
type PracticeQuestion = z.infer<typeof practiceQuestionSchema>;

const wrongOut = z.object({
  id: z.number(),
  grade: z.string(),
  subject: z.string(),
  knowledgePoint: z.string(),
  question: z.string(),
  myAnswer: z.string(),
  correctAnswer: z.string(),
  source: z.string(),
  mastered: z.boolean(),
  hasExplanation: z.boolean(),
  createdAt: z.string(),
});

function toWrongOut(row: typeof schema.wrongQuestions.$inferSelect) {
  return {
    id: row.id,
    grade: row.grade,
    subject: row.subject,
    knowledgePoint: row.knowledgePoint,
    question: row.question,
    myAnswer: row.myAnswer,
    correctAnswer: row.correctAnswer,
    source: row.source,
    mastered: row.mastered === 1,
    hasExplanation: row.explanationJson != null,
    createdAt: row.createdAt.toISOString(),
  };
}

export const Actions = {
  listWrong: defineAction({
    description: "列出错题本中的错题，可按年级、科目筛选并按关键词搜索。",
    request: z.object({
      grade: z.string().optional(),
      subject: z.string().optional(),
      query: z.string().max(100).optional(),
    }),
    response: z.object({ items: z.array(wrongOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.wrongQuestions)
        .orderBy(desc(schema.wrongQuestions.id))
        .limit(300);
      const q = (args.query ?? "").trim();
      return {
        items: rows
          .filter(
            (r) =>
              (!args.grade || r.grade === args.grade) &&
              (!args.subject || r.subject === args.subject) &&
              (!q ||
                r.question.includes(q) ||
                r.knowledgePoint.includes(q) ||
                r.subject.includes(q)),
          )
          .map(toWrongOut),
      };
    },
  }),

  addWrong: defineAction({
    description: "把一道错题录入错题本（年级、科目、知识点、题干、我的答案）。",
    request: z.object({
      grade: gradeEnum,
      subject: subjectEnum,
      knowledgePoint: z.string().trim().max(60).default(""),
      question: z.string().trim().min(1, "题干不能为空").max(4000),
      myAnswer: z.string().trim().max(1000).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.wrongQuestions)
        .values({ ...args, source: "manual" })
        .returning();
      if (!row) throw new Error("录入失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteWrong: defineAction({
    description: "从错题本删除一道错题。",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.wrongQuestions)
        .where(eq(schema.wrongQuestions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleMastered: defineAction({
    description: "标记或取消标记一道错题为已掌握。",
    request: z.object({ id: z.number().int(), mastered: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.wrongQuestions)
        .set({ mastered: args.mastered ? 1 : 0 })
        .where(eq(schema.wrongQuestions.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  transcribeImage: defineAction({
    description: "把用户拍的题目照片识别成文字，填回录入表单。",
    request: z.object({
      dataBase64: z.string().min(1),
      mimeType: z.string(),
    }),
    response: z.object({ text: z.string() }),
    async handler(ctx, args) {
      if (args.mimeType !== "image/jpeg" && args.mimeType !== "image/png") {
        throw new Error("只支持 JPG 或 PNG 照片，请换一张再试");
      }
      const result = await ctx.inference.complete(
        "把图片中这道高中题目的题干完整转写成文字，包括选项。公式用普通文本符号表示（如 x^2、√2）。只输出题干本身，不要解答、不要解释。如果图片里没有题目，输出“未识别到题目”。",
        {
          schema: z.object({ text: z.string() }),
          images: [
            {
              dataBase64: args.dataBase64,
              mimeType: args.mimeType,
              caption: "题目照片",
            },
          ],
          timeout_secs: 90,
        },
      );
      return { text: result.text };
    },
  }),

  explainWrong: defineAction({
    description:
      "为一道错题实时生成 AI 讲解：错因分析、分镜板书与旁白脚本、知识点和举一反三题；已生成的直接返回缓存。",
    request: z.object({ id: z.number().int(), regenerate: z.boolean().default(false) }),
    response: z.object({
      explanation: explanationSchema,
      cached: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.wrongQuestions)
        .where(eq(schema.wrongQuestions.id, args.id))
        .limit(1);
      if (!row) throw new Error("这道错题不存在，可能已被删除");
      if (row.explanationJson && !args.regenerate) {
        return {
          explanation: explanationSchema.parse(JSON.parse(row.explanationJson)),
          cached: true,
        };
      }
      const explanation: Explanation = await ctx.inference.complete(
        [
          `你是一位高中${row.subject}老师，正在黑板前给${row.grade}学生讲解一道错题。`,
          `题目：${row.question}`,
          row.myAnswer ? `学生的答案：${row.myAnswer}` : "学生没有写出答案。",
          row.correctAnswer ? `正确答案：${row.correctAnswer}` : "",
          row.knowledgePoint ? `知识点：${row.knowledgePoint}` : "",
          "要求：先指出学生错在哪一步、为什么错（没写答案则分析卡点）；然后分 4-6 个分镜逐步讲解，每镜包含小标题、黑板板书（简洁的公式/要点，换行分隔）和老师口语化旁白（每镜 40-90 字，适合朗读）；最后给一道同考点举一反三题及答案与提示。公式用普通文本符号（如 x^2、√、≤）。讲解要准确、适合该年级水平，不要编造题目条件。",
        ]
          .filter(Boolean)
          .join("\n"),
        { schema: explanationSchema, timeout_secs: 120 },
      );
      await db
        .update(schema.wrongQuestions)
        .set({ explanationJson: JSON.stringify(explanation) })
        .where(eq(schema.wrongQuestions.id, args.id));
      ctx.invalidateQueries();
      return { explanation, cached: false };
    },
  }),

  generatePractice: defineAction({
    description:
      "按年级和科目，参考历年全国卷（甲卷/乙卷/新课标卷）同类题型与考点，实时生成一组选择题练习测试。",
    request: z.object({
      grade: gradeEnum,
      subject: subjectEnum,
      count: z.number().int().min(3).max(10).default(5),
    }),
    response: z.object({
      setId: z.number(),
      questions: z.array(
        z.object({
          question: z.string(),
          options: z.array(z.string()),
          knowledgePoint: z.string(),
          reference: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const generated = await ctx.inference.complete(
        [
          `为${args.grade}${args.subject}出一组 ${args.count} 道单项选择题练习，难度对应该年级，考点分布合理、互不重复。`,
          "参考历年全国高考卷（全国甲卷、乙卷、新课标 I/II 卷）的命题风格、题型结构与高频考点来命制新题，不要照抄真题原题。",
          "每题 4 个选项、只有一个正确答案；reference 字段写明参考的题型来源，如“参考2023年全国乙卷同类题型”；explanation 给出简明解析；knowledgePoint 写考点。公式用普通文本符号。题目必须严谨、答案唯一确定。",
        ].join("\n"),
        {
          schema: z.object({
            questions: z.array(practiceQuestionSchema).min(3).max(10),
          }),
          timeout_secs: 150,
        },
      );
      const questions = generated.questions.slice(0, args.count);
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.practiceSets)
        .values({
          grade: args.grade,
          subject: args.subject,
          questionsJson: JSON.stringify(questions),
        })
        .returning();
      if (!row) throw new Error("出题失败，请重试");
      ctx.invalidateQueries();
      return {
        setId: row.id,
        questions: questions.map((q) => ({
          question: q.question,
          options: q.options,
          knowledgePoint: q.knowledgePoint,
          reference: q.reference,
        })),
      };
    },
  }),

  submitPractice: defineAction({
    description:
      "提交练习答案并判分，返回每题解析；答错的题自动进入错题本。",
    request: z.object({
      setId: z.number().int(),
      answers: z.array(z.number().int().min(-1).max(3)).max(10),
    }),
    response: z.object({
      score: z.number(),
      total: z.number(),
      results: z.array(
        z.object({
          correct: z.boolean(),
          myIndex: z.number(),
          answerIndex: z.number(),
          explanation: z.string(),
          knowledgePoint: z.string(),
        }),
      ),
      addedToWrongBook: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [set] = await db
        .select()
        .from(schema.practiceSets)
        .where(eq(schema.practiceSets.id, args.setId))
        .limit(1);
      if (!set) throw new Error("这组练习不存在，请重新出题");
      if (set.submittedAt) throw new Error("这组练习已经交过卷了");
      const questions = z
        .array(practiceQuestionSchema)
        .parse(JSON.parse(set.questionsJson));
      const letters = ["A", "B", "C", "D"];
      let score = 0;
      let added = 0;
      const results = questions.map((q, i) => {
        const myIndex = args.answers[i] ?? -1;
        const correct = myIndex === q.answerIndex;
        if (correct) score += 1;
        return {
          correct,
          myIndex,
          answerIndex: q.answerIndex,
          explanation: q.explanation,
          knowledgePoint: q.knowledgePoint,
        };
      });
      for (let i = 0; i < questions.length; i += 1) {
        const q = questions[i];
        const r = results[i];
        if (!q || !r || r.correct) continue;
        await db.insert(schema.wrongQuestions).values({
          grade: set.grade,
          subject: set.subject,
          knowledgePoint: q.knowledgePoint,
          question: `${q.question}\n${q.options
            .map((o, j) => `${letters[j] ?? ""}. ${o}`)
            .join("\n")}`,
          myAnswer:
            r.myIndex >= 0
              ? `${letters[r.myIndex] ?? ""}. ${q.options[r.myIndex] ?? ""}`
              : "未作答",
          correctAnswer: `${letters[q.answerIndex] ?? ""}. ${q.options[q.answerIndex] ?? ""}`,
          source: "practice",
        });
        added += 1;
      }
      await db
        .update(schema.practiceSets)
        .set({
          answersJson: JSON.stringify(args.answers),
          score,
          submittedAt: new Date(),
        })
        .where(eq(schema.practiceSets.id, args.setId));
      ctx.invalidateQueries();
      return { score, total: questions.length, results, addedToWrongBook: added };
    },
  }),

  listPracticeHistory: defineAction({
    description: "列出最近的练习测试记录与得分。",
    request: z.object({}),
    response: z.object({
      items: z.array(
        z.object({
          id: z.number(),
          grade: z.string(),
          subject: z.string(),
          total: z.number(),
          score: z.number().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.practiceSets)
        .orderBy(desc(schema.practiceSets.id))
        .limit(20);
      return {
        items: rows.map((r) => ({
          id: r.id,
          grade: r.grade,
          subject: r.subject,
          total: (JSON.parse(r.questionsJson) as unknown[]).length,
          score: r.score,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  listPosts: defineAction({
    description: "列出某个社区版块的帖子，按最近回复排序，含回复数。",
    request: z.object({ board: z.string().min(1).max(40) }),
    response: z.object({
      posts: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          author: z.string(),
          replyCount: z.number(),
          createdAt: z.string(),
          lastReplyAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.posts)
        .where(eq(schema.posts.board, args.board))
        .orderBy(desc(schema.posts.lastReplyAt))
        .limit(100);
      const allReplies = await db.select().from(schema.replies);
      return {
        posts: rows.map((p) => ({
          id: p.id,
          title: p.title,
          author: p.author,
          replyCount: allReplies.filter((r) => r.postId === p.id).length,
          createdAt: p.createdAt.toISOString(),
          lastReplyAt: p.lastReplyAt.toISOString(),
        })),
      };
    },
  }),

  boardCounts: defineAction({
    description: "统计每个社区版块的帖子数，用于版块列表展示。",
    request: z.object({}),
    response: z.object({
      counts: z.array(z.object({ board: z.string(), count: z.number() })),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.posts);
      const map = new Map<string, number>();
      for (const r of rows) map.set(r.board, (map.get(r.board) ?? 0) + 1);
      return {
        counts: [...map.entries()].map(([board, count]) => ({ board, count })),
      };
    },
  }),

  createPost: defineAction({
    description: "在社区版块发一个新帖子。",
    request: z.object({
      board: z.string().min(1).max(40),
      title: z.string().trim().min(1, "标题不能为空").max(80),
      body: z.string().trim().min(1, "内容不能为空").max(4000),
      author: z.string().trim().min(1, "请填昵称").max(20),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.posts).values(args).returning();
      if (!row) throw new Error("发帖失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  getPost: defineAction({
    description: "读取一个帖子及其全部回复。",
    request: z.object({ id: z.number().int() }),
    response: z.object({
      post: z.object({
        id: z.number(),
        board: z.string(),
        title: z.string(),
        body: z.string(),
        author: z.string(),
        createdAt: z.string(),
      }),
      replies: z.array(
        z.object({
          id: z.number(),
          body: z.string(),
          author: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [post] = await db
        .select()
        .from(schema.posts)
        .where(eq(schema.posts.id, args.id))
        .limit(1);
      if (!post) throw new Error("帖子不存在");
      const rows = await db
        .select()
        .from(schema.replies)
        .where(eq(schema.replies.postId, args.id))
        .orderBy(asc(schema.replies.id));
      return {
        post: {
          id: post.id,
          board: post.board,
          title: post.title,
          body: post.body,
          author: post.author,
          createdAt: post.createdAt.toISOString(),
        },
        replies: rows.map((r) => ({
          id: r.id,
          body: r.body,
          author: r.author,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  createReply: defineAction({
    description: "回复一个社区帖子。",
    request: z.object({
      postId: z.number().int(),
      body: z.string().trim().min(1, "回复不能为空").max(2000),
      author: z.string().trim().min(1, "请填昵称").max(20),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.replies).values(args).returning();
      if (!row) throw new Error("回复失败，请重试");
      await db
        .update(schema.posts)
        .set({ lastReplyAt: new Date() })
        .where(eq(schema.posts.id, args.postId));
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),
} satisfies ActionsModule;
