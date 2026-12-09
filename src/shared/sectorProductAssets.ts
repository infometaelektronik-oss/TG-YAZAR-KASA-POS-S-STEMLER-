// Client-only static Vite asset imports for studio-white sector product samples.
// Do NOT import this module from server.ts or Node.js CLI tests.
import butcherMeatImg from '../assets/images/butcher_meat_cuts_1796856355525.jpg';
import cafeLatteCroissantImg from '../assets/images/cafe_latte_croissant_1796856355833.jpg';
import cosmeticsSkincareImg from '../assets/images/cosmetics_skincare_set_1796856356356.jpg';
import homePorcelainDecorImg from '../assets/images/home_porcelain_decor_1796856356698.jpg';
import automotiveBrakePartImg from '../assets/images/automotive_brake_part_1796856356937.jpg';
import stationeryNotebookPensImg from '../assets/images/stationery_notebook_pens_1796856356349.jpg';

const LOGICAL_SECTOR_SAMPLE_MAP: Record<string, string> = {
  '/assets/sector-samples/butcher_meat_cuts.jpg': butcherMeatImg,
  '/assets/sector-samples/cafe_latte_croissant.jpg': cafeLatteCroissantImg,
  '/assets/sector-samples/cosmetics_skincare_set.jpg': cosmeticsSkincareImg,
  '/assets/sector-samples/home_porcelain_decor.jpg': homePorcelainDecorImg,
  '/assets/sector-samples/automotive_brake_part.jpg': automotiveBrakePartImg,
  '/assets/sector-samples/stationery_notebook_pens.jpg': stationeryNotebookPensImg,
};

const FILENAME_FALLBACKS: [string, string][] = [
  ['butcher_meat_cuts', butcherMeatImg],
  ['cafe_latte_croissant', cafeLatteCroissantImg],
  ['cosmetics_skincare_set', cosmeticsSkincareImg],
  ['home_porcelain_decor', homePorcelainDecorImg],
  ['automotive_brake_part', automotiveBrakePartImg],
  ['stationery_notebook_pens', stationeryNotebookPensImg],
];

export function resolveProductImageUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (LOGICAL_SECTOR_SAMPLE_MAP[url]) {
    return LOGICAL_SECTOR_SAMPLE_MAP[url];
  }
  for (const [needle, bundledUrl] of FILENAME_FALLBACKS) {
    if (url.includes(needle)) {
      return bundledUrl;
    }
  }
  return url;
}
