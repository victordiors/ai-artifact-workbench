import { useEffect, useState } from "react";
import { formatDuration } from "../../utils/format";

export interface RunDurationProps {
  startedAt: number;
  endedAt?: number | null;
}

export function RunDuration({ startedAt, endedAt }: RunDurationProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (endedAt != null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [endedAt, startedAt]);

  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{formatDuration((endedAt ?? now) - startedAt)}</span>;
}
