# Marketing kit — Dr. Melanie de Schaetzen

| File | What it is |
|---|---|
| [fact-sheet.md](fact-sheet.md) | Every claim, its source, and what still needs her confirmation. Start here. |
| [speaking.md](speaking.md) | Her talks and teaching: dates, co-panellists, topics, links. |
| [copy.md](copy.md) | Positioning, taglines, biographies (EN, NL, FR), speaker introduction, three posts, boilerplate. |
| [one-pager.pdf](one-pager.pdf) | A4 profile to send to organisers, clients or press. Source: [one-pager.html](one-pager.html). |
| `visuals/og-image.jpg` | Link preview, 2400 × 1260. Also wired into the site as `public/og-image.jpg`. |
| `visuals/linkedin-banner.jpg` | LinkedIn cover, 3168 × 792. The lower left is kept clear for the profile photo. |
| `visuals/post-brand.jpg` · `post-record.jpg` · `post-teaching.jpg` | Square posts, 1080 × 1080: the headline, the championship record, the 2027 course. |
| `visuals/still-horse.jpg` · `still-radiograph.jpg` · `still-split.jpg` | Clean 1920 × 1080 stills without text, for anything else. |

The visuals are photographs of the live site, taken by `tools/marketing.mjs`, so they
change when the hero does. To regenerate them and the PDF:

```sh
npm run dev -- --port 5199
npm run marketing
```

The wording on the cards lives in `tools/marketing.mjs`; the one-pager's in
`one-pager.html`. The horse model's licence (see the main README) applies to these images
as much as to the site.
