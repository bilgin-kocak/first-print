import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

/** Puts a page into the document that loaded its script: index.html or more.html. */
export function mount(page: ReactNode): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("this document has no #root");
  createRoot(root).render(<StrictMode>{page}</StrictMode>);
}
