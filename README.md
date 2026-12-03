# TAKI ART — Moroccan Art Gallery

A React portfolio and artwork enquiry website for Ilhame Taki.

## Design direction
- Moroccan luxury gallery aesthetic: warm terracotta, deep indigo, brass/gold accents and geometric zellige ornament.
- Cinematic full-screen hero with an artwork slider, arch-inspired framing, and a Moroccan editorial layout.
- Gallery with category filters, animated artwork tiles and a selected-artwork details panel.
- Wearable art, artist statement, exhibitions/press and direct contact sections.
- English, French and Arabic (RTL).
- WhatsApp enquiries only: no cart, checkout or online payment.

## Run locally
```bash
npm install
npm run dev
```
Production build:
```bash
npm run build
```

## Content notes
- The gallery currently uses the artist photographs supplied for this project.
- Artwork titles and categories are provisional editorial labels; confirm them with the artist before publication.
- Availability, dimensions, materials, dates and prices are not assumed. Enquiries are routed to WhatsApp.
- Contact WhatsApp: +212 668-880711.
- Location shown: Rabat–Salé, Morocco.
- Replace or add artworks under `public/images/artworks/` and update the `artworks` array in `src/main.jsx`.


## Hero design update
The home hero now uses the supplied full-width Moroccan atelier scene (`public/images/decor/hero-moroccan-scene.png`) as its background, with transparent navigation, refined serif typography, gold accents, and responsive mobile treatment. Replace the generated scene with the artist's own approved studio/painting photograph when she provides it.

## Run locally
```bash
npm install
npm run dev
```


### Additional artist-provided artworks
Eight additional photographs supplied by the artist have been added to the Artworks collection. Their titles are provisional and can be edited when the artist confirms the official titles.
# takiart
