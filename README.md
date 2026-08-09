# Bifrost

Bifrost is a Next.js-based maritime mapping and monitoring application. It renders interactive maps of maritime zones — including India-specific Exclusive Economic Zone (EEZ) boundaries at 12NM and 24NM — with support for threat detection overlays and real-time situational awareness panels.

## Features

- 🗺️ Interactive maritime boundary maps powered by [MapLibre GL](https://maplibre.org/)
- 🌊 India-specific EEZ zone visualization (12NM & 24NM boundaries)
- 🚨 Site-header threat detection panel for real-time alerts
- 🎨 Modern UI built with [shadcn/ui](https://ui.shadcn.com/) and Tailwind-based styling
- 📦 Modular component architecture for maintainability
- ⚡ Built on Next.js with Turbopack for fast dev builds

## Tech Stack

- **Framework:** Next.js (App Router, Turbopack)
- **Language:** TypeScript
- **Mapping:** MapLibre GL, embla-carousel-react
- **UI Components:** shadcn/ui, @base-ui/react, lucide-react icons, cmdk
- **Styling:** class-variance-authority, clsx
- **Utilities:** date-fns

## Getting Started

### Prerequisites

- Node.js (LTS recommended)
- npm

### Installation

```bash
git clone https://github.com/Nishantranjan123/bifrost.git
cd bifrost/client
npm install
```

### Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the app.

### Build

```bash
npm run build
npm run start
```

### Other scripts

```bash
npm run lint        # Run ESLint
npm run format      # Format code with Prettier
npm run typecheck   # Run TypeScript type checking
```

## Project Structure

```
client/
├── lib/          # Shared utilities
├── public/       # Static assets, including EEZ boundary shapefiles
├── scripts/      # Build/helper scripts
└── ...
```

## Data Sources

This project uses world EEZ boundary shapefiles (12NM and 24NM) for maritime zone rendering. Large geospatial files are tracked accordingly — see [Git LFS](https://git-lfs.github.com/) if contributing new large data files.

## Contributors

- [Nishant Ranjan](https://github.com/Nishantranjan123)

## License

MIT License

Copyright (c) 2026 Nishant Ranjan,

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
