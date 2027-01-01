import type { IconName } from './components/ui';

/** How a kind of work looks and greets you. The colours live in styles.css under [data-kit]. */
export interface KitLook {
  icon: IconName;
  /** Big line on an empty session. */
  hero: string;
  sub: string;
  starters: { icon: IconName; title: string; prompt: string }[];
}

export const KIT_LOOK: Record<string, KitLook> = {
  coding: {
    icon: 'terminal', hero: 'Ready.', sub: 'Plans first, edits second, runs your tests.',
    starters: [
      { icon: 'book', title: 'Tour the codebase', prompt: 'Give me a tour of this codebase' },
      { icon: 'alert', title: 'Fix failing tests', prompt: 'Find and fix the failing tests' },
      { icon: 'check', title: 'Review my changes', prompt: 'Review my uncommitted changes' },
      { icon: 'shield', title: 'Add missing tests', prompt: 'Add tests for the least-covered module' },
    ],
  },
  marketing: {
    icon: 'sparkles', hero: 'Let’s make something people click.', sub: 'Campaigns, posts, emails and pages in your brand voice.',
    starters: [
      { icon: 'sparkles', title: 'Plan a launch', prompt: '/launch-plan ' },
      { icon: 'share', title: '5 LinkedIn posts', prompt: 'Write 5 LinkedIn posts from the latest blog' },
      { icon: 'send', title: 'Welcome emails', prompt: 'Plan a 4-email welcome sequence' },
      { icon: 'edit', title: 'Punchier hero copy', prompt: 'Rewrite this landing page hero' },
    ],
  },
  design: {
    icon: 'layers', hero: 'What are we designing today?', sub: 'Logos, brand kits, landing pages and UI critiques. Results open in the Docs tab.',
    starters: [
      { icon: 'sparkles', title: 'Design a logo', prompt: '/logo-design A logo for ' },
      { icon: 'layers', title: 'Brand kit', prompt: '/brand-identity Create a brand kit for ' },
      { icon: 'monitor', title: 'Landing page', prompt: '/website-design A landing page for ' },
      { icon: 'shield', title: 'Critique a screen', prompt: 'Critique this screen design' },
    ],
  },
  research: {
    icon: 'book', hero: 'What do you want to know?', sub: 'Sourced briefs, comparisons and fact-checks.',
    starters: [
      { icon: 'book', title: 'Research brief', prompt: 'Write a research brief on…' },
      { icon: 'columns', title: 'Compare competitors', prompt: 'Compare the top 5 competitors in…' },
      { icon: 'list', title: 'Summarise papers', prompt: 'Summarise the key papers on…' },
      { icon: 'check', title: 'Fact-check a draft', prompt: 'Fact-check this draft' },
    ],
  },
  data: {
    icon: 'activity', hero: 'Ask your data anything.', sub: 'Profiles, trends, charts and checked numbers.',
    starters: [
      { icon: 'sparkles', title: 'Generate insights', prompt: '/insight-report ' },
      { icon: 'activity', title: 'What changed?', prompt: '/insight-report What changed in the numbers last month?' },
      { icon: 'columns', title: 'Pick a chart', prompt: 'Suggest the right chart for this data' },
      { icon: 'check', title: 'Review my SQL', prompt: 'Review this SQL for mistakes' },
    ],
  },
};

export const DEFAULT_LOOK: KitLook = {
  icon: 'sparkles', hero: 'What should this session work on?', sub: 'Risky actions wait for your approval.',
  starters: [
    { icon: 'folder', title: 'What is in this folder?', prompt: 'What is in this folder?' },
    { icon: 'list', title: 'Plan first', prompt: 'Make a plan before changing anything' },
    { icon: 'book', title: 'Summarise the README', prompt: 'Summarise the README' },
    { icon: 'check', title: 'List the TODOs', prompt: 'Find TODOs and list them' },
  ],
};

export const lookFor = (kitId?: string) => (kitId && KIT_LOOK[kitId]) || DEFAULT_LOOK;
