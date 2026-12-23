import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, API_ENDPOINT_KEY, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

const GRADES = ["高一", "高二", "高三"] as const;
const SUBJECTS = [
  "语文", "数学", "英语", "物理", "化学", "生物", "历史", "政治", "地理",
] as const;
const SCI_SUBJECTS = ["语文", "数学", "英语", "物理", "化学", "生物"];
const ART_SUBJECTS = ["语文", "数学", "英语", "历史", "政治", "地理"];
const COMBOS_312 = [
  "物化生", "物化政", "物化地", "物生政", "物生地", "物政地",
  "史政地", "史化政", "史化地", "史生政", "史生地", "史化生",
];
function combosOf(subjects: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < subjects.length; i += 1)
    for (let j = i + 1; j < subjects.length; j += 1)
      for (let k = j + 1; k < subjects.length; k += 1)
        out.push(`${subjects[i]}${subjects[j]}${subjects[k]}`);
  return out;
}
// 新高考 3+3：物化生政史地 6选3 = 20 种；浙江 7选3（含技术）= 35 种
const COMBOS_33 = combosOf(["物", "化", "生", "政", "史", "地"]);
const COMBOS_ZJ = combosOf(["物", "化", "生", "政", "史", "地", "技"]);

type Wrong = ApiResponse<typeof api, "listWrong">["items"][number];
type Explanation = ApiResponse<typeof api, "explainWrong">["explanation"];
type PracticeQ = ApiResponse<typeof api, "generatePractice">["questions"][number];
type SubmitResult = ApiResponse<typeof api, "submitPractice">;

const SHORT_SUBJECT: Record<string, (typeof SUBJECTS)[number]> = {
  物: "物理", 化: "化学", 生: "生物", 政: "政治", 史: "历史", 地: "地理",
};
function comboSubjects(combo: string): (typeof SUBJECTS)[number][] {
  const picked = [...combo]
    .map((ch) => SHORT_SUBJECT[ch])
    .filter((s): s is (typeof SUBJECTS)[number] => s != null);
  return ["语文", "数学", "英语", ...picked];
}

const CANDY = ["#e0bbe4", "#fec8d8", "#d291bc", "#ffdfd3", "#957dad"];
const candyOf = (i: number) => CANDY[Math.abs(i) % CANDY.length];

function fmtDate(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 生成等待进度：阶段文案 + 已用秒数 + 预估进度条 */
function Generating({ label, expectedSecs }: { label: string; expectedSecs: number }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const pct = Math.min(95, Math.round((secs / expectedSecs) * 100));
  const stage =
    secs < expectedSecs * 0.4
      ? "正在分析题目与考点…"
      : secs < expectedSecs * 0.8
        ? "正在组织讲解与板书…"
        : "快好了，正在收尾…";
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5" role="status">
      <p className="font-medium text-[var(--text)]">{label}</p>
      <p className="mt-1 text-sm text-[var(--dim)]">
        {stage} 已用 {secs} 秒，预计约 {expectedSecs} 秒
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--border)]">
        <div
          className="dopa-progress h-full rounded-full transition-all duration-1000"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-1 text-right text-xs text-[var(--dim)]">{pct}%</p>
    </div>
  );
}

function Chip({
  active, onClick, children, label,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label ?? children}
      aria-pressed={active}
      onClick={onClick}
      className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm transition-colors ${
        active
          ? "dopa-chip-active font-semibold"
          : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
      }`}
    >
      {children}
    </button>
  );
}

const inputCls =
  "w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const primaryBtn =
  "dopa-primary whitespace-nowrap rounded-full px-5 py-2.5 font-semibold disabled:opacity-50";
const ghostBtn =
  "whitespace-nowrap rounded-full border-2 border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--text)] disabled:opacity-50";

/* ---------------- AI 讲解播放器（黑板分镜 + 语音旁白） ---------------- */

function ExplainPlayer({ explanation }: { explanation: Explanation }) {
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const timerRef = useRef<number | null>(null);
  const scenes = explanation.scenes;
  const current = scenes[scene] ?? scenes[0];

  const stop = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  };

  useEffect(() => stop, []);

  const playScene = (idx: number) => {
    stop();
    const s = scenes[idx];
    if (!s) {
      setPlaying(false);
      return;
    }
    setScene(idx);
    setPlaying(true);
    const advance = () => {
      if (idx + 1 < scenes.length) playScene(idx + 1);
      else setPlaying(false);
    };
    if (voiceOn && "speechSynthesis" in window) {
      const utter = new SpeechSynthesisUtterance(s.narration);
      utter.lang = "zh-CN";
      utter.rate = 1.02;
      utter.onend = advance;
      utter.onerror = () => {
        timerRef.current = window.setTimeout(advance, 2500);
      };
      window.speechSynthesis.speak(utter);
      // 兜底：语音异常不回调时按字数推进
      timerRef.current = window.setTimeout(
        advance,
        Math.max(6000, s.narration.length * 320),
      );
    } else {
      timerRef.current = window.setTimeout(
        advance,
        Math.max(3500, s.narration.length * 220),
      );
    }
  };

  const pause = () => {
    stop();
    setPlaying(false);
  };

  if (!current) return null;
  return (
    <div className="overflow-hidden rounded-[var(--radius)] shadow-md">
      <div className="dopa-board px-5 pb-5 pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs tracking-wide text-white/70">
            AI 讲解 · 第 {scene + 1} / {scenes.length} 镜
          </p>
          <button
            type="button"
            aria-label={voiceOn ? "关闭语音旁白" : "开启语音旁白"}
            onClick={() => {
              pause();
              setVoiceOn((v) => !v);
            }}
            className="rounded-full border border-white/40 px-3 py-1 text-xs text-white"
          >
            {voiceOn ? "🔊 旁白开" : "🔇 旁白关"}
          </button>
        </div>
        <h3 className="font-serif-cn mt-2 text-xl font-semibold text-[var(--chalk)]">
          {current.heading}
        </h3>
        <pre className="mt-3 whitespace-pre-wrap font-sans text-lg leading-relaxed">
          {current.board}
        </pre>
        <p className="mt-4 border-t border-white/20 pt-3 text-base leading-relaxed text-white/90">
          {current.narration}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 bg-[var(--surface)] px-4 py-3">
        <button
          type="button"
          aria-label="上一镜"
          className={ghostBtn}
          disabled={scene === 0}
          onClick={() => {
            pause();
            setScene((s) => Math.max(0, s - 1));
          }}
        >
          ◀ 上一镜
        </button>
        {playing ? (
          <button type="button" aria-label="暂停讲解" className={primaryBtn} onClick={pause}>
            ⏸ 暂停
          </button>
        ) : (
          <button
            type="button"
            aria-label="播放讲解"
            className={primaryBtn}
            onClick={() => playScene(scene)}
          >
            ▶ 播放讲解
          </button>
        )}
        <button
          type="button"
          aria-label="下一镜"
          className={ghostBtn}
          disabled={scene >= scenes.length - 1}
          onClick={() => {
            pause();
            setScene((s) => Math.min(scenes.length - 1, s + 1));
          }}
        >
          下一镜 ▶
        </button>
        <div className="ml-auto flex gap-1.5" aria-hidden>
          {scenes.map((_, i) => (
            <span
              key={i}
              className={`h-2 w-2 rounded-full ${
                i === scene ? "bg-[#d291bc]" : "bg-[var(--border)]"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function ExplanationView({ wrongId }: { wrongId: number }) {
  const queryClient = useQueryClient();
  const [showAnswer, setShowAnswer] = useState(false);
  const explain = useMutation({
    mutationFn: (regenerate: boolean) => api.explainWrong({ id: wrongId, regenerate }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["wrong"] }),
    onError: () => {},
  });

  if (explain.isPending) return <Generating label="AI 老师正在备课…" expectedSecs={25} />;
  if (!explain.data) {
    return (
      <div>
        <button
          type="button"
          className={primaryBtn}
          aria-label="生成AI视频讲解"
          onClick={() => explain.mutate(false)}
        >
          🎬 生成 AI 视频讲解
        </button>
        {explain.isError && (
          <p className="mt-2 text-sm text-[var(--red)]" role="alert">
            生成失败：{explain.error instanceof Error ? explain.error.message : "网络异常"}，点上面按钮重试。
          </p>
        )}
      </div>
    );
  }
  const ex = explain.data.explanation;
  return (
    <div className="space-y-4">
      <ExplainPlayer explanation={ex} />
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h4 className="font-medium text-[var(--red)]">✏️ 错因分析</h4>
        <p className="mt-1.5 leading-relaxed text-[var(--text)]">{ex.mistakeAnalysis}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {ex.knowledgePoints.map((k) => (
            <span
              key={k}
              className="rounded-full bg-[var(--chip-bg)] px-2.5 py-1 text-xs font-medium text-[var(--chip-text)]"
            >
              {k}
            </span>
          ))}
        </div>
      </div>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h4 className="font-medium text-[var(--text)]">举一反三</h4>
        <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--text)]">
          {ex.similarQuestion.question}
        </p>
        <p className="mt-2 text-sm text-[var(--dim)]">提示：{ex.similarQuestion.hint}</p>
        {showAnswer ? (
          <p className="mt-2 leading-relaxed text-[var(--accent)]">
            答案：{ex.similarQuestion.answer}
          </p>
        ) : (
          <button
            type="button"
            className={`${ghostBtn} mt-2`}
            aria-label="查看举一反三答案"
            onClick={() => setShowAnswer(true)}
          >
            想好了，看答案
          </button>
        )}
      </div>
      <button
        type="button"
        className="text-sm text-[var(--dim)] underline"
        aria-label="重新生成讲解"
        onClick={() => explain.mutate(true)}
      >
        没听懂？换一种讲法重新生成
      </button>
    </div>
  );
}

/* ---------------- 错题本 ---------------- */

function WrongBook() {
  const queryClient = useQueryClient();
  const [grade, setGrade] = useState("");
  const [subject, setSubject] = useState("");
  const [query, setQuery] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);

  const [formGrade, setFormGrade] = useState<(typeof GRADES)[number]>("高一");
  const [formSubject, setFormSubject] = useState<(typeof SUBJECTS)[number]>("数学");
  const [knowledge, setKnowledge] = useState("");
  const [question, setQuestion] = useState("");
  const [myAnswer, setMyAnswer] = useState("");
  const [formError, setFormError] = useState("");

  const list = useQuery({
    queryKey: ["wrong", grade, subject, query],
    queryFn: () =>
      api.listWrong({
        grade: grade || undefined,
        subject: subject || undefined,
        query: query || undefined,
      }),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["wrong"] });

  const add = useMutation({
    mutationFn: () =>
      api.addWrong({
        grade: formGrade,
        subject: formSubject,
        knowledgePoint: knowledge,
        question,
        myAnswer,
      }),
    onSuccess: (r) => {
      setQuestion("");
      setMyAnswer("");
      setKnowledge("");
      setFormError("");
      setShowForm(false);
      setOpenId(r.id);
      invalidate();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "录入失败，请重试"),
  });

  const transcribe = useMutation({
    mutationFn: async (file: File) => {
      const { dataBase64, mimeType } = await fileToBase64(file);
      return api.transcribeImage({ dataBase64, mimeType });
    },
    onSuccess: (r) => {
      if (r.text.includes("未识别到题目")) {
        setFormError("照片里没识别到题目，换个角度拍清楚一点，或直接打字录入。");
      } else {
        setQuestion(r.text);
        setFormError("");
      }
    },
    onError: (e) =>
      setFormError(e instanceof Error ? e.message : "识别失败，请打字录入"),
  });

  const toggle = useMutation({
    mutationFn: (w: Wrong) => api.toggleMastered({ id: w.id, mastered: !w.mastered }),
    onSuccess: invalidate,
    onError: () => {},
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteWrong({ id }),
    onSuccess: invalidate,
    onError: () => {},
  });

  const items = list.data?.items ?? [];
  const masteredCount = items.filter((i) => i.mastered).length;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-serif-cn dopa-title text-[28px] font-bold leading-tight">错题本</h2>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {items.length > 0
              ? `共 ${items.length} 道 · 已掌握 ${masteredCount} 道`
              : "把做错的题收进来，AI 老师逐道讲透"}
          </p>
        </div>
        <button
          type="button"
          className={primaryBtn}
          aria-label={showForm ? "收起录入表单" : "录入错题"}
          onClick={() => setShowForm((s) => !s)}
        >
          {showForm ? "收起" : "＋ 录错题"}
        </button>
      </div>

      {showForm && (
        <form
          className="space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!question.trim()) {
              setFormError("先把题干填上，或者拍张照片识别。");
              return;
            }
            add.mutate();
          }}
        >
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="选择年级">
            {GRADES.map((g) => (
              <Chip key={g} active={formGrade === g} onClick={() => setFormGrade(g)} label={`年级${g}`}>
                {g}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="选择科目">
            {SUBJECTS.map((s) => (
              <Chip key={s} active={formSubject === s} onClick={() => setFormSubject(s)} label={`科目${s}`}>
                {s}
              </Chip>
            ))}
          </div>
          <label className="block">
            <span className="text-sm text-[var(--dim)]">知识点（可选）</span>
            <input
              aria-label="知识点"
              className={inputCls}
              value={knowledge}
              {...FIELDS.addWrong.knowledgePoint}
              placeholder="如：二次函数配方法"
              onChange={(e) => setKnowledge(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="text-sm text-[var(--dim)]">题干</span>
            <textarea
              aria-label="题干"
              className={inputCls}
              rows={4}
              value={question}
              {...FIELDS.addWrong.question}
              placeholder="把题目打在这里，或点下面拍照识别"
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--accent)]">
            📷 拍照识别题目（JPG/PNG）
            <input
              type="file"
              accept="image/jpeg,image/png"
              aria-label="上传题目照片"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) transcribe.mutate(f);
                e.target.value = "";
              }}
            />
          </label>
          {transcribe.isPending && (
            <p className="text-sm text-[var(--dim)]" role="status">正在识别照片中的题目…</p>
          )}
          <label className="block">
            <span className="text-sm text-[var(--dim)]">我当时写的答案（可选，AI 会针对错因讲）</span>
            <input
              aria-label="我的答案"
              className={inputCls}
              value={myAnswer}
              {...FIELDS.addWrong.myAnswer}
              placeholder="如：-2"
              onChange={(e) => setMyAnswer(e.target.value)}
            />
          </label>
          {formError && (
            <p className="text-sm text-[var(--red)]" role="alert">{formError}</p>
          )}
          <button type="submit" className={primaryBtn} disabled={add.isPending} aria-label="保存错题">
            {add.isPending ? "保存中…" : "存入错题本"}
          </button>
        </form>
      )}

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="按年级筛选">
        <Chip active={grade === ""} onClick={() => setGrade("")} label="全部年级">全部年级</Chip>
        {GRADES.map((g) => (
          <Chip key={g} active={grade === g} onClick={() => setGrade(g)} label={`筛选${g}`}>{g}</Chip>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="按科目筛选">
        <Chip active={subject === ""} onClick={() => setSubject("")} label="全部科目">全部科目</Chip>
        {SUBJECTS.map((s) => (
          <Chip key={s} active={subject === s} onClick={() => setSubject(s)} label={`筛选${s}`}>{s}</Chip>
        ))}
      </div>
      <input
        aria-label="搜索错题"
        className={inputCls}
        value={query}
        {...FIELDS.listWrong.query}
        placeholder="搜题干或知识点…"
        onChange={(e) => setQuery(e.target.value)}
      />

      {list.isPending && <p className="text-[var(--dim)]">正在打开错题本…</p>}
      {list.isError && (
        <p className="text-[var(--red)]" role="alert">
          错题本加载失败。
          <button type="button" className="underline" aria-label="重试加载错题" onClick={() => list.refetch()}>
            重试
          </button>
        </p>
      )}
      {!list.isPending && items.length === 0 && (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-8 text-center text-[var(--dim)]">
          <p className="text-3xl" aria-hidden>📓</p>
          <p className="mt-2">这里还没有错题。点「＋ 录错题」收进第一道，或去练习测试里做一组，错题会自动进来。</p>
        </div>
      )}

      <ul className="space-y-3">
        {items.map((w) => (
          <li
            key={w.id}
            className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className="rounded-full px-2.5 py-0.5 font-semibold text-[#46315e]"
                style={{ background: candyOf(SUBJECTS.indexOf(w.subject as (typeof SUBJECTS)[number])) }}
              >
                {w.grade} · {w.subject}
              </span>
              {w.knowledgePoint && (
                <span className="rounded-full bg-[var(--chip-bg)] px-2 py-0.5 font-medium text-[var(--chip-text)]">
                  {w.knowledgePoint}
                </span>
              )}
              <span className="text-[var(--dim)]">
                {w.source === "practice" ? "练习错题" : "手动录入"} · {fmtDate(w.createdAt)}
              </span>
              {w.mastered && <span className="font-semibold text-[var(--ok-text)]">✓ 已掌握</span>}
            </div>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-[var(--text)]">{w.question}</p>
            {w.myAnswer && (
              <p className="mt-1.5 text-sm text-[var(--red)]">我的答案：{w.myAnswer}</p>
            )}
            {w.correctAnswer && (
              <p className="mt-0.5 text-sm text-[var(--accent)]">正确答案：{w.correctAnswer}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={openId === w.id ? ghostBtn : primaryBtn}
                aria-label={openId === w.id ? "收起讲解" : `看AI讲解：${w.subject}错题`}
                onClick={() => setOpenId(openId === w.id ? null : w.id)}
              >
                {openId === w.id ? "收起讲解" : w.hasExplanation ? "🎬 看 AI 讲解" : "🎬 AI 视频讲解"}
              </button>
              <button
                type="button"
                className={ghostBtn}
                aria-label={w.mastered ? "取消已掌握" : "标记已掌握"}
                onClick={() => toggle.mutate(w)}
              >
                {w.mastered ? "取消掌握" : "标记已掌握"}
              </button>
              <button
                type="button"
                className="px-2 text-sm text-[var(--dim)] underline"
                aria-label="删除这道错题"
                onClick={() => remove.mutate(w.id)}
              >
                删除
              </button>
            </div>
            {openId === w.id && (
              <div className="mt-4">
                <ExplanationView wrongId={w.id} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- 练习测试 ---------------- */

function Practice() {
  const queryClient = useQueryClient();
  const [grade, setGrade] = useState<(typeof GRADES)[number]>("高一");
  const [combo, setCombo] = useState("物化生");
  const [subject, setSubject] = useState<(typeof SUBJECTS)[number]>("数学");
  const [count, setCount] = useState(5);
  const [setId, setSetId] = useState<number | null>(null);
  const [questions, setQuestions] = useState<PracticeQ[]>([]);
  const [answers, setAnswers] = useState<number[]>([]);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [error, setError] = useState("");

  const history = useQuery({
    queryKey: ["practice-history"],
    queryFn: () => api.listPracticeHistory({}),
  });

  const generate = useMutation({
    mutationFn: () => api.generatePractice({ grade, subject, count }),
    onSuccess: (r) => {
      setSetId(r.setId);
      setQuestions(r.questions);
      setAnswers(r.questions.map(() => -1));
      setResult(null);
      setError("");
      queryClient.invalidateQueries({ queryKey: ["practice-history"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "出题失败，请重试"),
  });

  const submit = useMutation({
    mutationFn: () => api.submitPractice({ setId: setId ?? 0, answers }),
    onSuccess: (r) => {
      setResult(r);
      queryClient.invalidateQueries({ queryKey: ["wrong"] });
      queryClient.invalidateQueries({ queryKey: ["practice-history"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "交卷失败，请重试"),
  });

  const letters = ["A", "B", "C", "D"];
  const answered = answers.filter((a) => a >= 0).length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-serif-cn dopa-title text-[28px] font-bold leading-tight">练习测试</h2>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          参考历年全国卷题型与考点，按你的年级科目实时出题；错题自动进错题本。
        </p>
      </div>

      <div className="space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="练习年级">
          {GRADES.map((g) => (
            <Chip key={g} active={grade === g} onClick={() => setGrade(g)} label={`练习${g}`}>{g}</Chip>
          ))}
        </div>
        <p className="text-sm text-[var(--dim)]">选科组合（3+1+2）</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="选科组合">
          {COMBOS_312.map((c) => (
            <Chip
              key={c}
              active={combo === c}
              label={`组合${c}`}
              onClick={() => {
                setCombo(c);
                const allowed = comboSubjects(c);
                if (!allowed.includes(subject)) setSubject("数学");
              }}
            >
              {c}
            </Chip>
          ))}
        </div>
        <p className="text-sm text-[var(--dim)]">练习科目（语数英 + {combo}）</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="练习科目">
          {comboSubjects(combo).map((s) => (
            <Chip key={s} active={subject === s} onClick={() => setSubject(s)} label={`练习${s}`}>{s}</Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="题目数量">
          {[5, 8, 10].map((n) => (
            <Chip key={n} active={count === n} onClick={() => setCount(n)} label={`${n}道题`}>
              {`${n} 道`}
            </Chip>
          ))}
          <button
            type="button"
            className={`${primaryBtn} ml-auto`}
            aria-label="开始出题"
            disabled={generate.isPending}
            onClick={() => generate.mutate()}
          >
            {generate.isPending ? "出题中…" : questions.length ? "换一组新题" : "开始出题"}
          </button>
        </div>
        {error && <p className="text-sm text-[var(--red)]" role="alert">{error}</p>}
      </div>

      {generate.isPending && (
        <Generating label={`正在按${grade}${subject}全国卷题型出题…`} expectedSecs={35} />
      )}

      {questions.length > 0 && !generate.isPending && (
        <div className="space-y-3">
          {result && (
            <div className="dopa-board rounded-[var(--radius)] p-5 text-center">
              <p className="font-serif-cn text-3xl font-semibold">
                {result.score} / {result.total}
              </p>
              <p className="mt-1 text-sm text-white/85">
                {result.score === result.total
                  ? "全对！这组考点稳了。"
                  : `${result.addedToWrongBook} 道错题已进错题本，去听 AI 讲解吧。`}
              </p>
            </div>
          )}
          {questions.map((q, qi) => {
            const r = result?.results[qi];
            return (
              <div
                key={qi}
                className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div className="flex flex-wrap gap-1.5 text-xs text-[var(--dim)]">
                  <span className="font-medium text-[var(--text)]">第 {qi + 1} 题</span>
                  <span className="rounded-full bg-[var(--chip-bg)] px-2 py-0.5 font-medium text-[var(--chip-text)]">
                    {q.knowledgePoint}
                  </span>
                  <span>{q.reference}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed text-[var(--text)]">
                  {q.question}
                </p>
                <div className="mt-3 space-y-2">
                  {q.options.map((opt, oi) => {
                    const picked = answers[qi] === oi;
                    const isAnswer = r && r.answerIndex === oi;
                    const isWrongPick = r && picked && !r.correct;
                    return (
                      <button
                        key={oi}
                        type="button"
                        disabled={!!result}
                        aria-label={`第${qi + 1}题选项${letters[oi]}`}
                        aria-pressed={picked}
                        onClick={() =>
                          setAnswers((prev) => prev.map((a, i) => (i === qi ? oi : a)))
                        }
                        className={`block w-full rounded-2xl border-2 px-3.5 py-2.5 text-left leading-relaxed ${
                          isAnswer
                            ? "border-[#957dad] bg-[var(--ok-bg)] font-semibold text-[var(--ok-text)]"
                            : isWrongPick
                              ? "border-[var(--red)] bg-[var(--bad-bg)] font-medium text-[var(--red)]"
                              : picked
                                ? "border-[var(--accent)] bg-[var(--pick-bg)] font-medium text-[var(--text)]"
                                : "border-[var(--border)] text-[var(--text)]"
                        }`}
                      >
                        {letters[oi]}. {opt}
                        {isAnswer ? " ✓" : isWrongPick ? " ✗" : ""}
                      </button>
                    );
                  })}
                </div>
                {r && (
                  <p className="mt-3 border-t border-[var(--border)] pt-2.5 text-sm leading-relaxed text-[var(--dim)]">
                    <span className={r.correct ? "font-medium text-[var(--accent)]" : "font-medium text-[var(--red)]"}>
                      {r.correct ? "答对了。" : `答错了，正确答案 ${letters[r.answerIndex]}。`}
                    </span>
                    {r.explanation}
                  </p>
                )}
              </div>
            );
          })}
          {!result && (
            <button
              type="button"
              className={`${primaryBtn} w-full py-3`}
              aria-label="交卷判分"
              disabled={submit.isPending}
              onClick={() => submit.mutate()}
            >
              {submit.isPending
                ? "判分中…"
                : `交卷判分（已答 ${answered}/${questions.length}）`}
            </button>
          )}
        </div>
      )}

      {(history.data?.items.length ?? 0) > 0 && (
        <div>
          <h3 className="font-medium text-[var(--text)]">最近练习</h3>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
            {history.data?.items.map((h) => (
              <li key={h.id} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-[var(--text)]">
                  {h.grade} · {h.subject}
                  <span className="ml-2 text-[var(--dim)]">{fmtDate(h.createdAt)}</span>
                </span>
                <span className={h.score == null ? "text-[var(--dim)]" : "font-medium text-[var(--accent)]"}>
                  {h.score == null ? "未交卷" : `${h.score}/${h.total}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------------- 交流社区 ---------------- */

type Track = "sci" | "art" | "312" | "33" | "zj";
const TRACKS: { id: Track; label: string; note: string }[] = [
  { id: "312", label: "新高考3+1+2", note: "主版块：首选物理≈理科、首选历史≈文科，再选 2 科，共 12 种组合" },
  { id: "33", label: "新高考3+3", note: "语数外 + 物化生政史地 6 选 3，共 20 种组合" },
  { id: "zj", label: "浙江7选3", note: "语数外 + 物化生政史地技 7 选 3（含技术），共 35 种组合" },
  { id: "sci", label: "老高考理科（对照）", note: "对照说明：老高考理科 1 种——语数英 + 物化生；下方为各科对照版块" },
  { id: "art", label: "老高考文科（对照）", note: "对照说明：老高考文科 1 种——语数英 + 史地政；下方为各科对照版块" },
];

function boardsFor(track: Track): { id: string; label: string }[] {
  if (track === "sci") return SCI_SUBJECTS.map((s) => ({ id: `sci-${s}`, label: `${s}` }));
  if (track === "art") return ART_SUBJECTS.map((s) => ({ id: `art-${s}`, label: `${s}` }));
  if (track === "312") return COMBOS_312.map((c) => ({ id: `c312-${c}`, label: c }));
  if (track === "33") return COMBOS_33.map((c) => ({ id: `c33-${c}`, label: c }));
  return COMBOS_ZJ.map((c) => ({ id: `czj-${c}`, label: c }));
}

function boardLabel(board: string): string {
  const [prefix, rest] = board.split(/-(.+)/);
  if (prefix === "sci") return `理科 · ${rest}`;
  if (prefix === "art") return `文科 · ${rest}`;
  if (prefix === "c312") return `3+1+2 · ${rest}`;
  if (prefix === "c33") return `3+3 · ${rest}`;
  if (prefix === "czj") return `浙江7选3 · ${rest}`;
  return board;
}

function Community() {
  const queryClient = useQueryClient();
  const [track, setTrack] = useState<Track>("312");
  const [board, setBoard] = useState<string | null>(null);
  const [postId, setPostId] = useState<number | null>(null);
  const [nickname, setNickname] = useState(
    () => localStorage.getItem("nickname") ?? "",
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [error, setError] = useState("");

  const counts = useQuery({
    queryKey: ["board-counts"],
    queryFn: () => api.boardCounts({}),
  });
  const countOf = (id: string) =>
    counts.data?.counts.find((c) => c.board === id)?.count ?? 0;

  const posts = useQuery({
    queryKey: ["posts", board],
    queryFn: () => api.listPosts({ board: board ?? "" }),
    enabled: board != null && postId == null,
  });
  const post = useQuery({
    queryKey: ["post", postId],
    queryFn: () => api.getPost({ id: postId ?? 0 }),
    enabled: postId != null,
  });

  const saveNickname = (name: string) => {
    setNickname(name);
    localStorage.setItem("nickname", name);
  };

  const createPost = useMutation({
    mutationFn: () =>
      api.createPost({ board: board ?? "", title, body, author: nickname }),
    onSuccess: (r) => {
      setTitle("");
      setBody("");
      setError("");
      setPostId(r.id);
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["board-counts"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "发帖失败，请重试"),
  });

  const createReply = useMutation({
    mutationFn: () =>
      api.createReply({ postId: postId ?? 0, body: replyBody, author: nickname }),
    onSuccess: () => {
      setReplyBody("");
      setError("");
      queryClient.invalidateQueries({ queryKey: ["post", postId] });
      queryClient.invalidateQueries({ queryKey: ["posts"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "回复失败，请重试"),
  });

  if (postId != null) {
    const p = post.data?.post;
    return (
      <div className="space-y-4">
        <button
          type="button"
          className="text-sm text-[var(--accent)]"
          aria-label="返回帖子列表"
          onClick={() => setPostId(null)}
        >
          ← 返回{board ? boardLabel(board) : "版块"}
        </button>
        {post.isPending && <p className="text-[var(--dim)]">正在加载帖子…</p>}
        {post.isError && <p className="text-[var(--red)]" role="alert">帖子加载失败，请返回重试。</p>}
        {p && (
          <>
            <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-xs text-[var(--dim)]">
                {boardLabel(p.board)} · {p.author} · {fmtDate(p.createdAt)}
              </p>
              <h3 className="font-serif-cn mt-1 text-xl font-semibold text-[var(--text)]">{p.title}</h3>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed text-[var(--text)]">{p.body}</p>
            </article>
            <h4 className="font-medium text-[var(--text)]">
              回复（{post.data?.replies.length ?? 0}）
            </h4>
            {(post.data?.replies.length ?? 0) === 0 && (
              <p className="text-sm text-[var(--dim)]">还没有回复，来帮同学一把。</p>
            )}
            <ul className="space-y-2.5">
              {post.data?.replies.map((r) => (
                <li
                  key={r.id}
                  className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <p className="text-xs text-[var(--dim)]">{r.author} · {fmtDate(r.createdAt)}</p>
                  <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[var(--text)]">{r.body}</p>
                </li>
              ))}
            </ul>
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!nickname.trim()) return setError("先填个昵称再回复。");
                if (!replyBody.trim()) return setError("回复内容不能为空。");
                createReply.mutate();
              }}
            >
              <input
                aria-label="昵称"
                className={inputCls}
                value={nickname}
                {...FIELDS.createReply.author}
                placeholder="你的昵称，如：高二小明"
                onChange={(e) => saveNickname(e.target.value)}
              />
              <textarea
                aria-label="回复内容"
                className={inputCls}
                rows={3}
                value={replyBody}
                {...FIELDS.createReply.body}
                placeholder="写下你的解法或想法…"
                onChange={(e) => setReplyBody(e.target.value)}
              />
              {error && <p className="text-sm text-[var(--red)]" role="alert">{error}</p>}
              <button type="submit" className={primaryBtn} disabled={createReply.isPending} aria-label="发表回复">
                {createReply.isPending ? "发表中…" : "发表回复"}
              </button>
            </form>
          </>
        )}
      </div>
    );
  }

  if (board != null) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          className="text-sm text-[var(--accent)]"
          aria-label="返回全部版块"
          onClick={() => setBoard(null)}
        >
          ← 全部版块
        </button>
        <h3 className="font-serif-cn dopa-title text-[28px] font-bold leading-tight">{boardLabel(board)}</h3>
        <form
          className="space-y-2.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nickname.trim()) return setError("先填个昵称再发帖。");
            if (!title.trim()) return setError("标题不能为空。");
            if (!body.trim()) return setError("内容不能为空，把题目或问题写清楚。");
            createPost.mutate();
          }}
        >
          <p className="font-medium text-[var(--text)]">发新帖</p>
          <input
            aria-label="昵称"
            className={inputCls}
            value={nickname}
            {...FIELDS.createPost.author}
            placeholder="你的昵称，如：高三冲刺中"
            onChange={(e) => saveNickname(e.target.value)}
          />
          <input
            aria-label="帖子标题"
            className={inputCls}
            value={title}
            {...FIELDS.createPost.title}
            placeholder="标题，如：这道导数题第二问卡住了"
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            aria-label="帖子内容"
            className={inputCls}
            rows={4}
            value={body}
            {...FIELDS.createPost.body}
            placeholder="把题目、你的思路、卡住的地方写出来…"
            onChange={(e) => setBody(e.target.value)}
          />
          {error && <p className="text-sm text-[var(--red)]" role="alert">{error}</p>}
          <button type="submit" className={primaryBtn} disabled={createPost.isPending} aria-label="发布帖子">
            {createPost.isPending ? "发布中…" : "发布"}
          </button>
        </form>

        {posts.isPending && <p className="text-[var(--dim)]">正在加载帖子…</p>}
        {!posts.isPending && (posts.data?.posts.length ?? 0) === 0 && (
          <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center text-[var(--dim)]">
            这个版块还没有帖子，发第一帖吧。
          </p>
        )}
        <ul className="space-y-2.5">
          {posts.data?.posts.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-label={`打开帖子：${p.title}`}
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-left"
                onClick={() => setPostId(p.id)}
              >
                <p className="font-medium leading-relaxed text-[var(--text)]">{p.title}</p>
                <p className="mt-1 text-xs text-[var(--dim)]">
                  {p.author} · {fmtDate(p.createdAt)} · {p.replyCount} 条回复
                </p>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const boards = boardsFor(track);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-serif-cn dopa-title text-[28px] font-bold leading-tight">交流社区</h2>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          按文理与选科组合分版块，和同组合的同学一起讨论错题与方法。
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="选择分科体系">
        {TRACKS.map((t) => (
          <Chip
            key={t.id}
            active={track === t.id}
            onClick={() => setTrack(t.id)}
            label={`版块体系${t.label}`}
          >
            {t.label}
          </Chip>
        ))}
      </div>
      <p className="text-sm text-[var(--dim)]">
        {TRACKS.find((t) => t.id === track)?.note}
      </p>
      {track === "312" && (
        <>
          <h3 className="font-medium text-[var(--text)]">物理类（≈理科）6 种</h3>
          <BoardGrid boards={boards.slice(0, 6)} countOf={countOf} onPick={setBoard} />
          <h3 className="font-medium text-[var(--text)]">历史类（≈文科）6 种</h3>
          <BoardGrid boards={boards.slice(6)} countOf={countOf} onPick={setBoard} />
        </>
      )}
      {track !== "312" && (
        <BoardGrid boards={boards} countOf={countOf} onPick={setBoard} />
      )}
    </div>
  );
}

function BoardGrid({
  boards, countOf, onPick,
}: {
  boards: { id: string; label: string }[];
  countOf: (id: string) => number;
  onPick: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
      {boards.map((b, i) => (
        <button
          key={b.id}
          type="button"
          aria-label={`进入版块${b.label}`}
          onClick={() => onPick(b.id)}
          className="rounded-[var(--radius)] px-2 py-4 text-center text-[#46315e] shadow-md"
          style={{
            background: `linear-gradient(135deg, ${candyOf(i)}, ${candyOf(i + 2)})`,
          }}
        >
          <span className="font-serif-cn block text-lg font-bold">{b.label}</span>
          <span className="mt-0.5 block text-xs text-[#46315e]/70">
            {countOf(b.id) > 0 ? `${countOf(b.id)} 帖` : "暂无帖子"}
          </span>
        </button>
      ))}
    </div>
  );
}

/* ---------------- 客户端下载与服务端设置 ---------------- */

const RELEASE_BASE =
  "https://github.com/bcd4556/muse-gaokao-ai-tutor/releases/download/clients-latest";
const CLIENT_DOWNLOADS: { label: string; file: string; note: string }[] = [
  { label: "PC · Windows", file: "gaokao-ai-tutor-windows.exe", note: "安装包，双击安装" },
  { label: "PC · macOS", file: "gaokao-ai-tutor-macos.dmg", note: "未签名，首次打开右键「打开」" },
  { label: "PC · Linux", file: "gaokao-ai-tutor-linux.AppImage", note: "免安装，chmod +x 后运行" },
  { label: "安卓 APK", file: "gaokao-ai-tutor-android.apk", note: "测试签名，可直接安装" },
  { label: "iOS 自签版 IPA", file: "gaokao-ai-tutor-ios-unsigned.ipa", note: "未签名，用 AltStore / Sideloadly 自签" },
];

function Clients() {
  const [endpoint, setEndpoint] = useState(
    () => localStorage.getItem(API_ENDPOINT_KEY) ?? "",
  );
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const save = () => {
    const value = endpoint.trim();
    if (value && !/^https?:\/\/.+/.test(value)) {
      setError("地址要以 http:// 或 https:// 开头，如 https://你的服务器/actions");
      return;
    }
    setError("");
    if (value) localStorage.setItem(API_ENDPOINT_KEY, value);
    else localStorage.removeItem(API_ENDPOINT_KEY);
    setSaved(true);
    window.setTimeout(() => window.location.reload(), 600);
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-serif-cn dopa-title text-[28px] font-bold leading-tight">客户端</h2>
        <p className="mt-0.5 text-sm text-[var(--dim)]">
          PC、安卓、iOS 三端与这里同一套界面，安装包由 GitHub Actions 自动打包。
        </p>
      </div>

      <ul className="space-y-2.5">
        {CLIENT_DOWNLOADS.map((d, i) => (
          <li
            key={d.file}
            className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg"
              style={{ background: `linear-gradient(135deg, ${candyOf(i)}, ${candyOf(i + 2)})` }}
            >
              {d.file.endsWith(".apk") ? "🤖" : d.file.endsWith(".ipa") ? "🍎" : "💻"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-[var(--text)]">{d.label}</span>
              <span className="block text-sm text-[var(--dim)]">{d.note}</span>
            </span>
            <a
              className={primaryBtn}
              href={`${RELEASE_BASE}/${d.file}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`下载${d.label}客户端`}
            >
              下载
            </a>
          </li>
        ))}
      </ul>
      <p className="text-sm text-[var(--dim)]">
        全部版本与更新日志在{" "}
        <a
          className="text-[var(--accent)] underline"
          href="https://github.com/bcd4556/muse-gaokao-ai-tutor/releases/tag/clients-latest"
          target="_blank"
          rel="noreferrer"
        >
          GitHub Releases
        </a>
        。
      </p>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-medium text-[var(--text)]">iOS 自签安装（AltStore / Sideloadly）</h3>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 leading-relaxed text-[var(--text)]">
          <li>下载上面的「iOS 自签版 IPA」（未签名，不能直接装）。</li>
          <li>电脑装 AltServer（AltStore）或 Sideloadly，手机与电脑同一 Wi-Fi 并用数据线连接一次。</li>
          <li>用自己的 Apple ID 签名安装 IPA；免费账号签的 App 7 天过期，到期在 AltStore 里一键续签。</li>
          <li>首次打开若提示未受信任：设置 → 通用 → VPN 与设备管理 → 信任你的 Apple ID。</li>
        </ol>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-medium text-[var(--text)]">服务端地址</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
          在 Muse 里打开时不用填，错题、练习、社区与 AI 讲解走 Muse 的服务端。独立客户端（PC /
          安卓 / iOS）没有 Muse 宿主，需要填一个已部署的服务端 actions
          地址，客户端的全部数据与 AI 功能都连它。
        </p>
        <label className="mt-3 block">
          <span className="text-sm text-[var(--dim)]">actions 地址（留空 = 默认）</span>
          <input
            aria-label="服务端actions地址"
            className={inputCls}
            value={endpoint}
            placeholder="https://你的服务器/actions"
            onChange={(e) => {
              setEndpoint(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        {error && (
          <p className="mt-2 text-sm text-[var(--red)]" role="alert">{error}</p>
        )}
        <button
          type="button"
          className={`${primaryBtn} mt-3`}
          aria-label="保存服务端地址"
          onClick={save}
        >
          {saved ? "已保存，正在重新加载…" : "保存并重新加载"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- 主框架 ---------------- */

type Tab = "wrong" | "practice" | "community" | "clients";
const TABS: { id: Tab; label: string; icon: string; color: string }[] = [
  { id: "wrong", label: "错题本", icon: "📓", color: "#c26ba3" },
  { id: "practice", label: "练习测试", icon: "📝", color: "#8a6fa8" },
  { id: "community", label: "交流社区", icon: "💬", color: "#b07cc0" },
  { id: "clients", label: "客户端", icon: "📱", color: "#a86f9e" },
];

export function App() {
  const [tab, setTab] = useState<Tab>("wrong");
  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-3xl px-4 pb-28 pt-4">
        {tab === "wrong" && <WrongBook />}
        {tab === "practice" && <Practice />}
        {tab === "community" && <Community />}
        {tab === "clients" && <Clients />}
      </main>
      <nav
        aria-label="主导航"
        className="dopa-nav pb-safe fixed inset-x-0 bottom-0"
      >
        <div className="mx-auto flex max-w-3xl">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-label={t.label}
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-sm ${
                tab === t.id ? "font-bold" : "text-[var(--dim)]"
              }`}
              style={tab === t.id ? { color: t.color } : undefined}
            >
              <span
                className={`text-xl ${tab === t.id ? "scale-125" : ""} transition-transform`}
                aria-hidden
              >
                {t.icon}
              </span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
