import React from "react";
import { createRoot } from "react-dom/client";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-matcha/theme.css";
import "./styles/styles.css";
import "./styles/redesign.css";
import "./styles/color-mode.css";
import "./styles/meeting-views.css";
import "./features/assistant/assistant.css";
import App from "./App";
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
