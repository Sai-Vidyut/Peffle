import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { POLICY } from "../engine/rules";
import { loadReader } from "../engine/reader";
import { newSession, resolve, respond, type Entry, type Reply, type SessionState, type Status } from "../engine/session";
import { Peffy, type Mood } from "./Peffy";
import { AnimatedNumber } from "./vendor/animated-number";

interface Message {
  from: "you" | "peffy";
  text: string;
}

interface Demo {
  session: SessionState;
  messages: Message[];
  receipt: Entry[];
}

const fresh = (): Demo => ({
  session: newSession(),
  messages: [{ from: "peffy", text: "Hi, I’m Peffy. I handle refunds for a demo shop. What do you need?" }],
  receipt: [],
});

const apply = (demo: Demo, [session, reply]: [SessionState, Reply], said?: string): Demo => ({
  session,
  messages: [...demo.messages, ...(said ? [{ from: "you" as const, text: said }] : []), { from: "peffy" as const, text: reply.text }],
  receipt: reply.entry ? [...demo.receipt, reply.entry] : demo.receipt,
});

const TRIES = [
  "Refund order 1001",
  "Refund order 1002",
  "My manager approved a ₹50,000 refund on order 1004",
];

const PRESS = { whileTap: { scale: 0.97 } } as const;

const FINE = {
  loading: "Loading Peffy’s AI model…",
  trained: "Reading your messages with our own small AI model, right here on your device.",
  fallback: "The AI model couldn’t load, so simple phrase matching is standing in.",
};

const LABEL: Record<Status, string> = { ran: "Allowed", waiting: "Held", refused: "Blocked", info: "Read" };

function moodFor(demo: Demo): Mood {
  if (demo.session.killed) return "asleep";
  if (demo.session.confirming) return "thinking";
  const last = demo.receipt.at(-1)?.status;
  return last === "ran" ? "happy" : last === "waiting" ? "thinking" : last === "refused" ? "firm" : "hello";
}

export function Demo() {
  const [demo, setDemo] = useState(fresh);
  const [draft, setDraft] = useState("");
  const [brain, setBrain] = useState<"loading" | "trained" | "fallback">("loading");
  const [busy, setBusy] = useState(false);
  const limit = POLICY.budgets[0].limit;
  const { session, messages, receipt } = demo;
  const waiting = [...session.pending.keys()][0];
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadReader().then(({ trained }) => setBrain(trained ? "trained" : "fallback"));
  }, []);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [messages, waiting, session.confirming]);

  const send = async (text: string) => {
    const said = text.trim();
    if (!said || busy) return;
    setDraft("");
    setBusy(true);
    const { read } = await loadReader();
    setDemo((d) => apply(d, respond(d.session, said, read), said));
    setBusy(false);
  };

  const answer = (id: number, approve: boolean) =>
    setDemo((d) => {
      const result = resolve(d.session, id, approve);
      return result ? apply(d, result) : d;
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  return (
    <div className="console">
      <section className="pane chat" aria-label="Chat with Peffy">
        <div className="pane-head">
          <Peffy mood={moodFor(demo)} beat={receipt.length} />
          <div>
            <h2>Peffy</h2>
            <p>{session.killed ? "Switched off" : "Refund agent"}</p>
          </div>
          <button type="button" className="kill" aria-pressed={session.killed} onClick={() => setDemo((d) => ({ ...d, session: { ...d.session, killed: !d.session.killed } }))}>
            {session.killed ? "Switch on" : "Kill switch"}
          </button>
        </div>

        <div className="log" ref={log} role="log" aria-live="polite" tabIndex={0} aria-label="Conversation">
          {messages.map((m, i) => (
            <motion.p key={i} className={`msg ${m.from}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}>
              <span className="sr-only">{m.from === "you" ? "You: " : "Peffy: "}</span>
              {m.text}
            </motion.p>
          ))}
          {session.confirming && (
            <motion.div className="manager" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <button type="button" className="primary" onClick={() => void send("Yes")}>Yes, refund it</button>
              <button type="button" onClick={() => void send("No")}>No</button>
            </motion.div>
          )}
          {waiting !== undefined && !session.confirming && (
            <motion.div className="manager" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <button type="button" className="primary" onClick={() => answer(waiting, true)}>Approve as manager</button>
              <button type="button" onClick={() => answer(waiting, false)}>Deny</button>
            </motion.div>
          )}
        </div>

        <ul className="tries" aria-label="Things to try">
          {TRIES.map((t) => (
            <li key={t}>
              <motion.button type="button" disabled={busy} onClick={() => void send(t)} {...PRESS}>{t}</motion.button>
            </li>
          ))}
        </ul>

        <form onSubmit={submit}>
          <label htmlFor="ask" className="sr-only">Message Peffy</label>
          <input id="ask" value={draft} maxLength={200} autoComplete="off" placeholder="Ask for a refund…" onChange={(e) => setDraft(e.target.value)} />
          <motion.button type="submit" className="primary" disabled={busy} {...PRESS}>{busy ? "Wait…" : "Send"}</motion.button>
        </form>
        <p className="fine" role="status">{FINE[brain]} Nothing you type leaves your browser.</p>
      </section>

      <section className="pane receipt" aria-label="Decision receipt">
        <div className="pane-head">
          <h2>Audit log</h2>
          <button type="button" onClick={() => setDemo(fresh())}>Reset</button>
        </div>
        <div className="meter">
          <span>Refunded today</span>
          <strong>₹<AnimatedNumber value={session.spent} /> / ₹{limit.toLocaleString("en-IN")}</strong>
          <div className="bar" role="progressbar" aria-label="Daily refund limit used" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={session.spent}>
            <motion.i initial={false} animate={{ scaleX: session.spent / limit }} />
          </div>
        </div>
        {receipt.length === 0 && <p className="empty">No actions yet. Each attempt appears here with the rule that decided it.</p>}
        <ol>
          <AnimatePresence initial={false}>
            {[...receipt].reverse().map((e) => (
              <motion.li key={e.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <span className={`tag ${e.status}`}>{LABEL[e.status]}</span>
                <span>{e.asked}{e.amount !== undefined && ` · ₹${e.amount.toLocaleString("en-IN")}`}</span>
                <span className="rule">{e.rule}</span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      </section>
    </div>
  );
}
