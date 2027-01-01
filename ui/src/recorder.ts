import type { Sound } from './spectrum';
import { encodeWav, SAMPLE_RATE, toMono } from './wav';

export interface Recording {
  /** The loudest sound in the last moment, from 0 to 1. */
  level: () => number;
  /** The last moment of sound, for the spectrum. */
  sound: () => Sound;
  /** Stops the microphone and returns what was said as WAV. */
  finish: () => Promise<Blob>;
  cancel: () => void;
}

export async function startRecording(maxSeconds: number): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser only allows the microphone on localhost or HTTPS.');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError') {
      throw new Error('The microphone is blocked. Allow it in the address bar, then try again.');
    }
    if (name === 'NotFoundError') {
      throw new Error('No microphone found. Connect one, then try again.');
    }
    throw new Error('The microphone could not start. Close other apps using it, then try again.');
  }

  const meter = new AudioContext();
  const analyser = new AnalyserNode(meter, { fftSize: 8192 });
  meter.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  const release = () => {
    meter.close().catch(() => {});
    for (const track of stream.getTracks()) track.stop();
  };
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();

  return {
    level() {
      analyser.getFloatTimeDomainData(samples);
      return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    },
    sound() {
      analyser.getFloatTimeDomainData(samples);
      return { samples, rate: meter.sampleRate };
    },
    async finish() {
      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;
      release();
      try {
        // Decoding in a 16 kHz context also resamples to 16 kHz.
        const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
        const audio = await context.decodeAudioData(await new Blob(chunks).arrayBuffer());
        const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
          audio.getChannelData(i),
        );
        return encodeWav(toMono(channels, maxSeconds));
      } catch {
        throw new Error('That was too short. Tap, speak, then tap again.');
      }
    },
    cancel() {
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    },
  };
}
