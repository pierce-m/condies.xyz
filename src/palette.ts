import { useEffect, useState } from 'react';

// Series hues come from a CVD-validated categorical palette, stepped separately for light and dark surfaces.
// "Feels like" shares the temperature hue and is told apart by its dash pattern.
const light = {
  temp: '#f47230',
  feels: '#f47230',
  dewpoint: '#00b894',
  sendex: '#257de0',
  humidity: '#6a4ce2',
  pop: '#257de0',
  sky: '#d9cdb8',
  wind: '#257de0',
  gust: '#8fb8e8',
  night: 'rgba(70, 45, 20, 0.07)',
  grid: '#ece2d0',
  axis: '#7a6a5c',
  midnight: '#d4c5ad',
  surface: '#fffaf1',
  text: '#2a1f17',
};

const dark: typeof light = {
  temp: '#e76624',
  feels: '#e76624',
  dewpoint: '#00a888',
  sendex: '#338ced',
  humidity: '#9887ef',
  pop: '#338ced',
  sky: '#4d4036',
  wind: '#338ced',
  gust: '#1f5591',
  night: 'rgba(0, 0, 0, 0.28)',
  grid: '#3a2f27',
  axis: '#b09f8c',
  midnight: '#55463a',
  surface: '#241c16',
  text: '#f3e9da',
};

export type Palette = typeof light;

export function usePalette(): Palette {
  const query = '(prefers-color-scheme: dark)';
  const [isDark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return isDark ? dark : light;
}
