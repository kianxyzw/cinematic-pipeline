/**
 * Audio Models
 * TTS generation and transcription for narration/subtitles
 */

import { fal } from '@fal-ai/client';

// Configure fal client
if (process.env.FAL_KEY) {
  fal.config({ credentials: process.env.FAL_KEY });
}

// ============================================================================
// TYPES
// ============================================================================

export interface TTSOptions {
  voiceId?: string;
  speed?: number;      // 0.5-2.0, default 1.0
  pitch?: number;      // -12 to 12, default 0
  volume?: number;     // 0-1, default 1
}

export interface TTSResult {
  success: boolean;
  audioUrl?: string;
  durationSeconds?: number;
  error?: string;
}

export interface TranscriptionWord {
  word: string;
  start: number;   // seconds
  end: number;     // seconds
}

export interface TranscriptionResult {
  success: boolean;
  text?: string;
  words?: TranscriptionWord[];
  error?: string;
}

export interface AudioResult {
  tts: TTSResult;
  transcription: TranscriptionResult;
  audioPath?: string;  // Local path after download
}

// ============================================================================
// VOICE PRESETS
// ============================================================================

export const VOICE_PRESETS = {
  // MiniMax voices
  'narrator-male': { voiceId: 'Narrator_Male', speed: 0.95, pitch: 0 },
  'narrator-female': { voiceId: 'Wise_Woman', speed: 0.9, pitch: -2 },
  'dramatic': { voiceId: 'Wise_Woman', speed: 0.85, pitch: -3 },
  'energetic': { voiceId: 'Narrator_Male', speed: 1.1, pitch: 2 },
  'calm': { voiceId: 'Wise_Woman', speed: 0.8, pitch: -1 },
} as const;

export type VoicePreset = keyof typeof VOICE_PRESETS;

// ============================================================================
// TTS PROVIDER
// ============================================================================

export interface TTSProvider {
  generate(text: string, options?: TTSOptions): Promise<TTSResult>;
}

/**
 * MiniMax TTS via fal.ai
 */
export class MiniMaxTTSProvider implements TTSProvider {
  private defaultOptions: TTSOptions;

  constructor(defaultOptions: TTSOptions = {}) {
    this.defaultOptions = {
      voiceId: 'Wise_Woman',
      speed: 0.9,
      pitch: 0,
      volume: 1,
      ...defaultOptions,
    };
  }

  async generate(text: string, options?: TTSOptions): Promise<TTSResult> {
    const opts = { ...this.defaultOptions, ...options };

    try {
      console.log(`🎤 Generating TTS (${text.length} chars)...`);

      const result = await fal.subscribe('fal-ai/minimax/speech-2.6-turbo', {
        input: {
          prompt: text,  // MiniMax uses 'prompt' not 'text'
          voice_setting: {
            voice_id: opts.voiceId,
            speed: opts.speed,
            vol: opts.volume,
            pitch: opts.pitch,
          },
          output_format: 'url',
        },
      });

      const data = result.data as {
        audio: { url: string };
        duration_ms: number;
      };

      console.log(`✅ TTS generated: ${(data.duration_ms / 1000).toFixed(1)}s`);

      return {
        success: true,
        audioUrl: data.audio.url,
        durationSeconds: data.duration_ms / 1000,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`❌ TTS failed: ${msg}`);
      return { success: false, error: msg };
    }
  }
}

// ============================================================================
// TRANSCRIPTION PROVIDER
// ============================================================================

export interface TranscriptionProvider {
  transcribe(audioUrl: string): Promise<TranscriptionResult>;
}

/**
 * Whisper transcription via fal.ai
 */
export class WhisperProvider implements TranscriptionProvider {
  async transcribe(audioUrl: string): Promise<TranscriptionResult> {
    try {
      console.log(`📝 Transcribing audio...`);

      const result = await fal.subscribe('fal-ai/whisper', {
        input: {
          audio_url: audioUrl,
          task: 'transcribe',
          language: 'en',
          chunk_level: 'word',
        },
      });

      const data = result.data as {
        text: string;
        chunks?: Array<{
          text?: string;
          timestamp?: number[];
        }>;
      };

      const words: TranscriptionWord[] = (data.chunks || []).map((chunk) => ({
        word: (chunk.text || '').trim(),
        start: chunk.timestamp?.[0] ?? 0,
        end: chunk.timestamp?.[1] ?? 0,
      }));

      console.log(`✅ Transcribed: ${words.length} words`);

      return {
        success: true,
        text: data.text,
        words,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`❌ Transcription failed: ${msg}`);
      return { success: false, error: msg };
    }
  }
}

// ============================================================================
// AUDIO AGENT
// ============================================================================

export interface AudioAgentConfig {
  ttsProvider?: TTSProvider;
  transcriptionProvider?: TranscriptionProvider;
  voicePreset?: VoicePreset;
  customVoiceOptions?: TTSOptions;
}

/**
 * AudioAgent - handles TTS generation and transcription
 */
export class AudioAgent {
  private tts: TTSProvider;
  private transcription: TranscriptionProvider;
  private voiceOptions: TTSOptions;

  constructor(config: AudioAgentConfig = {}) {
    // Resolve voice options
    if (config.voicePreset) {
      this.voiceOptions = { ...VOICE_PRESETS[config.voicePreset], ...config.customVoiceOptions };
    } else {
      this.voiceOptions = config.customVoiceOptions || VOICE_PRESETS['narrator-female'];
    }

    this.tts = config.ttsProvider || new MiniMaxTTSProvider(this.voiceOptions);
    this.transcription = config.transcriptionProvider || new WhisperProvider();
  }

  /**
   * Generate narration audio and transcription
   */
  async generateNarration(text: string): Promise<AudioResult> {
    // Step 1: Generate TTS
    const ttsResult = await this.tts.generate(text, this.voiceOptions);

    if (!ttsResult.success || !ttsResult.audioUrl) {
      return {
        tts: ttsResult,
        transcription: { success: false, error: 'TTS failed, skipping transcription' },
      };
    }

    // Step 2: Transcribe for subtitles
    const transcriptionResult = await this.transcription.transcribe(ttsResult.audioUrl);

    return {
      tts: ttsResult,
      transcription: transcriptionResult,
    };
  }

  /**
   * Just generate TTS without transcription
   */
  async generateTTS(text: string): Promise<TTSResult> {
    return this.tts.generate(text, this.voiceOptions);
  }

  /**
   * Just transcribe existing audio
   */
  async transcribeAudio(audioUrl: string): Promise<TranscriptionResult> {
    return this.transcription.transcribe(audioUrl);
  }
}

// ============================================================================
// FACTORY HELPERS
// ============================================================================

/**
 * Create an AudioAgent with a preset voice
 */
export function createAudioAgent(preset: VoicePreset = 'narrator-female'): AudioAgent {
  return new AudioAgent({ voicePreset: preset });
}

/**
 * Create an AudioAgent with custom voice settings
 */
export function createCustomAudioAgent(options: TTSOptions): AudioAgent {
  return new AudioAgent({ customVoiceOptions: options });
}
