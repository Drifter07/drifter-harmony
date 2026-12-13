# Drifter Harmony

[Open Drifter Harmony](https://drifter-harmony.vercel.app/) · [更新记录](CHANGELOG.md)

Record a melody, hear it arranged for six voices, and practice any part at your own pace. Drifter Harmony runs in a browser. It opens in English and remembers your choice of English or 简体中文.

## Try it

1. Press **Play** to hear *Summer Echoes*, a synthesized eight-bar example. Use **Record** or **Import** for your own vocal of up to 60 seconds.
2. Select **Bloom** for staggered entries, or **Close** for a tighter arrangement that starts with four voices. Press **H** in Bloom to compare two approaches to pitch slides.
3. Select the headphones on a part to hear it alone and see the pitch measured from its audio. Loop a phrase or open **Score** to rehearse.
4. Use **Export** to save audio, a project, or the individual stems before closing the tab. Video export depends on available browser codecs.

Audio processing happens on your device. An exported interactive HTML project includes the original recording. Treat project files, stems and exports as personal data. Avoid posting them in issues or pull requests.

## 简体中文

用右上角的 **中文** 切换语言。可以录制或导入 60 秒以内的清唱。「渐入合唱」让声部依次进入，「贴唱」从四轨开始。按 H 对比滑音，点耳机独听，选段循环练习。关闭页面前请导出保存。互动作品包含你的原始录音，请妥善保管。

## Development

Use Node.js 22 or newer. There are no runtime or build dependencies.

```sh
node --test
node build.cjs
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8080. Use localhost or HTTPS for microphone access. The build emits a single self-contained page in `dist/`. The local server is optional for playback.

- [Pitch detection](src/pitch.js), [arrangement](src/expressive.js), [voice rendering](src/voice.js) and [worker pipeline](src/engine.js).
- [Studio](src/studio.js), [timeline](src/timeline.js), [language switching](src/language.js) and [audio export](src/release.js).
- [Changes](CHANGELOG.md) and [contributing](CONTRIBUTING.md).
