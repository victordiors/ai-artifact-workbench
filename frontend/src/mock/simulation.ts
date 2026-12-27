import type { RunMode, RunProfile, RunStatus } from "../types/domain";

type FinishCallback = (runId: string, status: RunStatus, exitCode: number | null) => void;

const MAX_LINES = 2000;

export class SimulationEngine {
  private buffers = new Map<string, string[]>();
  private timers = new Map<string, Set<ReturnType<typeof setTimeout>>>();
  private intervals = new Map<string, Set<ReturnType<typeof setInterval>>>();
  private flushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Map<string, Set<(lines: string[]) => void>>();

  constructor(private onFinish: FinishCallback) {}

  seed(runId: string, lines: string[]) {
    this.buffers.set(runId, [...lines].slice(-MAX_LINES));
  }

  getLines(runId: string): string[] {
    return [...(this.buffers.get(runId) ?? [])];
  }

  subscribe(runId: string, cb: (lines: string[]) => void): () => void {
    let set = this.listeners.get(runId);
    if (!set) {
      set = new Set();
      this.listeners.set(runId, set);
    }
    set.add(cb);
    cb(this.getLines(runId));
    return () => {
      set.delete(cb);
      if (set.size === 0) this.listeners.delete(runId);
    };
  }

  private emitSnapshot(runId: string) {
    const set = this.listeners.get(runId);
    if (!set || set.size === 0) return;
    const snapshot = this.getLines(runId);
    set.forEach((cb) => cb(snapshot));
  }

  private scheduleFlush(runId: string) {
    if (this.flushTimers.has(runId)) return;
    const t = setTimeout(() => {
      this.flushTimers.delete(runId);
      this.emitSnapshot(runId);
    }, 50);
    this.flushTimers.set(runId, t);
  }

  push(runId: string, line: string) {
    const buf = this.buffers.get(runId) ?? [];
    const next = [...buf, line].slice(-MAX_LINES);
    this.buffers.set(runId, next);
    this.scheduleFlush(runId);
  }

  clear(runId: string) {
    this.buffers.set(runId, []);
    this.emitSnapshot(runId);
  }

  clearAllBuffersFor(runIds: string[]) {
    for (const id of runIds) {
      this.clearTimers(id);
      this.buffers.delete(id);
      this.listeners.delete(id);
    }
  }

  private clearTimers(runId: string) {
    for (const t of this.timers.get(runId) ?? []) clearTimeout(t);
    for (const t of this.intervals.get(runId) ?? []) clearInterval(t);
    const ft = this.flushTimers.get(runId);
    if (ft) clearTimeout(ft);
    this.timers.delete(runId);
    this.intervals.delete(runId);
    this.flushTimers.delete(runId);
  }

  private later(runId: string, ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers.get(runId)?.delete(t);
      fn();
    }, ms);
    if (!this.timers.has(runId)) this.timers.set(runId, new Set());
    this.timers.get(runId)!.add(t);
  }

  private every(runId: string, ms: number, fn: () => void) {
    const t = setInterval(fn, ms);
    if (!this.intervals.has(runId)) this.intervals.set(runId, new Set());
    this.intervals.get(runId)!.add(t);
  }

  start(runId: string, profile: RunProfile, mode: RunMode) {
    if (mode === "external_window") {
      this.push(runId, "独立窗口方式运行时，输出由外部终端窗口承载，此处仅展示状态摘要。");
      this.later(runId, 1200, () => this.push(runId, "外部窗口任务正在运行，状态正常"));
      this.later(runId, 3200, () => this.push(runId, "外部窗口任务仍在继续执行"));
      this.later(runId, 6000, () => {
        this.push(runId, "\u001b[32m外部窗口任务已完成（退出代码 0）\u001b[0m");
        this.complete(runId, "exited", 0);
      });
      return;
    }

    if (profile === "long-service") {
      this.push(runId, "正在准备工作环境");
      this.later(runId, 650, () => this.push(runId, "\u001b[32m服务监听已就绪，运行状态正常\u001b[0m"));
      this.later(runId, 1400, () => this.push(runId, "连接通道已建立，等待任务指令"));
      this.every(runId, 6000, () => this.push(runId, "心跳检查正常，服务持续运行中"));
      return;
    }

    if (profile === "quick-fail") {
      this.push(runId, "正在读取配置并执行严格校验");
      this.later(runId, 650, () => this.push(runId, "基础字段检查通过，继续检查依赖段落"));
      this.later(runId, 1200, () => this.push(runId, "\u001b[33m发现需要复核的配置段落\u001b[0m"));
      this.later(runId, 1800, () => {
        this.push(runId, "\u001b[31m执行失败：配置校验未通过，请核对后重跑（退出代码 1）\u001b[0m");
        this.complete(runId, "failed", 1);
      });
      return;
    }

    this.push(runId, "正在启动任务并准备工作目录");
    this.later(runId, 500, () => this.push(runId, "参数检查通过，开始执行主要步骤"));
    this.later(runId, 1000, () => this.push(runId, "主要步骤已完成，正在整理结果"));
    this.later(runId, 1500, () => {
      this.push(runId, "\u001b[32m任务顺利完成（退出代码 0）\u001b[0m");
      this.complete(runId, "exited", 0);
    });
  }

  private complete(runId: string, status: RunStatus, exitCode: number | null) {
    this.clearTimers(runId);
    this.emitSnapshot(runId);
    this.onFinish(runId, status, exitCode);
  }

  stop(runId: string) {
    this.clearTimers(runId);
    this.push(runId, "任务已停止，相关子进程已模拟清理");
    this.emitSnapshot(runId);
  }

  dispose() {
    for (const runId of Array.from(this.timers.keys())) this.clearTimers(runId);
    this.listeners.clear();
  }
}
