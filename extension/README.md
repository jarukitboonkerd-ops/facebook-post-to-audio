# Listen Later Capture Extension

Local Chrome extension prototype for saving visible Facebook post text into a listen-later queue.

## How to try it

1. Open Chrome and go to `chrome://extensions`.
2. Turn on Developer mode.
3. Click Load unpacked.
4. Select this folder: `extension`.
5. Open a Facebook post.
6. Click the Listen Later Capture extension.
7. Click `ดึงโพสต์หน้านี้`.
8. Click `เปิด Player` to listen.

If capture misses the post, click into the full post page or select the text on the page before pressing capture again.

## AI audio

To use `gpt-4o-mini-tts`, start the local TTS server from the project root:

```bash
node tts-server.mjs
```

Put your API key in a local `.env` file first:

```bash
OPENAI_API_KEY=your_api_key_here
```

Then reload the extension in `chrome://extensions`, open the Player, and click `Generate AI Audio`.
Use `Generate Podcast Audio` when you want the post rewritten into a smoother narration first.

Generated MP3 files are cached in `audio-cache`.
