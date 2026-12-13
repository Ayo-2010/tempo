# Tempo

A metronome and guided practice trainer built with the Web Audio API. Every click is synthesised in the browser, so there are no samples to download and the tempo stays accurate while the page is under load.

## Screenshots

### Homepage
![Homepage](./assets/screenshots/homepage.png)

### Mobile view
![Mobile view](./assets/screenshots/mobile.png)

## What is inside

- 40–240 BPM dial with drag control, step buttons and a tempo marking from Largo to Presto
- Tap tempo, accent control and a live beat indicator with bar and beat readouts
- Time signatures from 2/4 to 7/8, subdivisions of one, two and four, and wood, beep and rim click sounds
- Volume control and settings saved in localStorage
- Practice trainer with start and target tempo, step size, bar interval and session duration
- Warm up, Scale builder and Speed burst presets
- Live session readout, progress bar and automatic tempo steps when the target is reached
- Space starts or stops the click, and T taps tempo

## Running it

Open `index.html` in a browser. There is no build step and no dependencies to install. Audio starts after the first click because browsers require a user gesture.

## Files

```
index.html
styles.css
script.js
```

## Tech

Plain HTML, CSS, JavaScript and the Web Audio API.
