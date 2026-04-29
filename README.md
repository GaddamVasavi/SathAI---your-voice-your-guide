# SathAI — Your Voice, Your Guide, Your Companion

Voice-first AI companion for blind and visually impaired users.

## Setup (2 steps)

### 1. Install & configure
```bash
npm install
cp .env.example .env
# Open .env and add your Anthropic API key
```

### 2. Run
```bash
npm start
```
Open your browser at **http://localhost:3000**

---

## File Structure
```
sathai/
├── server.js          ← Backend (Express API)
├── package.json
├── .env.example       ← Copy to .env and add API key
└── public/
    ├── index.html     ← Frontend UI
    ├── styles.css     ← Styles
    └── app.js         ← Frontend logic (TTS, STT, camera, API)
```

## Features
- 🎤 Voice input (tap mic or press Space)
- 🔊 Auto text-to-speech for all responses
- 🌐 6 languages (English, Hindi, Telugu, Tamil, Spanish, French)
- 📚 Teaching mode with chapter-wise lessons
- 📝 Quiz mode with answer evaluation
- 📷 Camera object detection + document reading
- 🚨 Emergency mode with emergency numbers
- 🧠 Personal memory (name, level, weak areas, last topic)
- ⚙️ Settings: auto-speak, level, voice speed

## Browser
Use **Chrome** or **Edge** for full voice support.
