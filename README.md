# MelbPark Live

**MelbPark Live** is a real-time web application for tracking on-street parking bay availability across Melbourne's CBD, powered by the City of Melbourne Open Data sensor network.

## Features

- **Live Parking Map:** Interactive Leaflet map centered on Melbourne CBD (`-37.8136, 144.9631`) using HTML5 Canvas rendering (`preferCanvas: true`) to smoothly display thousands of parking sensors.
- **Multiple Map Themes:** Switch between 5 free tile layers with no API key required:
  - Dark Theme (Esri World Dark Gray Base — default)
  - Light Theme (Esri World Light Gray Base)
  - Street Topo (Esri World Topo Map)
  - Satellite (Esri World Imagery)
  - Standard (OpenStreetMap)
- **Real-Time Statistics:** Live summary cards tracking **Total Bays**, **Available**, **Occupied**, and overall **Vacancy Rate**.
- **Search & Filtering:** Filter bays by status (`All`, `Available`, `Occupied`) and search instantaneously by **Kerbside ID** or **Zone** number.
- **Parking Bay Directory & Detail Drawer:** Browse bays in the sidebar directory (capped at 100 rendered items for smooth DOM performance) and click any bay or map marker to inspect its status duration, last sync timestamp, exact coordinates, and a direct **Navigate in Google Maps** link.
- **Auto-Refresh Sync:** Automatically polls for updated sensor records every 60 seconds (toggleable), with manual refresh and live sync status indicators.
- **Responsive Layout:** Dark-themed UI with a collapsible sidebar drawer for mobile and smaller screens.

## Tech Stack

- **Frontend:** Vanilla HTML5, CSS3 (custom CSS variables, responsive layout), and JavaScript (ES6+)
- **Mapping:** [Leaflet](https://leafletjs.com/) (`v1.9.4`)
- **Icons & Typography:** [Font Awesome](https://fontawesome.com/) (`v6.4.0`) and [Google Fonts — Outfit](https://fonts.google.com/specimen/Outfit)
- **Data Source:** [City of Melbourne Open Data — On-street Parking Bay Sensors API v2.1](https://data.melbourne.vic.gov.au/explore/dataset/on-street-parking-bay-sensors/)

## Project Structure

```text
MelbPark/
├── index.html   # App layout, sidebar dashboard, map container, and detail drawer
├── app.js       # API pagination/sync, Leaflet map rendering, search, filters, and UI logic
├── style.css    # Dark-mode styling, glassmorphism cards, and responsive breakpoints
└── README.md    # Project documentation
```

## Getting Started

Because MelbPark Live is a zero-build static web application with no backend or API keys required, you can run it locally in seconds.

### 1. Clone the repository

```bash
git clone https://github.com/Alwingeorge854/MelbPark.git
cd MelbPark
```

### 2. Run locally

Open `index.html` directly in your browser, or serve the folder with any local static server (recommended):

```bash
# Using Python
python -m http.server 8000

# Or using Node.js (npx)
npx serve .
```

Then visit `http://localhost:8000` (or the port shown in your terminal).

## How Data Sync Works

1. On load (and every 60 seconds when auto-refresh is enabled), the app queries the City of Melbourne Open Data v2.1 endpoint (`on-street-parking-bay-sensors/records`) with `limit=100`.
2. Using the returned `total_count`, any remaining pages are fetched concurrently via `Promise.all`, with per-page error handling so a single failed page does not break the map.
3. Records with valid coordinates are normalized and rendered as color-coded circle markers (green for `Unoccupied`, red for `Present`).
