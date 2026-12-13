---
name: social-card
description: Renders social cards, Open Graph images and carousels to PNG from a JSON or CSV file, without a browser. Use when the user wants a link preview image, a share image for a blog post, a quote or number card, or a set of carousel slides.
---

# Social cards

You write the words in `cards.json`. The tool does the layout, so never write HTML or pick font sizes.

1. Pick the sizes the user needs: `og` 1200x630 (link preview), `portrait` 1080x1350 (carousel), `square` 1080x1080, `story` 1080x1920, `wide` 1600x900, `thumbnail` 1280x720. Pick one theme: `paper`, `ink`, `mint` or `grape`.
2. Write `cards.json` in the project folder. Use only facts and quotes from the user's text. Never invent a number or a person.

   ```json
   {
     "theme": "paper",
     "presets": ["portrait"],
     "footer": "example.com",
     "carousel": true,
     "cards": [
       { "layout": "headline", "kicker": "Guide", "title": "Short title", "subtitle": "One sentence." },
       { "layout": "stat", "value": "79%", "label": "less waiting", "note": "Where the number comes from." },
       { "layout": "list", "title": "Try this first", "items": ["One point", "Another point"] },
       { "layout": "quote", "quote": "The exact words.", "author": "Name", "role": "Job" },
       { "layout": "photo", "title": "Text over a photo", "image": "img/photo.jpg" },
       { "layout": "split", "title": "Text beside a screenshot", "image": "img/app.png", "crop": "top" }
     ]
   }
   ```

   `carousel` numbers the cards (1/6). A card can have its own `theme`, `presets`, `footer` and `name` (the file name). `colors` at the top level replaces `bg`, `ink`, `muted` or `accent` with the brand's hex colours.
3. Check it:

   ```
   npx --yes github:NHTanvir/social-card-skill lint cards.json
   ```

   Fix every error, then run it again:
   - "does not fit": shorten the text. Keep the meaning.
   - "no font has": remove the emoji or symbol, or ask the user for a TTF, OTF or WOFF font and pass it with `--font FILE`.
   - image errors: the picture must be a PNG or JPEG inside the project folder. Ask for it, don't download one.
   - contrast errors: take a darker or lighter colour.
4. Render it:

   ```
   npx --yes github:NHTanvir/social-card-skill render cards.json --out cards
   ```

5. Open every PNG and look at it: is the important part of a photo visible (change `crop` if not), and does each slide make sense alone? Then give the user the file paths.

For many posts, write a CSV with the columns `name,layout,kicker,title,subtitle` and add `--preset og`. Separate list items with `|`.

Exit codes: 0 fine, 1 a card has an error and was not written, 2 wrong use or unreadable input. `list` shows every field.
