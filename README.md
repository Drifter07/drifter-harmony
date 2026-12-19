# Drifter Harmony

[Open Drifter Harmony](https://harmony.driftersound.com/) · [更新记录](CHANGELOG.md)

Record a melody, hear it arranged for six voices, and practice any part at your own pace. Drifter Harmony runs in a browser. It opens in English and remembers your choice of English or 简体中文.

## Try it

1. Press **Play** to hear *Summer Echoes*, a synthesized eight-bar example. Use **Record** or **Import** for your own vocal of up to 60 seconds.
2. Select **Bloom** for staggered entries, or **Close** for a tighter arrangement that starts with four voices. Press **H** in Bloom to compare two approaches to pitch slides.
3. Switch between **Vinyl** and **Ribbon** with **V**. Vinyl reads clockwise from the top. Each ring shows the relative level of one voice. Ribbon shows the arranged score over time, with gaps for rests. Hover to preview the time and note. Tap the graphic or use the progress slider to seek. Tap the record center to play or pause.
4. Select a voice name to mute or restore it. Tap its headphones to toggle solo. During playback you can also hold the headphones to audition a voice and release to restore your previous mix. Open **Mix & tracks** for the note timeline, measured pitch, tuning and mix reset.
5. Open **Loop selection** or **Score** to rehearse. **Space** toggles playback and **L** toggles looping.
6. Use **Export** to save audio, a project, or the individual stems before closing the tab. Video export depends on available browser codecs.

Use the expand icon or **F** for focus mode. Press **Esc** to return. In a wide window, the lines beside the record follow each voice’s last 0.9 seconds of audio. The player follows the system’s reduced motion setting.

New takes keep your original lead pitch. Turn on gentle tuning in **Mix & tracks** if desired. Solo a part to see the measured pitch of that dry track. If pitch tracking is uncertain, playback starts with Lead and Mid. You can enable the other voices individually.

Audio processing happens on your device. An exported interactive HTML project includes the original recording. Treat project files, stems and exports as personal data. Avoid posting them in issues or pull requests.

## 简体中文

点顶部的 **中文** 切换语言。播放《夏夜回声》，或录制、导入 60 秒以内的清唱。「渐入合唱」让声部依次进入，「贴唱」从四轨开始。按 **H** 对比滑音。

按 **V** 切换「唱片」和「光带」。唱片从十二点方向顺时针读，每一环表示同一声部的相对强弱。光带从左到右显示编配音符，休止处留空。悬停预览时间与音名，点图形或拖动进度条定位。点唱片中心即可播放或暂停。

点右上角的展开图标或按 **F** 进入专注模式，按 **Esc** 返回。宽屏下，唱片两侧的线条会跟随各声部最近 0.9 秒的音量起伏。开启系统的「减少动态效果」后，播放器会停用装饰性动画。

点声部名静音或恢复，点耳机独听，再点一次回到原来的组合。播放时也可按住耳机临时试听，松开还原。展开「混音与轨道」查看音符时间轴和实测音高，用方向键切换音符，按回车试听。按 **空格** 播放或暂停，按 **L** 开关循环，用「循环选段」或「查看乐谱」练习。

新录音和新导入默认保留主唱音高。可在「混音与轨道」开启轻修音，独听任一轨查看其干声实测音高。检测不稳时先播放主唱和中声部，其余声部可逐一打开。

关闭页面前请导出保存。互动作品包含你的原始录音，请妥善保管。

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
