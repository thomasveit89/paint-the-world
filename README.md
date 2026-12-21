# Paint the World

A quick flag game. A country lights up on the map, you tap its flag, and it stays painted.

**Play: https://thomasveit89.github.io/paint-the-world/**

- **Play:** no timer. Your map is saved in your browser until all 197 countries are painted.
- **60s Rush:** a blank map and one minute. A wrong answer costs 3 seconds.

## Development

```sh
npm install
npm run dev     # also reachable from a phone on the same Wi-Fi
npm run build
npm run data    # only needed to rebuild the map data and flags
```

Plain TypeScript and canvas, built with Vite. Every push to `main` is published to GitHub Pages.

## Credits

- Map shapes: [Natural Earth](https://www.naturalearthdata.com/) via [world-atlas](https://github.com/topojson/world-atlas)
- Flags: [flag-icons](https://github.com/lipis/flag-icons) (MIT)
- Country data: [world-countries](https://github.com/mledoze/countries) (ODbL)
- Typeface: [Grandstander](https://github.com/tyrusc/grandstander) (OFL)
