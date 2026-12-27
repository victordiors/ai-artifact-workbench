export interface AnsiSegment {
  text: string;
  color?: string;
  background?: string;
  bold?: boolean;
}

const ANSI_FG: Record<number, string> = {
  30: "#94A3B8",
  31: "#FCA5A5",
  32: "#6EE7B7",
  33: "#FCD34D",
  34: "#93C5FD",
  35: "#D8B4FE",
  36: "#67E8F9",
  37: "#E2E8F0",
  90: "#94A3B8",
  91: "#FDA4AF",
  92: "#34D399",
  93: "#FBBF24",
  94: "#60A5FA",
  95: "#C084FC",
  96: "#22D3EE",
  97: "#F8FAFC",
};

const ANSI_BG: Record<number, string> = {
  40: "#1E293B",
  41: "#7F1D1D",
  42: "#14532D",
  43: "#713F12",
  44: "#1E3A8A",
  45: "#581C87",
  46: "#164E63",
  47: "#E2E8F0",
};

function stripControlSequences(input: string): string {
  return input
    .replace(/\u001b\][\s\S]*?(?:\u0007|\u001b\\)/g, "")
    .replace(/\u009b[\s\S]*?(?:\u0007|\u009c)/g, "")
    .replace(/\u001bP[\s\S]*?\u001b\\/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f]/g, "");
}

export function parseAnsi(raw: string): AnsiSegment[] {
  const clean = stripControlSequences(raw);
  const re = /\u001b\[([0-9;]*)m/g;
  const segments: AnsiSegment[] = [];
  let lastIndex = 0;
  let state: Omit<AnsiSegment, "text"> = {};

  const pushText = (text: string) => {
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.color === state.color && prev.background === state.background && prev.bold === state.bold) {
      prev.text += text;
    } else {
      segments.push({ text, ...state });
    }
  };

  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) {
    pushText(clean.slice(lastIndex, match.index));
    const codes = (match[1] || "0").split(";").map((n) => Number.parseInt(n || "0", 10));
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) state = {};
      else if (code === 1) state = { ...state, bold: true };
      else if (code === 22) state = { ...state, bold: undefined };
      else if (code === 39) state = { ...state, color: undefined };
      else if (code === 49) state = { ...state, background: undefined };
      else if (ANSI_FG[code]) state = { ...state, color: ANSI_FG[code] };
      else if (ANSI_BG[code]) state = { ...state, background: ANSI_BG[code] };
    }
    lastIndex = re.lastIndex;
  }
  pushText(clean.slice(lastIndex));
  return segments;
}
