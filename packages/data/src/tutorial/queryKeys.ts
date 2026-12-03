export const tutorialKeys = {
  all: ['tutorial'] as const,
  list: () => ['tutorial', 'list'] as const,
  detail: (slug: string) => ['tutorial', 'detail', slug] as const,
  faq: () => ['tutorial', 'faq'] as const,
}
