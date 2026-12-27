import { createRoot } from "react-dom/client";
import "./theme/tokens.css";
import "./styles/global.css";
import App from "./App";
import { installZoomGuards } from "./utils/zoom-guard";

installZoomGuards();

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<App />);
}
