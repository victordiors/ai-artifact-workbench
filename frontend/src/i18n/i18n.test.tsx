import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GatewayProvider } from "../api/gateway";
import { createMockGateway } from "../mock/mock-gateway";
import { bindGateway, useWorkbenchStore } from "../state/store";
import { loadPreferences } from "../state/preferences";
import { GeneralSettings } from "../components/settings/GeneralSettings";
import { getLanguage, setLanguage, translate } from "./index";

let gw: ReturnType<typeof createMockGateway>;
let unbind: (() => void) | undefined;

beforeEach(() => {
  gw = createMockGateway();
  unbind = bindGateway(gw);
  useWorkbenchStore.getState().setLanguage("en");
});

afterEach(async () => {
  cleanup();
  unbind?.();
  unbind = undefined;
  await gw.dispose();
  useWorkbenchStore.getState().setLanguage("zh");
});

describe("界面语言与翻译", () => {
  it("偏好默认英文，切换语言会持久化并同步文档标题与 lang", () => {
    const raw = window.localStorage.getItem("workbench.prefs.v1");
    window.localStorage.removeItem("workbench.prefs.v1");
    expect(loadPreferences().language).toBe("en");
    if (raw) window.localStorage.setItem("workbench.prefs.v1", raw);

    expect(getLanguage()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("AI Artifact Workbench");

    useWorkbenchStore.getState().setLanguage("zh");
    expect(getLanguage()).toBe("zh");
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(document.title).toBe("AI 产物工作台");
    expect(JSON.parse(window.localStorage.getItem("workbench.prefs.v1")!).language).toBe("zh");

    useWorkbenchStore.getState().setLanguage("en");
    expect(JSON.parse(window.localStorage.getItem("workbench.prefs.v1")!).language).toBe("en");
  });

  it("动态文案规则可翻译排序、目录树、运行面板与保存提示且不会递归", () => {
    expect(translate("排序：自定义顺序")).toBe("Sort: Custom order");
    expect(translate("展开「电商业务」")).toBe('Expand "电商业务"');
    expect(translate("进程号 48210 · 已运行")).toBe("PID 48210 · Running for");
    expect(translate("已保存「前端预览服务」的修改")).toBe('Saved changes to "前端预览服务"');
    expect(translate("已退出（代码 0）")).toBe("Exited (code 0)");
    expect(translate("约 2 兆")).toBe("~2 MB");
    expect(translate("今天 09:05")).toBe("Today 09:05");
  });

  it("中文模式下文案保持原样", () => {
    setLanguage("zh");
    expect(translate("排序：自定义顺序")).toBe("排序：自定义顺序");
    expect(translate("展开「电商业务」")).toBe("展开「电商业务」");
  });

  it("常规设置中的语言下拉默认英文，可切换为中文并即时更新界面", async () => {
    const user = userEvent.setup();
    render(
      <GatewayProvider value={gw}>
        <GeneralSettings />
      </GatewayProvider>,
    );
    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
    const select = screen.getByLabelText("Language") as HTMLSelectElement;
    expect(select.value).toBe("en");
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["English", "简体中文"]);

    await user.selectOptions(select, "zh");
    expect(screen.getByRole("heading", { name: "常规" })).toBeInTheDocument();
    expect((screen.getByLabelText("界面语言") as HTMLSelectElement).value).toBe("zh");

    await user.selectOptions(screen.getByLabelText("界面语言"), "en");
    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("workbench.prefs.v1")!).language).toBe("en");
  });
});
