import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import EasingStudio from "./components/EasingStudio";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <EasingStudio />
  </StrictMode>,
);
