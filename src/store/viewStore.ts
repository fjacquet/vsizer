import { create } from 'zustand'

export type View = 'dashboard' | 'graph'

/** Which main pane is shown. Memory-only UI state (ADR-0004). */
export const useViewStore = create<{ view: View; setView(view: View): void }>((set) => ({
  view: 'dashboard',
  setView: (view) => set({ view }),
}))
