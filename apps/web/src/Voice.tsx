import { tr, locale } from "./i18n";
import { useEffect, useState, useRef } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
type Recognition = {
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: () => void;
  onend: () => void;
};
type Engine = new () => Recognition;
export function Dictate({
  append,
  disabled,
}: {
  append: (value: string) => void;
  disabled: boolean;
}) {
  const ref = useRef<Recognition | null>(null);
  const [active, set] = useState(false),
    [error, fail] = useState("");
  useEffect(
    () => () => {
      const r = ref.current;
      ref.current = null;
      r?.abort();
    },
    [],
  );
  function toggle() {
    const w = window as Window & {
      SpeechRecognition?: Engine;
      webkitSpeechRecognition?: Engine;
    };
    const Recognize = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Recognize) return fail(tr("浏览器不支持语音识别，请使用键盘输入。"));
    if (ref.current) {
      ref.current.stop();
      return;
    }
    fail("");
    try {
      const r = new Recognize();
      ref.current = r;
      r.lang = locale();
      r.onresult = (e) => {
        if (ref.current === r) append(e.results[0][0].transcript);
      };
      r.onend = () => {
        if (ref.current === r) {
          ref.current = null;
          set(false);
        }
      };
      r.onerror = () => {
        if (ref.current === r) fail(tr("识别失败，请检查麦克风权限和网络。"));
      };
      r.start();
      set(true);
    } catch {
      ref.current = null;
      set(false);
      fail(tr("无法启动语音识别。"));
    }
  }
  return (
    <>
      <button
        type="button"
        aria-pressed={active}
        disabled={disabled && !active}
        aria-label={active ? tr("停止录音") : tr("语音输入")}
        title={tr("普通话语音输入，浏览器可能使用在线识别")}
        onClick={toggle}
      >
        {active ? <Square /> : <Mic />}
      </button>
      {error && (
        <small role="alert" onClick={() => fail("")}>
          {error}
        </small>
      )}
    </>
  );
}
export function ReadAloud({ text }: { text: string }) {
  const [active, set] = useState(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (current.current) window.speechSynthesis?.cancel();
    },
    [],
  );
  if (!window.speechSynthesis) return null;
  return (
    <button
      type="button"
      aria-label={active ? tr("停止朗读") : tr("朗读回复")}
      onClick={() => {
        window.speechSynthesis.cancel();
        if (active) {
          set(false);
          current.current = null;
          return;
        }
        const speech = new SpeechSynthesisUtterance(text);
        speech.lang = locale();
        current.current = speech;
        speech.onend = speech.onerror = () => {
          if (current.current === speech) {
            current.current = null;
            set(false);
          }
        };
        set(true);
        window.speechSynthesis.speak(speech);
      }}
    >
      {active ? <Square size={16} /> : <Volume2 size={16} />}
    </button>
  );
}
