// The app's series colors, authored once. Import-free: `basalt-ui tokens:css --extra` reads this file
// and writes `--basalt-<group>-<key>` for each pair (and the typed keys), so a chart takes the pair and
// an HTML mark takes `groupTokens('<group>', tokens.series.<group>).<key>`. This is the one file that
// writes raw color; a pair is `{ light, dark }` (lighter on dark, deeper on light).
//
//   export default {
//     series: {
//       app: {
//         sessions: { light: '#2871c7', dark: '#5190f7' },
//       },
//     },
//   } as const
//
// `fonts` re-points the three faces (a full font-family stack each; the app declares its own @font-face):
//
//   fonts: { sans: "'Instrument Sans Variable', ui-sans-serif, sans-serif" },
export default {
  series: {
    // One series from cold to warm, and rain: DESIGN.md, Series.
    weather: {
      freezing: { light: '#6255c4', dark: '#a79cf7' },
      cold: { light: '#2871c7', dark: '#6aa5f8' },
      mild: { light: '#0c857a', dark: '#3cc4b0' },
      warm: { light: '#b06a0a', dark: '#eab04a' },
      hot: { light: '#c2410c', dark: '#fb7f4b' },
      rain: { light: '#5b93cf', dark: '#4d7fb8' },
      night: { light: '#47507a', dark: '#000000' },
    },
  },
} as const
