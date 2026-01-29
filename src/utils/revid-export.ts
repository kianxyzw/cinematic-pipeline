/**
 * Revid Export Utility
 * Generates complete Remotion props for the revid renderer
 */

import * as fs from 'fs';
import * as path from 'path';
import { DirectorResult } from '../agents/director';
import { AudioResult, TranscriptionWord } from '../models/audio';

// ============================================================================
// TYPES
// ============================================================================

export type SubtitleStyle = 'classic' | 'bounce' | 'glow' | 'typewriter';

export interface RevidClip {
  src: string;
  startFrame: number;
  durationInFrames: number;
  scene?: number;
  shot?: number;
}

export interface RevidSubtitle {
  word: string;
  start: number;
  end: number;
}

export interface RevidAudio {
  src: string;
  volume?: number;
  startFrom?: number;
}

export interface RevidProps {
  clips: RevidClip[];
  audio?: RevidAudio;
  subtitles?: RevidSubtitle[];
  fps?: number;
  width?: number;
  height?: number;
  durationInFrames?: number;
  subtitleStyle?: SubtitleStyle;
}

export interface ExportOptions {
  fps?: number;
  width?: number;
  height?: number;
  subtitleStyle?: SubtitleStyle;
  outputPath?: string;
  makePathsRelative?: boolean;
  relativeTo?: string;
}

// ============================================================================
// EXPORT FUNCTIONS
// ============================================================================

/**
 * Convert DirectorResult + AudioResult to complete Revid props
 */
export function toRevidProps(
  directorResult: DirectorResult,
  audioResult?: AudioResult,
  options: ExportOptions = {}
): RevidProps {
  const {
    fps = 30,
    width = 1080,
    height = 1920,
    subtitleStyle = 'bounce',
    makePathsRelative = false,
    relativeTo,
  } = options;

  // Build clips from timeline
  const clips: RevidClip[] = directorResult.timeline.map((entry) => {
    let videoPath = entry.videoPath;

    // Make paths relative if requested
    if (makePathsRelative && relativeTo) {
      videoPath = path.relative(relativeTo, videoPath);
    }

    return {
      src: videoPath,
      startFrame: Math.round(entry.startTime * fps),
      durationInFrames: Math.round((entry.endTime - entry.startTime) * fps),
      scene: entry.sceneNumber,
      shot: entry.shotNumber,
    };
  });

  // Calculate total duration
  const totalDurationInFrames = clips.reduce(
    (sum, clip) => Math.max(sum, clip.startFrame + clip.durationInFrames),
    0
  );

  const props: RevidProps = {
    clips,
    fps,
    width,
    height,
    durationInFrames: totalDurationInFrames,
    subtitleStyle,
  };

  // Add audio if available
  if (audioResult?.tts.success && audioResult.tts.audioUrl) {
    props.audio = {
      src: audioResult.audioPath || audioResult.tts.audioUrl,
    };
  }

  // Add subtitles if available
  if (audioResult?.transcription.success && audioResult.transcription.words) {
    props.subtitles = audioResult.transcription.words.map((word) => ({
      word: word.word,
      start: word.start,
      end: word.end,
    }));
  }

  return props;
}

/**
 * Export to JSON file
 */
export async function exportRevidProps(
  directorResult: DirectorResult,
  audioResult?: AudioResult,
  options: ExportOptions = {}
): Promise<string> {
  const props = toRevidProps(directorResult, audioResult, options);

  const outputPath = options.outputPath || path.join(directorResult.outputDir, 'revid-props.json');

  await fs.promises.writeFile(outputPath, JSON.stringify(props, null, 2));

  console.log(`✅ Revid props exported: ${outputPath}`);
  return outputPath;
}

/**
 * Generate a complete render job for revid CLI
 */
export interface RenderJob {
  composition: string;
  props: RevidProps;
  outputPath: string;
  codec?: string;
  quality?: number;
}

export function createRenderJob(
  directorResult: DirectorResult,
  audioResult?: AudioResult,
  options: ExportOptions & {
    composition?: string;
    outputFilename?: string;
    codec?: string;
    quality?: number;
  } = {}
): RenderJob {
  const {
    composition = 'TikTokVideo',
    outputFilename,
    codec = 'h264',
    quality = 80,
    ...exportOptions
  } = options;

  const props = toRevidProps(directorResult, audioResult, exportOptions);

  // Generate output filename from title if not provided
  const filename = outputFilename || `${directorResult.outputDir.split(path.sep).pop()}_final.mp4`;
  const outputPath = path.join(directorResult.outputDir, filename);

  return {
    composition,
    props,
    outputPath,
    codec,
    quality,
  };
}

/**
 * Write render job to JSON file for revid CLI
 */
export async function exportRenderJob(
  directorResult: DirectorResult,
  audioResult?: AudioResult,
  options: ExportOptions & {
    composition?: string;
    outputFilename?: string;
    codec?: string;
    quality?: number;
    jobPath?: string;
  } = {}
): Promise<{ jobPath: string; propsPath: string }> {
  const { jobPath: customJobPath, ...renderOptions } = options;

  const job = createRenderJob(directorResult, audioResult, renderOptions);

  // Write props separately (revid expects props file path)
  const propsPath = path.join(directorResult.outputDir, 'revid-props.json');
  await fs.promises.writeFile(propsPath, JSON.stringify(job.props, null, 2));

  // Write job file
  const jobPath = customJobPath || path.join(directorResult.outputDir, 'revid-job.json');
  const jobFile = {
    composition: job.composition,
    propsPath,
    outputPath: job.outputPath,
    codec: job.codec,
    quality: job.quality,
  };
  await fs.promises.writeFile(jobPath, JSON.stringify(jobFile, null, 2));

  console.log(`✅ Render job exported: ${jobPath}`);
  return { jobPath, propsPath };
}

// ============================================================================
// TIMELINE HELPERS
// ============================================================================

/**
 * Adjust clip timing to match audio duration
 * Useful when narration is longer/shorter than video
 */
export function adjustClipsToAudio(
  clips: RevidClip[],
  audioDurationSeconds: number,
  fps: number = 30
): RevidClip[] {
  const totalVideoFrames = clips.reduce((sum, c) => sum + c.durationInFrames, 0);
  const totalVideoDuration = totalVideoFrames / fps;
  const audioDurationFrames = Math.round(audioDurationSeconds * fps);

  // If audio is longer, extend last clip or distribute extra time
  if (audioDurationSeconds > totalVideoDuration) {
    const extraFrames = audioDurationFrames - totalVideoFrames;
    const adjusted = [...clips];

    // Add extra frames to last clip
    if (adjusted.length > 0) {
      adjusted[adjusted.length - 1].durationInFrames += extraFrames;
    }

    return adjusted;
  }

  // If audio is shorter, we might need to speed up video or truncate
  // For now, just return as-is (video will extend beyond audio)
  return clips;
}

/**
 * Calculate subtitle timing adjustments for video speed changes
 */
export function adjustSubtitlesToSpeed(
  subtitles: RevidSubtitle[],
  speedMultiplier: number
): RevidSubtitle[] {
  return subtitles.map((sub) => ({
    word: sub.word,
    start: sub.start / speedMultiplier,
    end: sub.end / speedMultiplier,
  }));
}
