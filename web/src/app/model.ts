// The model to train, chosen once in the header and shared by every page (builder, Orbit,
// Optimiser). Kept in this browser; a shared design link brings its own model with it.
import { useEffect, useState } from "react";
import { catalog } from "../engine/catalog";

const KEY = "orbital.model";
const EVENT = "orbital-model";
export const DEFAULT_MODEL = "frontier_closed_2026";

const valid = (id: string | null | undefined): id is string => !!id && catalog.models.some((m) => m.id === id);

export function getModel(): string {
  try {
    const v = localStorage.getItem(KEY);
    return valid(v) ? v : DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

export function setModel(id: string) {
  if (!valid(id) || id === (current ?? getModel())) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* blocked storage: the choice lasts for this page only */
  }
  current = id;
  window.dispatchEvent(new Event(EVENT));
}

let current: string | null = null;

/** The shared model, and a setter. Every component using it follows changes made anywhere. */
export function useModel(): [string, (id: string) => void] {
  const [m, setM] = useState(() => current ?? getModel());
  useEffect(() => {
    const on = () => setM(current ?? getModel());
    // Another tab changed the stored choice: it wins over this tab's copy.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY && e.key !== null) return;
      current = null;
      on();
    };
    window.addEventListener(EVENT, on);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return [m, setModel];
}
