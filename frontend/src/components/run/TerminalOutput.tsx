import { useCallback, useEffect, useRef, useState } from "react";
import { getActiveGateway } from "../../state/store";
import { parseAnsi } from "../../utils/ansi";
import styles from "./TerminalOutput.module.css";

export interface TerminalOutputProps {
  runId: string | null;
  autoScroll?: boolean;
  onLinesChange?: (lines: string[]) => void;
}

function requestFrame(cb: () => void): number {
  if (typeof window.requestAnimationFrame === "function") return window.requestAnimationFrame(cb);
  return window.setTimeout(cb, 16);
}

function cancelFrame(id: number) {
  if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(id);
  else window.clearTimeout(id);
}

export function TerminalOutput({ runId, autoScroll = true, onLinesChange }: TerminalOutputProps) {
  const [lines, setLines] = useState<string[]>([]);
  const [stick, setStick] = useState(true);
  const [hasNew, setHasNew] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const pendingRef = useRef<string[] | null>(null);
  const onLinesChangeRef = useRef(onLinesChange);
  onLinesChangeRef.current = onLinesChange;

  useEffect(() => {
    setLines([]);
    stickRef.current = true;
    setStick(true);
    setHasNew(false);
    onLinesChangeRef.current?.([]);
    if (!runId) return;

    let disposed = false;
    const flush = () => {
      rafRef.current = null;
      if (disposed || !pendingRef.current) return;
      const next = pendingRef.current;
      pendingRef.current = null;
      setLines(next);
    };

    const off = getActiveGateway().onRunOutput(runId, (snapshot) => {
      if (disposed) return;
      onLinesChangeRef.current?.(snapshot);
      pendingRef.current = snapshot;
      if (rafRef.current === null) rafRef.current = requestFrame(flush);
    });

    return () => {
      disposed = true;
      if (rafRef.current !== null) {
        cancelFrame(rafRef.current);
        rafRef.current = null;
      }
      pendingRef.current = null;
      off();
    };
  }, [runId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (autoScroll && stickRef.current) {
      if (el) el.scrollTop = el.scrollHeight;
      setHasNew(false);
    } else if (lines.length > 0) {
      setHasNew(true);
    }
  }, [lines, autoScroll]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nextStick = distance < 48;
    if (stickRef.current !== nextStick) {
      stickRef.current = nextStick;
      setStick(nextStick);
      if (nextStick) setHasNew(false);
    }
  }, []);

  const handleJump = () => {
    const el = scrollRef.current;
    stickRef.current = true;
    setStick(true);
    setHasNew(false);
    if (el) el.scrollTop = el.scrollHeight;
  };

  const showJump = lines.length > 0 && (!stick || (!autoScroll && hasNew));

  return (
    <div className={styles.wrap}>
      <div ref={scrollRef} className={styles.output} data-testid="terminal-output" onScroll={handleScroll}>
        {lines.length === 0 ? (
          <div className={styles.empty}>暂无输出内容</div>
        ) : (
          lines.map((line, index) => (
            <div key={index} data-raw-text="true" className={`${styles.line} raw-text`}>
              {line === ""
                ? "\u00A0"
                : parseAnsi(line).map((seg, i) => (
                    <span
                      key={i}
                      style={{
                        color: seg.color,
                        backgroundColor: seg.background,
                        fontWeight: seg.bold ? 700 : undefined,
                      }}
                    >
                      {seg.text}
                    </span>
                  ))}
            </div>
          ))
        )}
      </div>
      {showJump && (
        <button type="button" className={`btn btn-sm ${styles.jump}`} onClick={handleJump}>
          有新输出 · 回到底部
        </button>
      )}
    </div>
  );
}
