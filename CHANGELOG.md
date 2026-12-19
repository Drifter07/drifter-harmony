# Changelog

## 0.2.0 · 2026-12-19

- Start new takes at the singer's original pitch. Optional pitch-synchronous tuning corrects a steady offset without reversing direction late in a held note. Existing projects retain their saved switch and mixer settings.
- Align the Bloom score to the start of the signal while keeping the entire recording. Protect quiet pickups and genuine octave changes, limit the effect of large scoops on held voices and stagger ornaments and answers on long cadences.
- Keep the pitch analysis for key changes. Show measured dry pitch when soloing the lead. When pitch tracking is uncertain, new takes start with Lead and Mid, with the other stems available in the mixer.

新录音和新导入默认保留主唱音高，按需开启轻修音。长音修正不再在后半段向反方向漂移，已保存作品沿用原开关和混音。渐入合唱按人声起点对齐编配，保留录音全长。保护弱起、弱尾和真实八度，减少大滑音拖偏和声、低音拥挤以及长句尾的转音与答句重叠。切调复用音高分析。独听主唱可看干声实测音高，检测不稳时新作品先播放主唱和中声部，其他轨仍可打开。


- Check for competing periods before accepting a temporary register change. Reject quiet background tones after a long pause. A slide must settle before it can suggest a borrowed chord.
- Place the three main backing voices note by note. Keep entrances out of the previous syllable, respect rests, and avoid large jumps in sung answers. New Bloom mixes have a closer midrange, less bass and less room. Existing saved mix settings are preserved.

修复倍频误读、停唱后的环境声误触发和声部抢入。渐入合唱按主旋律逐音安排三个基础声部，减少宽跳和滑音引发的意外换和弦。新建渐入合唱降低低声部和空间效果，突出中声部，保留已存作品的混音设置。

- Bloom now follows the audible lead through vibrato, glides and tuning changes. Voicings account for held chromatic notes, register and the size of each singer’s next step.
- Reduced octave errors on weak fundamentals and kept short consonants and clipped vowel endings intact. Reused a full-length audio buffer and optimized pitch tracking, synthesis and spectrum calculations.

渐入合唱会跟随实际播放的主唱，轻修音开关、协同滑音和换调共用同一套音高依据。编配减少持续撞音和声部大跳，改善弱基音、颤音、短辅音与截断尾音的处理。音频仍完全在本机生成。

### Studio changes · 2026-12-15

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
