import { createMockGateway, type MockGateway } from "../mock/mock-gateway";
import type { WorkbenchGateway } from "../types/gateway";
import { NativeGateway } from "./native-gateway";
import { isNativeShell } from "./shell-bridge";

export type GatewayMode = "native" | "preview";

export interface GatewayFactoryResult {
  gateway: WorkbenchGateway;
  mode: GatewayMode;
  nativeGateway?: NativeGateway;
  mockGateway?: MockGateway;
}

/**
 * 根据运行环境选择网关：桌面壳内使用 NativeGateway（真实 Go 后端），
 * 浏览器预览仍使用 MockGateway。
 */
export function createGateway(): GatewayFactoryResult {
  if (isNativeShell()) {
    const nativeGateway = new NativeGateway();
    return { gateway: nativeGateway, mode: "native", nativeGateway };
  }
  const mockGateway = createMockGateway();
  return { gateway: mockGateway, mode: "preview", mockGateway };
}
