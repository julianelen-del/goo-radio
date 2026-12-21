import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

const OUT_DIR = path.join(process.cwd(), "bumpers");
const TTS_MODEL = "gemini-2.5-flash-preview-tts";
const VOICE_NAME = process.env.GOO_VOICE || "Aoede";
const MAX_PER_RUN = 5;

const BUMPERS = [
  { fileName: "sep-general.mp3", script: "Gú Radio: sonidos para tapar pensamientos." },
  { fileName: "sep-goo-invita.mp3", script: "Gú, invita: te escuchamos." },
  { fileName: "sep-goo-ve.mp3", script: "Gú, ve: cine y series." },
  { fileName: "sep-goo-escucha.mp3", script: "Gú, escucha: música." },
  { fileName: "sep-goo-lee.mp3", script: "Gú, lee: libros y lecturas." },
  { fileName: "sep-goo-mira.mp3", script: "Gú, mira: artes visuales." },
  { fileName: "sep-goo-come.mp3", script: "Gú, come: cocina y sabores." },
  { fileName: "sep-goo-libre.mp3", script: "Estás escuchando Gú, libre." },
  { fileName: "sep-encerrados.mp3", script: "En Gú: Encerrados Afuera Radio." },
  { fileName: "sep-jackpot.mp3", script: "En Gú: Jackpot Cultural." }
];

function runFfmpeg(args) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
}

function getDuration(filePath) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath],
    { encoding: "utf-8" }
  ).trim();
  const val = Number.parseFloat(out);
  return Number.isFinite(val) ? val : 0;
}

function createSilenceWav(outPath, sec) {
  runFfmpeg(["-f", "lavfi", "-i", `anullsrc=r=44100:cl=stereo:d=${sec}`, "-c:a", "pcm_s16le", outPath]);
}

function createSfxInWav(outPath, tmpDir) {
  const rawHit = path.join(tmpDir, "sfx-in-hit.wav");
  runFfmpeg([
    "-f", "lavfi", "-i", "anoisesrc=d=0.18:c=pink:r=44100:a=0.45",
    "-f", "lavfi", "-i", "sine=frequency=82.41:duration=0.75",
    "-f", "lavfi", "-i", "sine=frequency=123.47:duration=0.75",
    "-f", "lavfi", "-i", "sine=frequency=164.81:duration=0.75",
    "-f", "lavfi", "-i", "sine=frequency=246.94:duration=0.75",
    "-filter_complex",
    "[0:a]highpass=f=800,lowpass=f=3200,afade=t=out:st=0.05:d=0.13[nz];" +
    "[1:a][2:a][3:a][4:a]amix=inputs=4:normalize=0,volume=3.6,alimiter=limit=0.65,lowpass=f=2200,aecho=0.8:0.7:85:0.25,afade=t=in:st=0:d=0.01,afade=t=out:st=0.35:d=0.4[ch];" +
    "[nz][ch]amix=inputs=2:duration=longest:normalize=0,volume=0.85",
    "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", rawHit
  ]);
  runFfmpeg(["-i", rawHit, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", outPath]);
}

function createSfxOutWav(outPath, tmpDir) {
  const rawOut = path.join(tmpDir, "sfx-out-raw.wav");
  runFfmpeg([
    "-f", "lavfi", "-i", "sine=frequency=82.41:duration=0.6",
    "-f", "lavfi", "-i", "sine=frequency=164.81:duration=0.6",
    "-f", "lavfi", "-i", "anoisesrc=d=0.14:c=pink:r=44100:a=0.4",
    "-filter_complex",
    "[0:a][1:a]amix=inputs=2:normalize=0,volume=3.4,alimiter=limit=0.6,lowpass=f=1800,afade=t=in:st=0:d=0.01,afade=t=out:st=0.2:d=0.4[ch];" +
    "[2:a]bandpass=f=1400:width_type=h:w=900,afade=t=out:st=0.03:d=0.11[nz];" +
    "[ch][nz]amix=inputs=2:duration=longest:normalize=0,volume=0.85",
    "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", rawOut
  ]);
  runFfmpeg(["-i", rawOut, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", outPath]);
}

function createAltRockBedWav(outPath, tmpDir) {
  const steps = [
    { bass: 82.41, ch1: 164.81, ch2: 246.94, snare: false },
    { bass: 82.41, ch1: 164.81, ch2: 246.94, snare: false },
    { bass: 82.41, ch1: 164.81, ch2: 246.94, snare: true },
    { bass: 98.00, ch1: 196.00, ch2: 293.66, snare: false },
    { bass: 110.00, ch1: 220.00, ch2: 329.63, snare: false },
    { bass: 110.00, ch1: 220.00, ch2: 329.63, snare: false },
    { bass: 130.81, ch1: 261.63, ch2: 392.00, snare: true },
    { bass: 123.47, ch1: 246.94, ch2: 369.99, snare: false }
  ];

  const stepWavs = [];
  steps.forEach((st, idx) => {
    const p = path.join(tmpDir, `alt-step-${idx}.wav`);
    const snareSrc = st.snare ? "anoisesrc=d=0.28:c=pink:r=44100:a=0.45" : "anullsrc=r=44100:cl=stereo:d=0.28";
    runFfmpeg([
      "-f", "lavfi", "-i", `sine=frequency=${st.bass}:duration=0.28`,
      "-f", "lavfi", "-i", `sine=frequency=${st.ch1}:duration=0.28`,
      "-f", "lavfi", "-i", `sine=frequency=${st.ch2}:duration=0.28`,
      "-f", "lavfi", "-i", snareSrc,
      "-filter_complex",
      "[0:a]volume=2.8,alimiter=limit=0.7,lowpass=f=450,afade=t=in:st=0:d=0.01,afade=t=out:st=0.14:d=0.14[b];" +
      "[1:a][2:a]amix=inputs=2:normalize=0,volume=2.4,alimiter=limit=0.5,lowpass=f=1700,afade=t=in:st=0:d=0.01,afade=t=out:st=0.12:d=0.16[g];" +
      "[3:a]highpass=f=900,lowpass=f=3200,afade=t=out:st=0.04:d=0.16,volume=0.55[sn];" +
      "[b][g][sn]amix=inputs=3:duration=longest:normalize=0",
      "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", p
    ]);
    stepWavs.push(p);
  });

  const listFile = path.join(tmpDir, "alt-list.txt");
  fs.writeFileSync(listFile, stepWavs.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));
  const rawLoop = path.join(tmpDir, "alt-raw.wav");
  runFfmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c:a", "pcm_s16le", rawLoop]);
  runFfmpeg([
    "-i", rawLoop,
    "-af", "aecho=0.8:0.6:130:0.22",
    "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
    outPath
  ]);
}

function mixBumper(voiceWav, bedWav, sfxInWav, sfxOutWav, outMp3, tmpDir, tag) {
  const lead = path.join(tmpDir, `lead-${tag}.wav`);
  const tail = path.join(tmpDir, `tail-${tag}.wav`);
  createSilenceWav(lead, 0.28);
  createSilenceWav(tail, 0.35);

  const padList = path.join(tmpDir, `pad-${tag}.txt`);
  fs.writeFileSync(padList, `file '${lead}'\nfile '${voiceWav}'\nfile '${tail}'`);
  const paddedVoice = path.join(tmpDir, `padded-${tag}.wav`);
  runFfmpeg(["-f", "concat", "-safe", "0", "-i", padList, "-c:a", "pcm_s16le", paddedVoice]);

  const totalDur = getDuration(paddedVoice).toFixed(2);
  const fadeOutStart = Math.max(0.2, Number(totalDur) - 0.5).toFixed(2);
  const voiceWithBed = path.join(tmpDir, `vbed-${tag}.wav`);

  runFfmpeg([
    "-i", paddedVoice,
    "-stream_loop", "-1", "-i", bedWav,
    "-filter_complex",
    `[0:a]asplit=2[v1][v2];[1:a]atrim=0:${totalDur},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.15,afade=t=out:st=${fadeOutStart}:d=0.45,volume=0.68[bg];[bg][v1]sidechaincompress=threshold=0.025:ratio=4.5:attack=60:release=380[ducked];[v2][ducked]amix=inputs=2:duration=first:normalize=0[out]`,
    "-map", "[out]", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", voiceWithBed
  ]);

  const finalList = path.join(tmpDir, `final-${tag}.txt`);
  fs.writeFileSync(finalList, `file '${sfxInWav}'\nfile '${voiceWithBed}'\nfile '${sfxOutWav}'`);
  runFfmpeg([
    "-f", "concat", "-safe", "0", "-i", finalList,
    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
    "-c:a", "libmp3lame", "-b:a", "128k",
    outMp3
  ]);
}

async function generateVoiceWithRetry(ai, script, retries = 2) {
  const prompt =
    `Lee en voz alta únicamente la siguiente frase corta en español rioplatense, con tono relajado, seco y con actitud indie de radio alternativa de los 90. ` +
    `MUY IMPORTANTE: pronuncia "Gú" exactamente como la sílaba española "gu" (igual que el inicio de "gusto" o "gusano"), terminando en una vocal "u" pura y limpia, SIN agregar ninguna letra "t", "d" ni sonido consonante al final (nunca digas "gut" ni "good"):\n\n${script}`;

  for (let attempt = 1; attempt <= retries; attempt++) {
    const response = await ai.models.generateContent({
      model: TTS_MODEL,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE_NAME } } }
      }
    });
    const b64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (b64) return b64;
    if (attempt < retries) {
      console.log("  Respuesta vacía de Gemini, reintentando en 8s...");
      await new Promise(r => setTimeout(r, 8000));
    }
  }
  return null;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const forceRaw = (process.env.FORCE_FILES || "").trim();
  const forceSet = new Set(forceRaw.split(",").map(s => s.trim()).filter(Boolean));

  const pending = BUMPERS.filter(b =>
    forceSet.has(b.fileName) || !fs.existsSync(path.join(OUT_DIR, b.fileName))
  );

  if (!pending.length) {
    console.log("✓ Todos los separadores de Goo ya están generados en bumpers/.");
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Falta GEMINI_API_KEY.");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "goo-bumpers-"));
  try {
    const sfxIn = path.join(tmpDir, "sfx-in.wav");
    const sfxOut = path.join(tmpDir, "sfx-out.wav");
    const bedWav = path.join(tmpDir, "bed-90s.wav");
    createSfxInWav(sfxIn, tmpDir);
    createSfxOutWav(sfxOut, tmpDir);
    createAltRockBedWav(bedWav, tmpDir);

    const ai = new GoogleGenAI({ apiKey });
    const batch = pending.slice(0, MAX_PER_RUN);
    console.log(`Generando ${batch.length} separador(es) de Goo...`);

    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      if (i > 0) {
        console.log("Esperando 22s para cuidar la cuota por minuto...");
        await new Promise(r => setTimeout(r, 22000));
      }

      console.log(`-> Generando ${item.fileName}...`);
      try {
        const b64 = await generateVoiceWithRetry(ai, item.script, 2);
        if (!b64) {
          console.warn(`⚠ No llegó audio para ${item.fileName}, se saltea.`);
          continue;
        }

        const pcmPath = path.join(tmpDir, `v-${i}.pcm`);
        fs.writeFileSync(pcmPath, Buffer.from(b64, "base64"));

        const voiceWav = path.join(tmpDir, `v-${i}.wav`);
        runFfmpeg([
          "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", pcmPath,
          "-af", "silenceremove=start_periods=1:start_duration=0:start_threshold=-65dB:detection=rms,areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=-65dB:detection=rms,areverse,loudnorm=I=-16:TP=-1.5:LRA=11",
          "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", voiceWav
        ]);

        mixBumper(voiceWav, bedWav, sfxIn, sfxOut, path.join(OUT_DIR, item.fileName), tmpDir, `b${i}`);
        console.log(`✓ Guardado: bumpers/${item.fileName}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota")) {
          console.warn("⚠ Cuota momentánea alcanzada. Se guardan los generados hasta acá.");
          break;
        }
        console.warn(`⚠ Error en ${item.fileName}: ${msg}`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});