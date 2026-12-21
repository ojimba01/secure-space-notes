// Makes the narration audio for the HSP guide lessons (src/lib/training/hspGuide.ts).
//
// Uses Piper (pip install piper-tts) with the LibriTTS voice (CC BY 4.0,
// https://github.com/rhasspy/piper/releases/tag/v0.0.2, voice-en-us-libritts-high),
// on this computer, then ffmpeg to MP3. Each paragraph is read separately, with
// a short pause between paragraphs. Writes public/training/hsp-guide/slide-NN.mp3
// and src/lib/training/hspGuideTimings.ts (when each paragraph starts), which
// the lesson uses to mark the paragraph being read.
//
//   node scripts/training-audio/narrate.mjs <voice.onnx> [speaker]
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '../..');
const [model, speaker = '92'] = process.argv.slice(2);
if (!model) throw new Error('Give the Piper voice model (.onnx).');
const PAUSE = 0.9;
const { build } = await import(path.join(root, 'node_modules/esbuild/lib/main.js'));
const tmp = fs.mkdtempSync('/tmp/narrate-');
const bundle = path.join(tmp, 'guide.mjs');
await build({ entryPoints: [path.join(root, 'src/lib/training/hspGuide.ts')], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const { HSP_GUIDE_SLIDES } = await import(bundle);
fs.mkdirSync(path.join(root, 'public/training/hsp-guide'), { recursive: true });
const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
const silence = path.join(tmp, 'silence.wav');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `anullsrc=r=22050:cl=mono`, '-t', String(PAUSE), silence]);
const timings = {};
for (const s of HSP_GUIDE_SLIDES) {
  const parts = [];
  const starts = [];
  let at = 0;
  s.paragraphs.forEach((text, i) => {
    const wav = path.join(tmp, `p${i}.wav`);
    execFileSync('python3', ['-m', 'piper', '-m', model, '-s', speaker, '--sentence_silence', '0.3', '-f', wav], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
    if (i > 0) { parts.push(silence); at += PAUSE; }
    starts.push(Math.round(at * 10) / 10);
    parts.push(wav);
    at += dur(wav);
  });
  const list = path.join(tmp, 'list.txt');
  fs.writeFileSync(list, parts.map((f) => `file '${f}'`).join('\n'));
  const mp3 = path.join(root, 'public', s.audio);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-ac', '1', '-b:a', '64k', mp3]);
  timings[s.audio] = { starts, seconds: Math.round(dur(mp3) * 10) / 10 };
  console.log(path.basename(mp3), timings[s.audio]);
}
fs.writeFileSync(path.join(root, 'src/lib/training/hspGuideTimings.ts'),
  `// Made by scripts/training-audio/narrate.mjs: when each paragraph of each lesson's recording starts, in seconds.\nexport const HSP_GUIDE_TIMINGS: Record<string, { starts: number[]; seconds: number }> = ${JSON.stringify(timings, null, 2)};\n`);
fs.rmSync(path.join(root, 'public/training/hsp-guide/durations.json'), { force: true });
fs.rmSync(tmp, { recursive: true });
