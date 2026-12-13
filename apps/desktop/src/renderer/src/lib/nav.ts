import { create } from 'zustand'

export type Page =
  'search' | 'results' | 'saved' | 'applications' | 'external' | 'sources' | 'profile' | 'settings'

interface NavState {
  page: Page
  applicationId: number | null
  go: (page: Page) => void
  openApplication: (id: number) => void
}

export const useNav = create<NavState>((set) => ({
  page: 'search',
  applicationId: null,
  go: (page) => set({ page, applicationId: null }),
  openApplication: (id) => set({ page: 'applications', applicationId: id })
}))
