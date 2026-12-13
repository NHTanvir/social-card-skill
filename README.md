# social-card-skill — social card generator skill: OG images and carousels to PNG, no browser

[![CI](https://github.com/NHTanvir/social-card-skill/actions/workflows/ci.yml/badge.svg)](https://github.com/NHTanvir/social-card-skill/actions/workflows/ci.yml)
[![Node 22.18+](https://img.shields.io/badge/node-22.18%2B-blue)](package.json)
[![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

An agent skill and a command line tool that turn a JSON or CSV file into PNG cards: Open Graph images, social posts and carousel slides. It is for people who want an agent or a build script to make good-looking cards without designing HTML or installing a browser.

![A card with the title "What a week without alerts taught us" in white on a picture of hills](examples/output/photo-og.png)

More output: [a number card](examples/output/stat-og.png) and [a carousel slide](examples/output/list-portrait.png), all from [examples/cards.json](examples/cards.json).

## Install

You need Node 22.18 or newer. For your agent:

```
npx skills add NHTanvir/social-card-skill
```

Or copy `skills/social-card/` into `.claude/skills/`. The skill is one file that starts the tool with `npx`, so there is nothing else to copy. The first run downloads the tool and its dependencies.

## Use

Ask your agent for "an Open Graph image for this post" or "a five-slide carousel from these notes". Or write `cards.json` yourself:

```json
{
  "theme": "paper",
  "presets": ["og", "portrait"],
  "footer": "example.com/blog",
  "cards": [
    { "layout": "headline", "name": "builds", "title": "How we cut our build time from 14 minutes to 3" },
    { "layout": "stat", "theme": "grape", "value": "79%", "label": "less waiting for every pull request" }
  ]
}
```

```
$ npx github:NHTanvir/social-card-skill render cards.json
cards/builds-og.png  1200x630
cards/builds-portrait.png  1080x1350
cards/02-less-waiting-for-every-pull-request-og.png  1200x630
cards/02-less-waiting-for-every-pull-request-portrait.png  1080x1350
4 of 4 image(s) written
```

Long text gets smaller step by step. What still does not fit, or can't be drawn, is reported with its place in the file, and that card is not written:

```
$ npx github:NHTanvir/social-card-skill lint cards.json
error: cards[0].title (og): no font has "🚀" (U+1F680), remove it or add a font with --font FILE
error: cards[1].value (og): does not fit the layout stat, also not in the smallest size (33 characters), shorten it
2 image(s) checked: 2 error(s), 0 warning(s)
```

## Reference

| Command | What it does |
| --- | --- |
| `render FILE` | Checks the cards and writes one PNG per card and preset |
| `lint FILE` | Only checks |
| `list` | Shows presets, layouts with their fields, and themes |

| Option | Meaning |
| --- | --- |
| `--out DIR` | Output folder, default `cards`. Files with the same name are replaced |
| `--root DIR` | Project folder for pictures, default is the folder of FILE |
| `--preset NAMES` | Presets for cards that name none, separated by commas |
| `--theme NAME` | Theme for cards that name none |
| `--font FILE` | Extra TTF, OTF or WOFF font for characters that Inter lacks, can be repeated |
| `--json` | `lint` prints the findings as JSON |

| Preset | Size | For |
| --- | --- | --- |
| `og` | 1200x630 | [Open Graph](https://ogp.me/) image for link previews |
| `square` | 1080x1080 | square post |
| `portrait` | 1080x1350 | portrait post or carousel |
| `story` | 1080x1920 | full-screen vertical |
| `wide` | 1600x900 | landscape post or slide |
| `thumbnail` | 1280x720 | video thumbnail |

| Layout | Fields (optional ones in brackets) |
| --- | --- |
| `headline` | `title` [`kicker`, `subtitle`] |
| `quote` | `quote`, `author` [`role`] |
| `stat` | `value`, `label` [`kicker`, `note`] |
| `list` | `title`, `items` (1 to 6) [`kicker`] |
| `photo` | `title`, `image` [`kicker`, `subtitle`, `crop`] |
| `split` | `title`, `image` [`kicker`, `subtitle`, `crop`] |

Every card can also have `name` (the file name), `theme`, `presets` and `footer`. `crop` is the side of the picture to keep: `center`, `top`, `bottom`, `left` or `right`.

At the top level: `theme` (`paper`, `ink`, `mint` or `grape`), `presets`, `footer`, `carousel: true` for numbers like 2/7, and `colors` to replace `bg`, `ink`, `muted` or `accent`, for example `{ "accent": "#0A66C2" }`. Colours with less than [4.5:1 contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) are an error.

| Exit code | Meaning |
| --- | --- |
| 0 | Fine |
| 1 | A card has an error and was not written |
| 2 | Wrong use or unreadable input, nothing was written |

## When to use something else

Use [guizang-social-card-skill](https://github.com/op7418/guizang-social-card-skill) when you want cards in the style of Xiaohongshu and WeChat, motion cards, or a much larger set of hand-made layouts. It renders with Playwright and has the AGPL-3.0 licence. This project has six plain layouts, no browser and the MIT licence.

## Questions

### How do I generate Open Graph images without Puppeteer?

Describe the card in JSON and run `render`. [Satori](https://github.com/vercel/satori) turns the layout into SVG and [resvg](https://github.com/thx/resvg-js) turns that into a PNG, both inside the Node process.

### How do I make an OG image for every blog post?

Write a CSV with one row per post and run `render posts.csv --preset og`. The column `name` becomes the file name, so `first-week` gives `first-week-og.png`. See [examples/posts.csv](examples/posts.csv). List items in a cell are separated with `|`.

### Why is text unreadable on some photo cards?

Because the photo is as light as the text. The `photo` layout puts a 60% black shade behind white text. That is enough for a contrast above 4.5:1 even on a completely white photo, and a test checks it.

## Limits

- Latin, Greek and Cyrillic text works out of the box. Chinese, Japanese and Korean need a font with `--font`, and only line breaking and glyph lookup are tested for them, not the look of a finished card. Arabic, Hebrew, Indic and Thai text is refused.
- Emoji are reported as missing. Colour emoji fonts were not tested.
- Extra fonts have one weight, so a title in an extra font is not bold. WOFF2 files and TTC collections can't be used.
- Pictures are PNG or JPEG from the project folder. There is no download.
- Tested on Linux with Node 22 and 24 in CI. macOS and Windows were not tested.

## Contributing

```
npm install --ignore-scripts
npm run check
```

`check` runs the type checker, builds `dist/social-card.mjs` and runs the tests. Commit the new bundle with your change.

## License

[MIT](LICENSE). The tool installs these packages, they are not part of this repository: satori and @resvg/resvg-js (MPL-2.0) and the font [Inter](https://fontsource.org/fonts/inter) (OFL-1.1).
