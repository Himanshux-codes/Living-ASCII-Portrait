# Living ASCII Portrait

[🌐 **View Live Demo**](https://himanshux-codes.github.io/Living-ASCII-Portrait/)

**Turning photographs into living art, one character at a time.**

**Turning photographs into living art, one character at a time.**

Living ASCII Portrait is a small creative coding experiment that transforms ordinary photographs into detailed ASCII portraits. Instead of displaying an image using pixels, it reconstructs the portrait using text characters, brightness levels, and visual patterns.

The idea was to explore how far a simple combination of JavaScript, Canvas, and animation techniques could go in recreating human portraits.

## Preview

A portrait gradually emerges from a dark screen, starting with a small cluster of glowing characters before expanding into a detailed ASCII representation.

## Features

- **Image to ASCII Conversion** – Transform uploaded photographs into character-based portraits.
- **Cinematic Reveal** – Watch scattered characters gradually come together to form a face.
- **Live Animation** – Subtle movement, flickering, and organic distortion bring the portrait to life.
- **Interactive Mouse Effects** – Characters respond to cursor movement.
- **Smooth Camera Zoom** – Zoom into the portrait with animated camera movement.
- **Image Upload** – Upload your own JPG, PNG, or WEBP photographs.
- **Fullscreen Mode** – Experience the portrait without interface distractions.
- **Replay & Reset** – Replay the animation or return to the original portrait.

## Built With

- HTML5
- CSS3
- JavaScript (Vanilla JS)
- HTML5 Canvas API
- requestAnimationFrame

## How It Works

The application analyses the brightness and contrast of an image and maps different intensity levels to ASCII characters.

Darker areas use denser characters, while brighter areas use lighter characters. This creates the visual structure of the original photograph.

The rendering engine also uses:

- Rec.709 luminance calculations
- Glyph density calibration
- Sobel edge detection
- Image downsampling
- High-DPI character rendering
- Real-time animation and visual effects

## Getting Started

You can run the project locally without installing any additional dependencies.

### 1. Clone the repository

```bash
git clone https://github.com/Himanshux-codes/Living-ASCII-Portrait.git
```

### 2. Open the project folder

```bash
cd Living-ASCII-Portrait
```

### 3. Start a local server

```bash
python -m http.server 5500
```

### 4. Open in your browser

Visit:

http://localhost:5500

That's it. The application should now be running locally.

## Controls

| Key / Control | Action |
|---|---|
| R | Replay animation |
| Z | Toggle zoom |
| F | Toggle fullscreen |
| Mouse Wheel | Adjust zoom |
| Upload | Choose a new photograph |
| Reset | Restore default portrait |

## Project Structure

```text
Living-ASCII-Portrait/
│
├── index.html
├── styles.css
├── ascii-engine.js
├── app.js
├── default-portrait.js
└── assets/
```

## What's Next?

There is still room to experiment with this project. Some ideas for future improvements include:

- More detailed character mapping.
- Additional animation styles.
- Better facial detail preservation.
- Custom ASCII character sets.
- More interactive visual effects.
- Improved rendering performance for high-resolution images.

## Why I Built This

I wanted to experiment with something different from the usual web development projects.

The idea of recreating a human face using nothing but text characters seemed interesting, especially when combined with animation and interaction.

This project gave me an opportunity to explore Canvas rendering, image processing, animation loops, and creative JavaScript.

More experiments and improvements coming soon.

---

**Created by Himanshu Maurya**

GitHub: [@Himanshux-codes](https://github.com/Himanshux-codes)

If you find this project interesting, feel free to explore the code, try it out, or share your thoughts!
