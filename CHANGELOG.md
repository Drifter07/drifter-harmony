# Changelog

## Unreleased · 2026-12-19

- Bloom now follows the audible lead through vibrato, glides and tuning changes. Voicings account for held chromatic notes, register and the size of each singer’s next step.
- Reduced octave errors on weak fundamentals and kept short consonants and clipped vowel endings intact. Reused a full-length audio buffer and optimized pitch tracking, synthesis and spectrum calculations.

渐入合唱会跟随实际播放的主唱，轻修音开关、协同滑音和换调共用同一套音高依据。编配减少持续撞音和声部大跳，改善弱基音、颤音、短辅音与截断尾音的处理。音频仍完全在本机生成。

## Unreleased · 2026-12-15

- Added audio-driven record highlights and flowing pitch ribbons, voice previews on hover, hold-to-audition, focus mode and reduced motion support.
- The score and note timeline follow the active note. Keyboard users can now move between notes before playing one.
- Applied the Drifter Design System 0.3 typography, dark palette and voice colors to Harmony. Vinyl opens first. Switch to Ribbon without interrupting playback, changing the loop or losing the current mix.
- Kept the note timeline and pitch tools under **Mix & tracks**. Both views support seeking, keyboard navigation, touch and English or Simplified Chinese labels.
- Fixed solo restoration after a manual mute, kept the playhead at the end on completion, and added a retry action after an import fails.

采用 Drifter 设计规范 0.3 的字体、深色界面与声部配色。默认打开「唱片」，切换「光带」时保留播放位置、循环和混音。「混音与轨道」可展开音符时间轴和音高工具。修复独听期间静音覆盖原组合、自然播完进度归零的问题，导入失败后可重新选择文件。

唱片与光带随各声部的声音变化，支持悬停预览、按住试听和专注模式。乐谱与音符时间轴同步显示音符进度，支持键盘选音试听和系统减少动态效果设置。

## 0.1.0 · 2026-12-13

- First public build of Drifter Harmony with English as the default and live switching to Simplified Chinese.
- Six-track vocal arrangement, solo pitch curves, loop practice, local recording and export.
- Includes Bloom, Close and linked glides. The public demo uses a generated vowel.
