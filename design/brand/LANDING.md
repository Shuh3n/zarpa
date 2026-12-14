# Zarpa — Landing page brief

Everything a separate landing-page repository needs: what the product is, its brand, its colors, type, motion and copy. It is self-contained, so copy this file and `logo-mark.svg` into the new repository.

- App repository: https://github.com/Shuh3n/zarpa
- Downloads: https://github.com/Shuh3n/zarpa/releases/latest
- License: MIT

---

## 1. Product in one line

**EN:** Send files between your PC, iPhone and Android phones over a cable or your local network. No cloud, no account, no size limit.
**ES:** Envía archivos entre tu PC, iPhone y Android por cable o por tu red local. Sin nube, sin cuentas, sin límite de tamaño.

### What it does (only real, shipped features)

| Feature             | EN                                                                                                             | ES                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Phone → PC          | Open a page on the phone (scan a QR code) and send photos, videos or whole folders to the PC.                  | Abre una página en el celular (escanea un QR) y envía fotos, videos o carpetas completas al PC.                                     |
| PC → phone          | The PC offers files, and the phone downloads them from the same page.                                          | El PC ofrece archivos y el celular los descarga desde la misma página.                                                              |
| PC ↔ PC             | Other PCs with Zarpa show up on their own. Pick one and send.                                                  | Los otros PCs con Zarpa aparecen solos. Elige uno y envía.                                                                          |
| Phone ↔ phone       | One phone sends to another through the PC.                                                                     | Un celular le envía a otro a través del PC.                                                                                         |
| Resume              | If the cable or Wi-Fi drops, the transfer continues where it stopped. Tested with 5 GB.                        | Si se cae el cable o el Wi-Fi, la transferencia sigue donde quedó. Probado con 5 GB.                                                |
| Private by design   | Files never leave your network. Devices pair with a 6-digit PIN, and the PC can ask before accepting anything. | Los archivos nunca salen de tu red. Los dispositivos se vinculan con un PIN de 6 dígitos, y el PC puede preguntar antes de aceptar. |
| No app on the phone | The phone only needs its browser.                                                                              | El celular solo necesita su navegador.                                                                                              |
| Bilingual           | English and Spanish.                                                                                           | Español e inglés.                                                                                                                   |
| Windows app         | Installer or portable `.exe`, with automatic updates.                                                          | Instalador o `.exe` portable, con actualizaciones automáticas.                                                                      |

**Do not claim:** end-to-end encryption (traffic is plain HTTP on the LAN), macOS or Linux builds, a native mobile app, or cloud sync.

### How it works (3 steps)

1. **Open Zarpa on your PC.** It shows a QR code and a PIN. / **Abre Zarpa en tu PC.** Muestra un QR y un PIN.
2. **Scan the QR with your phone** and type the PIN once. / **Escanea el QR con tu celular** y escribe el PIN una vez.
3. **Send.** Files go straight to the PC's folder, and back. / **Envía.** Los archivos van directo a la carpeta del PC, y de vuelta.

---

## 2. Name

**Zarpa** (Spanish) comes from _zarpar_, a ship leaving port with its cargo. A _zarpa_ is also a claw that grabs. Your files grab, leave and arrive.

- Always written **Zarpa**, with a capital Z. Never ZARPA in running text, never "Zarpa App".
- The wordmark is uppercase **ZARPA** in Space Grotesk 700 (see Type).

## 3. Logo

`logo-mark.svg` is a heavy, tapered folder with a transfer arrow cut through it, on a carbon tile.

- Folder = files. Arrow cut-out = transfer. Cyan top edge = the signal (network or cable link).
- It is built to read at 16 px: two flat shapes and one cut-out, with no thin lines.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="front" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FF7A3D"/>
      <stop offset="1" stop-color="#F0440C"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="#0B0D12"/>
  <path d="M96 152a32 32 0 0 1 32-32h88a24 24 0 0 1 19 9l25 31h124a32 32 0 0 1 32 32v24H96z" fill="#9A3412"/>
  <path d="M84 204h344l-18 180a32 32 0 0 1-32 28H134a32 32 0 0 1-32-28z" fill="url(#front)"/>
  <rect x="84" y="204" width="344" height="8" fill="#22D3EE"/>
  <path d="M206 360l94-94" stroke="#0B0D12" stroke-width="38" stroke-linecap="square"/>
  <path d="M244 240h84v84z" fill="#0B0D12"/>
</svg>
```

Usage:

- Clear space around the mark: at least 25% of its width.
- Minimum size: 24 px on screen. The favicon uses the same SVG.
- Lockup: mark on the left, wordmark **ZARPA** on the right. The wordmark is as tall as the folder front, and the gap between them is half the mark's width.
- Don't recolor the mark, rotate it, add shadows or outlines, place it on orange, or stretch it. On light backgrounds keep the carbon tile, which makes it its own background.

## 4. Color

Dark first. The landing page uses the same tokens as the app.

| Token               | Hex                  | Use                                           |
| ------------------- | -------------------- | --------------------------------------------- |
| `--c-bg`            | `#0B0D12`            | Page background (Carbon)                      |
| `--c-surface`       | `#12151C`            | Cards, panels, sections                       |
| `--c-surface-2`     | `#1A1F29`            | Hover, raised elements                        |
| `--c-border`        | `#262C38`            | Dividers, outlines, scrollbar thumb           |
| `--c-text`          | `#E8ECF3`            | Primary text                                  |
| `--c-muted`         | `#8A93A6`            | Secondary text, captions                      |
| `--c-primary`       | `#FF5A1F`            | Brand and main actions (Rust orange)          |
| `--c-primary-hover` | `#FF7A3D`            | Hover of primary                              |
| `--c-on-primary`    | `#0B0D12`            | Text on orange                                |
| `--c-signal`        | `#22D3EE`            | Network, progress, links, "in motion"         |
| `--c-success`       | `#34D399`            | Done                                          |
| `--c-warning`       | `#FBBF24`            | Retrying, paused                              |
| `--c-danger`        | `#F43F5E`            | Errors                                        |
| Logo shades         | `#F0440C`, `#9A3412` | Logo gradient end and folder back. Logo only. |

Rules:

- **Orange is for action, cyan is for data in motion.** Never swap them. The download button is orange; progress bars, connection lines and links are cyan.
- **Text on orange buttons is dark** (`--c-on-primary`), at about 6:1 contrast. White on orange is about 3:1 and fails WCAG AA.
- **60 / 30 / 10.** Carbon surfaces make up 60%, text and borders 30%, and accents 10%. Orange appears rarely, so it stays loud.
- Glow is allowed on the main CTA only: `box-shadow: 0 8px 24px -8px rgb(255 90 31 / 0.55)`.

## 5. Type

| Role                        | Font                  | Notes                                                                                   |
| --------------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| Display, wordmark, H1–H2    | **Space Grotesk** 700 | Uppercase for the wordmark and short headings, with tight tracking (`-0.02em`)          |
| UI and body                 | **Inter** (variable)  | 400 for body, 600 for labels. `font-variant-numeric: tabular-nums` for sizes and speeds |
| Mono (addresses, PIN, code) | **JetBrains Mono**    | For `192.168.1.5:8000`, `716 349` and code samples                                      |

All three are free (Google Fonts / Fontsource). Suggested scale: 64 / 40 / 28 / 20 / 16 / 14 px, line height 1.1 for display and 1.6 for body.

## 6. Tokens to paste

```css
:root {
  /* Color */
  --c-bg: #0b0d12;
  --c-surface: #12151c;
  --c-surface-2: #1a1f29;
  --c-border: #262c38;
  --c-text: #e8ecf3;
  --c-muted: #8a93a6;
  --c-primary: #ff5a1f;
  --c-primary-hover: #ff7a3d;
  --c-on-primary: #0b0d12;
  --c-signal: #22d3ee;
  --c-success: #34d399;
  --c-warning: #fbbf24;
  --c-danger: #f43f5e;
  --c-overlay: rgb(5 6 9 / 0.72);

  /* Motion */
  --dur-fast: 150ms;
  --dur-base: 220ms;
  --dur-slow: 320ms;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);

  /* Depth and shape */
  --shadow-pop: 0 24px 64px -16px rgb(0 0 0 / 0.6);
  --shadow-glow: 0 8px 24px -8px rgb(255 90 31 / 0.55);
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 20px;

  /* Type */
  --font-ui: "Inter Variable", "Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
  --font-display: "Space Grotesk Variable", "Space Grotesk", var(--font-ui);
  --font-mono: "JetBrains Mono Variable", "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --dur-fast: 0ms;
    --dur-base: 0ms;
    --dur-slow: 0ms;
  }
}
```

## 7. Motion and UI rules

These are the app's own rules. The landing page should follow them so the two feel like one product.

| Rule                                | How                                                                                                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Styled scrollbar, never the default | 8 px, fully rounded `--c-border` thumb on a transparent track; the thumb turns `--c-primary` on hover over `--dur-fast` (Firefox: `scrollbar-width: thin`) |
| Modals animate in and out           | Fade the overlay; scale the panel from 0.96 to 1 and slide it up 8 px with `--dur-base` and `--ease-out`                                                   |
| Cards expand and collapse smoothly  | Animate height and opacity with `--dur-slow` and `--ease-in-out`; never jump                                                                               |
| Animated hovers                     | Buttons lift 1 px and change color over `--dur-fast`; links underline in `--c-signal`                                                                      |
| Page and section changes animate    | Sections fade and slide up 12 px as they enter the viewport, at most once each                                                                             |
| Reduced motion                      | Everything respects `prefers-reduced-motion` through the tokens above                                                                                      |

Motion is quick and purposeful: nothing loops forever except a subtle "signal" pulse on the hero's connection line.

## 8. Voice

- **Direct, warm, concrete.** Say what happens to the user's files. Avoid tech buzzwords.
- Short sentences. Numbers instead of adjectives ("5 GB, resumed after unplugging", not "blazing fast").
- Spanish is neutral and professional (tú), with no regionalisms.
- Headline examples:
  - EN: "Your files, from phone to PC. No cloud in between." / ES: "Tus archivos, del celular al PC. Sin nube de por medio."
  - EN: "Pull the cable. It picks up where it stopped." / ES: "Desconecta el cable. Sigue donde quedó."
  - EN: "Your network, your files." / ES: "Tu red, tus archivos."

## 9. Suggested page structure

1. **Hero:**
   - the logo lockup;
   - the headline and a one-line subhead;
   - an orange **Download for Windows** button that links to `/releases/latest`;
   - a secondary "View on GitHub" link;
   - beside them, an app screenshot or an animated illustration: phone → cyan signal line → PC.
2. **How it works:** the 3 steps, each with an icon.
3. **Features:** a grid of 6 cards from section 1: phone→PC, PC→phone, PC↔PC, phone↔phone, resume and privacy.
4. **Privacy:** "Nothing leaves your network". PIN pairing, ask before receiving, open source.
5. **Download:**
   - installer vs portable, with requirements: Windows 10/11 64-bit (WebView2 is included in Windows);
   - a note that Windows SmartScreen may warn, because the app is not code-signed yet.
6. **FAQ:**
   - Does it need internet? (No, only a shared network or cable.)
   - iPhone? (Yes, from Safari.)
   - Size limit? (Only your disk.)
   - Mac? (Not yet.)
7. **Footer:** GitHub, MIT license, language switch EN / ES.

## 10. Assets to export from the app repo

- `design/brand/logo-mark.svg`: the mark, also usable as the favicon.
- `apps/desktop/src-tauri/icons/icon.png` (512 px) and `128x128@2x.png`: raster mark for Open Graph and the apple-touch-icon.
- Screenshots: capture the Receive, Send and Settings screens from the running app at 1280×800, on the dark background.

## 11. SEO and meta (starting point)

```html
<title>Zarpa — Send files between PC and phone, no cloud</title>
<meta
  name="description"
  content="Send files between your PC, iPhone and Android over a cable or your local network. Resumable, private, free and open source."
/>
<meta name="theme-color" content="#0B0D12" />
<meta property="og:title" content="Zarpa" />
<meta property="og:description" content="Your files, from phone to PC. No cloud in between." />
<link rel="icon" href="/logo-mark.svg" type="image/svg+xml" />
```

Spanish version: `<html lang="es">` with the ES strings above, plus `hreflang` links between the two.

## 12. Accessibility checklist

- Body text contrast at or above 4.5:1. `--c-text` and `--c-muted` on `--c-bg` already pass.
- Dark text on every orange button.
- Visible focus ring: 2 px `--c-signal`, with a 2 px offset.
- All motion respects reduced motion. No information is conveyed by color alone.
