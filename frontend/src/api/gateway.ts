import { createContext, useContext } from "react";
import type { WorkbenchGateway } from "../types/gateway";

const GatewayContext = createContext<WorkbenchGateway | null>(null);

export const GatewayProvider = GatewayContext.Provider;

export function useGateway(): WorkbenchGateway {
  const gateway = useContext(GatewayContext);
  if (!gateway) throw new Error("网关尚未初始化");
  return gateway;
}
