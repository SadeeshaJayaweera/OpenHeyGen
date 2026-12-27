/** Rename the product here. Nothing else in the code spells out the name. */
const words = ['Open', 'HeyGen'] as const;
export const BRAND = {
  name: words.join(''),
  words,
  tagline: 'Open-source AI video studio',
  repoUrl: 'https://github.com/imagine-art/OpenHeyGen',
} as const;
