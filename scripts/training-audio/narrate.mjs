// Makes the narration audio for the HSP guide slides (src/lib/training/hspGuide.ts).
//
// Uses Piper (pip install piper-tts) with the LibriTTS voice (CC BY 4.0,
// https://github.com/rhasspy/piper/releases/tag/v0.0.2, voice-en-us-libritts-high),
// then ffmpeg to MP3. Writes public/training/hsp-guide/slide-NN.mp3 and
// durations.json, whose seconds go into the seed's answer keys.
//
//   node scripts/training-audio/narrate.mjs <voice.onnx> [speaker]
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '../..');
const [model, speaker = '92'] = process.argv.slice(2);
if (!model) throw new Error('Give the Piper voice model (.onnx).');
const { build } = await import(path.join(root, 'node_modules/esbuild/lib/main.js'));
const tmp = fs.mkdtempSync('/tmp/narrate-');
const bundle = path.join(tmp, 'guide.mjs');
await build({ entryPoints: [path.join(root, 'src/lib/training/hspGuide.ts')], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const { HSP_GUIDE_SLIDES } = await import(bundle);
const out = path.join(root, 'public/training/hsp-guide');
fs.mkdirSync(out, { recursive: true });
const durations = {};
for (const s of HSP_GUIDE_SLIDES) {
  const wav = path.join(tmp, 'slide.wav');
  execFileSync('python3', ['-m', 'piper', '-m', model, '-s', speaker, '--sentence_silence', '0.35', '-f', wav], { input: s.narration, stdio: ['pipe', 'ignore', 'ignore'] });
  const mp3 = path.join(root, 'public', s.audio);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-b:a', '64k', mp3]);
  const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]).toString().trim());
  durations[path.basename(mp3)] = Math.round(secs * 10) / 10;
  console.log(path.basename(mp3), durations[path.basename(mp3)]);
}
fs.writeFileSync(path.join(out, 'durations.json'), JSON.stringify(durations, null, 2) + '\n');
fs.rmSync(tmp, { recursive: true });
