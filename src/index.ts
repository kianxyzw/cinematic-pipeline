/**
 * Cinematic Pipeline
 * Main entry point and orchestration
 * 
 * Based on "The Script is All You Need" paper methodology
 * 
 * Flow: Script → Images → Videos → Audio → Export
 */

// Re-export all components
export * from './schemas/script';
export * from './models/llm';
export * from './models/video';
export * from './models/image';
// Omit ImageSize from image-edit to avoid conflict with image.ts
export { QwenImageEditProvider, buildEditPrompt, buildSequenceEditPrompts } from './models/image-edit';
export type { ImageEditRequest, ImageEditResult, QwenEditConfig } from './models/image-edit';
export * from './models/audio';
export * from './agents/scripter';
export * from './agents/director';
export * from './utils/revid-export';

import * as fs from 'fs';
import * as path from 'path';
import { createLLMProvider, LLMConfig, LLM_PRESETS } from './models/llm';
import { createVideoProvider, VideoConfig, VIDEO_PRESETS } from './models/video';
import { AudioAgent, AudioResult, VoicePreset, TTSOptions } from './models/audio';
import { ScripterAgent, ScripterInput } from './agents/scripter';
import { DirectorAgent, DirectorConfig, DirectorResult } from './agents/director';
import { CinematicScript } from './schemas/script';
import { exportRenderJob, toRevidProps, RevidProps, SubtitleStyle } from './utils/revid-export';

// ============================================================================
// PIPELINE CONFIGURATION
// ============================================================================

export interface PipelineConfig {
  // LLM for script generation
  llm: LLMConfig | keyof typeof LLM_PRESETS;
  
  // Video model for generation
  video: VideoConfig | keyof typeof VIDEO_PRESETS;
  
  // Director settings
  director?: Partial<DirectorConfig>;
  
  // Audio settings
  audio?: {
    enabled?: boolean;
    voicePreset?: VoicePreset;
    customVoice?: TTSOptions;
  };
  
  // Export settings
  export?: {
    subtitleStyle?: SubtitleStyle;
    fps?: number;
    width?: number;
    height?: number;
  };
  
  // Output
  outputDir?: string;
}

// ============================================================================
// PIPELINE RESULT
// ============================================================================

export interface PipelineResult {
  script: CinematicScript;
  directorResult: DirectorResult;
  audioResult?: AudioResult;
  revidProps?: RevidProps;
  exportedFiles: {
    propsPath?: string;
    jobPath?: string;
    audioPath?: string;
  };
}

// ============================================================================
// MAIN PIPELINE CLASS
// ============================================================================

export class CinematicPipeline {
  private scripter: ScripterAgent;
  private director: DirectorAgent;
  private audioAgent: AudioAgent;
  private config: PipelineConfig;
  
  constructor(config: PipelineConfig) {
    this.config = config;
    
    // Initialize LLM provider
    const llmConfig = typeof config.llm === 'string' 
      ? LLM_PRESETS[config.llm]
      : config.llm;
    const llmProvider = createLLMProvider(llmConfig);
    
    // Initialize video provider
    const videoConfig = typeof config.video === 'string'
      ? VIDEO_PRESETS[config.video]
      : config.video;
    const videoProvider = createVideoProvider(videoConfig);
    
    // Initialize agents
    this.scripter = new ScripterAgent(llmProvider);
    this.director = new DirectorAgent(videoProvider, {
      outputDir: config.outputDir || './output',
      ...config.director,
    });
    this.audioAgent = new AudioAgent({
      voicePreset: config.audio?.voicePreset,
      customVoiceOptions: config.audio?.customVoice,
    });
  }
  
  /**
   * Full pipeline: story → script → images → videos → audio → export
   */
  async run(
    input: ScripterInput,
    options: {
      onScriptGenerated?: (script: CinematicScript) => void;
      onProgress?: (progress: { phase: string; detail: string; percent: number }) => void;
      skipAudio?: boolean;
      skipExport?: boolean;
      narrationOverride?: string;
    } = {}
  ): Promise<PipelineResult> {
    const { onScriptGenerated, onProgress, skipAudio = false, skipExport = false, narrationOverride } = options;
    
    // Phase 1: Generate script (0-10%)
    onProgress?.({ phase: 'script', detail: 'Generating cinematic script...', percent: 0 });
    
    const script = await this.scripter.generateScript(input);
    
    onScriptGenerated?.(script);
    onProgress?.({ phase: 'script', detail: 'Script generated', percent: 10 });
    
    // Phase 2: Generate images (10-40%)
    onProgress?.({ phase: 'images', detail: 'Starting image generation...', percent: 10 });
    
    const directorResult = await this.director.generateFromScript(script, (progress) => {
      const phaseBase = progress.phase === 'images' ? 10 : 40;
      const phaseRange = progress.phase === 'images' ? 30 : 30;
      const phasePercent = phaseBase + (progress.completedShots / progress.totalShots) * phaseRange;
      
      onProgress?.({
        phase: progress.phase,
        detail: `[${progress.phase}] Scene ${progress.currentScene}, Shot ${progress.currentShot}`,
        percent: phasePercent,
      });
    });
    
    // Phase 3: Generate audio (70-85%)
    let audioResult: AudioResult | undefined;
    const exportedFiles: PipelineResult['exportedFiles'] = {};
    
    const narrationText = narrationOverride || script.narration?.text;
    const shouldGenerateAudio = !skipAudio && this.config.audio?.enabled !== false && narrationText;
    
    if (shouldGenerateAudio && narrationText) {
      onProgress?.({ phase: 'audio', detail: 'Generating narration...', percent: 70 });
      
      audioResult = await this.audioAgent.generateNarration(narrationText);
      
      // Download audio file if successful
      if (audioResult.tts.success && audioResult.tts.audioUrl) {
        const audioPath = path.join(directorResult.outputDir, 'narration.mp3');
        await this.downloadFile(audioResult.tts.audioUrl, audioPath);
        audioResult.audioPath = audioPath;
        exportedFiles.audioPath = audioPath;
        console.log(`✅ Audio saved: ${audioPath}`);
      }
      
      onProgress?.({ phase: 'audio', detail: 'Audio generated', percent: 85 });
    }
    
    // Phase 4: Export revid props (85-95%)
    let revidProps: RevidProps | undefined;
    
    if (!skipExport && directorResult.success) {
      onProgress?.({ phase: 'export', detail: 'Exporting render job...', percent: 85 });
      
      const exportOptions = {
        fps: this.config.export?.fps || 30,
        width: this.config.export?.width || 1080,
        height: this.config.export?.height || 1920,
        subtitleStyle: this.config.export?.subtitleStyle || 'bounce',
      };
      
      revidProps = toRevidProps(directorResult, audioResult, exportOptions);
      
      // Export job files
      const { jobPath, propsPath } = await exportRenderJob(
        directorResult,
        audioResult,
        exportOptions
      );
      exportedFiles.propsPath = propsPath;
      exportedFiles.jobPath = jobPath;
      
      onProgress?.({ phase: 'export', detail: 'Export complete', percent: 95 });
    }
    
    // Done!
    onProgress?.({ phase: 'complete', detail: 'Pipeline complete!', percent: 100 });
    
    return {
      script,
      directorResult,
      audioResult,
      revidProps,
      exportedFiles,
    };
  }
  
  /**
   * Run from existing script (skip script generation)
   */
  async runFromScript(
    script: CinematicScript,
    options: {
      onProgress?: (progress: { phase: string; detail: string; percent: number }) => void;
      skipAudio?: boolean;
      skipExport?: boolean;
      narrationOverride?: string;
    } = {}
  ): Promise<Omit<PipelineResult, 'script'> & { script: CinematicScript }> {
    const { onProgress, skipAudio = false, skipExport = false, narrationOverride } = options;
    
    // Phase 1: Generate images + videos (0-70%)
    onProgress?.({ phase: 'images', detail: 'Starting generation...', percent: 0 });
    
    const directorResult = await this.director.generateFromScript(script, (progress) => {
      const phaseBase = progress.phase === 'images' ? 0 : 35;
      const phaseRange = 35;
      const phasePercent = phaseBase + (progress.completedShots / progress.totalShots) * phaseRange;
      
      onProgress?.({
        phase: progress.phase,
        detail: `[${progress.phase}] Scene ${progress.currentScene}, Shot ${progress.currentShot}`,
        percent: phasePercent,
      });
    });
    
    // Phase 2: Audio (70-85%)
    let audioResult: AudioResult | undefined;
    const exportedFiles: PipelineResult['exportedFiles'] = {};
    
    const narrationText = narrationOverride || script.narration?.text;
    const shouldGenerateAudio = !skipAudio && this.config.audio?.enabled !== false && narrationText;
    
    if (shouldGenerateAudio && narrationText) {
      onProgress?.({ phase: 'audio', detail: 'Generating narration...', percent: 70 });
      
      audioResult = await this.audioAgent.generateNarration(narrationText);
      
      if (audioResult.tts.success && audioResult.tts.audioUrl) {
        const audioPath = path.join(directorResult.outputDir, 'narration.mp3');
        await this.downloadFile(audioResult.tts.audioUrl, audioPath);
        audioResult.audioPath = audioPath;
        exportedFiles.audioPath = audioPath;
      }
      
      onProgress?.({ phase: 'audio', detail: 'Audio generated', percent: 85 });
    }
    
    // Phase 3: Export (85-100%)
    let revidProps: RevidProps | undefined;
    
    if (!skipExport && directorResult.success) {
      onProgress?.({ phase: 'export', detail: 'Exporting...', percent: 85 });
      
      const exportOptions = {
        fps: this.config.export?.fps || 30,
        width: this.config.export?.width || 1080,
        height: this.config.export?.height || 1920,
        subtitleStyle: this.config.export?.subtitleStyle || 'bounce',
      };
      
      revidProps = toRevidProps(directorResult, audioResult, exportOptions);
      
      const { jobPath, propsPath } = await exportRenderJob(
        directorResult,
        audioResult,
        exportOptions
      );
      exportedFiles.propsPath = propsPath;
      exportedFiles.jobPath = jobPath;
      
      onProgress?.({ phase: 'export', detail: 'Export complete', percent: 95 });
    }
    
    onProgress?.({ phase: 'complete', detail: 'Done!', percent: 100 });
    
    return {
      script,
      directorResult,
      audioResult,
      revidProps,
      exportedFiles,
    };
  }
  
  /**
   * Just generate a script (no video/audio)
   */
  async generateScript(input: ScripterInput): Promise<CinematicScript> {
    return this.scripter.generateScript(input);
  }
  
  /**
   * Just generate audio from text
   */
  async generateAudio(text: string): Promise<AudioResult> {
    return this.audioAgent.generateNarration(text);
  }
  
  /**
   * Refine a script with feedback
   */
  async refineScript(script: CinematicScript, feedback: string): Promise<CinematicScript> {
    return this.scripter.refineScript(script, feedback);
  }
  
  /**
   * Download file from URL
   */
  private async downloadFile(url: string, outputPath: string): Promise<void> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to download: ${response.statusText}`);
    }
    const buffer = await response.arrayBuffer();
    await fs.promises.writeFile(outputPath, Buffer.from(buffer));
  }
}

// ============================================================================
// QUICK START HELPERS
// ============================================================================

/**
 * Create a full pipeline with audio enabled (like Naruto example)
 */
export function createFullPipeline(overrides: Partial<PipelineConfig> = {}): CinematicPipeline {
  return new CinematicPipeline({
    llm: 'claude-sonnet',
    video: 'ltx-fal',
    director: {
      enableContinuity: true,
      continuityStrength: 0.85,
      parallelGenerations: 1,
    },
    audio: {
      enabled: true,
      voicePreset: 'narrator-female',
    },
    export: {
      subtitleStyle: 'bounce',
      fps: 30,
      width: 1080,
      height: 1920,
    },
    ...overrides,
  });
}

/**
 * Create a dev pipeline (faster, lower quality)
 */
export function createDevPipeline(overrides: Partial<PipelineConfig> = {}): CinematicPipeline {
  return new CinematicPipeline({
    llm: 'claude-haiku',
    video: 'ltx-fal',
    director: {
      enableContinuity: true,
      continuityStrength: 0.85,
      parallelGenerations: 1,
    },
    audio: {
      enabled: true,
      voicePreset: 'narrator-female',
    },
    ...overrides,
  });
}

/**
 * Create a pipeline optimized for quality
 */
export function createQualityPipeline(overrides: Partial<PipelineConfig> = {}): CinematicPipeline {
  return new CinematicPipeline({
    llm: 'claude-sonnet',
    video: 'ltx-fal',
    director: {
      enableContinuity: true,
      continuityStrength: 0.9,
      parallelGenerations: 1,
      maxRetries: 3,
    },
    audio: {
      enabled: true,
      voicePreset: 'dramatic',
    },
    export: {
      subtitleStyle: 'glow',
    },
    ...overrides,
  });
}

// ============================================================================
// CLI USAGE EXAMPLE
// ============================================================================

async function main() {
  console.log('🎬 Cinematic Pipeline\n');
  
  const pipeline = createFullPipeline();
  
  const result = await pipeline.run({
    storyDescription: `
      A lone astronaut discovers a mysterious signal on Mars.
      She follows it to a canyon where she finds an ancient structure.
      As she approaches, the structure begins to glow.
    `,
    targetDuration: 30,
    genre: ['sci-fi', 'mystery'],
    tone: 'atmospheric and wonder-filled',
    style: 'cinematic, volumetric lighting, 35mm film grain',
    narration: 'In the vast silence of Mars, Commander Chen followed an impossible signal. What she found would change humanity forever.',
  }, {
    onProgress: (p) => console.log(`[${p.phase}] ${p.detail} (${Math.round(p.percent)}%)`),
  });
  
  console.log('\n✅ Pipeline Complete!');
  console.log(`   Output: ${result.directorResult.outputDir}`);
  console.log(`   Props: ${result.exportedFiles.propsPath}`);
  console.log(`   Audio: ${result.exportedFiles.audioPath || 'none'}`);
  console.log(`   Errors: ${result.directorResult.errors.length}`);
  
  if (result.revidProps) {
    console.log(`\n📦 Ready to render with revid`);
    console.log(`   Clips: ${result.revidProps.clips.length}`);
    console.log(`   Subtitles: ${result.revidProps.subtitles?.length || 0} words`);
  }
}

// Run if executed directly
if (require.main === module) {
  main().catch(console.error);
}
