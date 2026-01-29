/**
 * Video Generation Abstraction Layer
 * Supports swapping between different video generation backends
 */

import * as fs from 'fs';
import * as path from 'path';
import { fal } from '@fal-ai/client';

// ============================================================================
// TYPES
// ============================================================================

export interface VideoConfig {
  provider: 'ltx' | 'kling' | 'runway' | 'pika' | 'hailuo' | 'fal' | 'replicate' | 'comfyui';
  apiKey?: string;
  baseUrl?: string;
  defaultWidth?: number;
  defaultHeight?: number;
  defaultFps?: number;
  modelId?: string;  // For Replicate - which model to use
}

export interface VideoGenerationRequest {
  prompt: string;
  negativePrompt?: string;
  durationSeconds: number;
  width?: number;
  height?: number;
  fps?: number;
  
  // For img2vid / continuity
  referenceImagePath?: string;
  referenceImageUrl?: string;
  referenceImageStrength?: number;  // 0-1, how much to follow reference
  
  // Style controls
  guidanceScale?: number;
  seed?: number;
  
  // Metadata (for tracking)
  sceneNumber?: number;
  shotNumber?: number;
}

export interface VideoGenerationResult {
  success: boolean;
  videoPath?: string;
  videoUrl?: string;
  durationSeconds?: number;
  error?: string;
  
  // For continuity - last frame extraction
  lastFramePath?: string;
  
  // Metadata
  metadata?: {
    model: string;
    generationTimeMs: number;
    request: VideoGenerationRequest;
  };
}

export interface VideoProvider {
  generate(request: VideoGenerationRequest): Promise<VideoGenerationResult>;
  generateWithContinuity(
    request: VideoGenerationRequest,
    previousResult?: VideoGenerationResult
  ): Promise<VideoGenerationResult>;
  extractLastFrame(videoPath: string, outputPath: string): Promise<string>;
}

// ============================================================================
// LTX VIDEO PROVIDER (via fal.ai)
// ============================================================================

export class LTXVideoProvider implements VideoProvider {
  private defaultWidth: number;
  private defaultHeight: number;
  private defaultFps: number;

  constructor(config: VideoConfig) {
    // Configure fal client
    const apiKey = config.apiKey || process.env.FAL_KEY;
    if (apiKey) {
      fal.config({ credentials: apiKey });
    }
    
    this.defaultWidth = config.defaultWidth || 768;
    this.defaultHeight = config.defaultHeight || 512;
    this.defaultFps = config.defaultFps || 24;
  }

  async generate(request: VideoGenerationRequest): Promise<VideoGenerationResult> {
    const startTime = Date.now();
    
    try {
      // Determine if this is text2vid or img2vid
      const hasReference = request.referenceImagePath || request.referenceImageUrl;
      
      // Use LTX-2 19B distilled for image-to-video (much better quality)
      const endpoint = hasReference 
        ? 'fal-ai/ltx-2-19b/distilled/image-to-video'
        : 'fal-ai/ltx-video';

      console.log(`🎥 Generating video via ${endpoint}...`);

      // Build input payload
      const input: Record<string, unknown> = {
        prompt: request.prompt,
        negative_prompt: request.negativePrompt || 'blurry, out of focus, overexposed, underexposed, low contrast, washed out colors, excessive noise, grainy texture, poor lighting, flickering, motion blur, distorted proportions, deformed facial features, extra limbs, disfigured hands, artifacts, camera shake',
        ...(request.seed !== undefined ? { seed: request.seed } : {}),
      };

      // For text-to-video (old LTX), we need to specify dimensions
      if (!hasReference) {
        input.width = request.width || this.defaultWidth;
        input.height = request.height || this.defaultHeight;
        input.num_frames = Math.round((request.durationSeconds || 3) * (request.fps || this.defaultFps));
        input.num_inference_steps = 30;
        input.guidance_scale = request.guidanceScale || 3;
      }

      // Add reference image for img2vid (LTX-2 19B)
      if (hasReference) {
        let imageUrl: string;
        
        if (request.referenceImageUrl) {
          imageUrl = request.referenceImageUrl;
        } else if (request.referenceImagePath) {
          // Upload image to fal storage
          const imageBuffer = fs.readFileSync(request.referenceImagePath);
          const ext = path.extname(request.referenceImagePath).slice(1) || 'png';
          const blob = new Blob([imageBuffer], { type: `image/${ext}` });
          imageUrl = await fal.storage.upload(blob);
          console.log(`   📤 Uploaded image: ${imageUrl}`);
        } else {
          throw new Error('No reference image provided');
        }
        
        input.image_url = imageUrl;
        
        // LTX-2 19B specific settings
        input.num_frames = Math.round((request.durationSeconds || 5) * 25); // 25 fps default
        input.fps = 25;
        input.video_size = 'portrait_16_9'; // 9:16 vertical for TikTok/Reels/Shorts
        input.generate_audio = false; // Disabled - quality not good enough
        input.use_multiscale = true; // Better coherence
        input.acceleration = 'regular'; // Balance speed/quality
        input.video_quality = 'high';
        input.image_strength = request.referenceImageStrength || 1;
        input.enable_safety_checker = false;
      }

      // Run generation
      const result = await fal.subscribe(endpoint, {
        input: input as any,
        logs: true,
        onQueueUpdate: (update) => {
          if (update.status === 'IN_PROGRESS' && update.logs) {
            const lastLog = update.logs[update.logs.length - 1];
            if (lastLog) {
              console.log(`   ${lastLog.message}`);
            }
          }
        },
      });

      const data = result.data as { video?: { url: string; duration?: number }; seed?: number };
      const videoUrl = data.video?.url;

      if (!videoUrl) {
        throw new Error('No video URL in response');
      }

      console.log(`   ✅ Video generated: ${videoUrl}`);

      return {
        success: true,
        videoUrl,
        durationSeconds: data.video?.duration || request.durationSeconds,
        metadata: {
          model: hasReference ? 'ltx-2-19b-distilled' : 'ltx-video',
          generationTimeMs: Date.now() - startTime,
          request,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`   ❌ Video generation failed: ${message}`);
      
      return {
        success: false,
        error: message,
        metadata: {
          model: 'ltx-2-19b-distilled',
          generationTimeMs: Date.now() - startTime,
          request,
        },
      };
    }
  }

  async generateWithContinuity(
    request: VideoGenerationRequest,
    previousResult?: VideoGenerationResult
  ): Promise<VideoGenerationResult> {
    // If we have a previous result, extract last frame and use as reference
    if (previousResult?.videoPath && !request.referenceImagePath) {
      const lastFramePath = previousResult.videoPath.replace(/\.[^.]+$/, '_lastframe.png');
      await this.extractLastFrame(previousResult.videoPath, lastFramePath);
      
      return this.generate({
        ...request,
        referenceImagePath: lastFramePath,
        referenceImageStrength: request.referenceImageStrength || 0.85,
      });
    }
    
    return this.generate(request);
  }

  async extractLastFrame(videoPath: string, outputPath: string): Promise<string> {
    // Use ffmpeg to extract last frame
    const { execSync } = await import('child_process');
    
    // Get video duration first
    const durationCmd = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoPath}"`;
    const duration = parseFloat(execSync(durationCmd).toString().trim());
    
    // Extract frame near the end
    const timestamp = Math.max(0, duration - 0.1);
    execSync(`ffmpeg -y -ss ${timestamp} -i "${videoPath}" -vframes 1 -q:v 2 "${outputPath}"`);
    
    return outputPath;
  }
}

// ============================================================================
// COMFYUI PROVIDER (for local generation)
// ============================================================================

export class ComfyUIVideoProvider implements VideoProvider {
  private baseUrl: string;

  constructor(config: VideoConfig) {
    this.baseUrl = config.baseUrl || 'http://127.0.0.1:8188';
  }

  async generate(request: VideoGenerationRequest): Promise<VideoGenerationResult> {
    // Implement ComfyUI workflow execution
    // This would load and execute a workflow JSON with the prompt
    throw new Error('ComfyUI provider not yet implemented - use workflow API');
  }

  async generateWithContinuity(
    request: VideoGenerationRequest,
    previousResult?: VideoGenerationResult
  ): Promise<VideoGenerationResult> {
    return this.generate(request);
  }

  async extractLastFrame(videoPath: string, outputPath: string): Promise<string> {
    const { execSync } = await import('child_process');
    const durationCmd = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoPath}"`;
    const duration = parseFloat(execSync(durationCmd).toString().trim());
    const timestamp = Math.max(0, duration - 0.1);
    execSync(`ffmpeg -y -ss ${timestamp} -i "${videoPath}" -vframes 1 -q:v 2 "${outputPath}"`);
    return outputPath;
  }
}

// ============================================================================
// REPLICATE PROVIDER (supports many models)
// ============================================================================

export class ReplicateVideoProvider implements VideoProvider {
  private apiKey: string;
  private modelId: string;

  constructor(config: VideoConfig) {
    this.apiKey = config.apiKey || process.env.REPLICATE_API_TOKEN || '';
    this.modelId = config.modelId || 'lightricks/ltx-2-fast';
  }

  async generate(request: VideoGenerationRequest): Promise<VideoGenerationResult> {
    const startTime = Date.now();
    
    try {
      // Dynamic import to avoid issues
      const Replicate = (await import('replicate')).default;
      const replicate = new Replicate({ auth: this.apiKey });
      
      const input: Record<string, unknown> = {
        prompt: request.prompt,
        negative_prompt: request.negativePrompt || 'low quality, worst quality, deformed, distorted, blurry',
        num_frames: Math.round((request.durationSeconds || 4) * 24),
        width: request.width || 768,
        height: request.height || 512,
        guidance_scale: request.guidanceScale || 3.5,
        num_inference_steps: 30,
      };
      
      // Add reference image for img2vid continuity
      if (request.referenceImageUrl) {
        input.image = request.referenceImageUrl;
      } else if (request.referenceImagePath) {
        // Read and encode image as data URL
        const imageBuffer = fs.readFileSync(request.referenceImagePath);
        const base64 = imageBuffer.toString('base64');
        const ext = path.extname(request.referenceImagePath).slice(1) || 'png';
        input.image = `data:image/${ext};base64,${base64}`;
      }
      
      const output = await replicate.run(
        this.modelId as `${string}/${string}`,
        { input }
      );

      const videoUrl = Array.isArray(output) ? output[0] : String(output);

      return {
        success: true,
        videoUrl,
        durationSeconds: request.durationSeconds,
        metadata: {
          model: this.modelId,
          generationTimeMs: Date.now() - startTime,
          request,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata: {
          model: this.modelId,
          generationTimeMs: Date.now() - startTime,
          request,
        },
      };
    }
  }

  async generateWithContinuity(
    request: VideoGenerationRequest,
    previousResult?: VideoGenerationResult
  ): Promise<VideoGenerationResult> {
    if (previousResult?.videoPath) {
      const lastFramePath = previousResult.videoPath.replace(/\.[^.]+$/, '_lastframe.png');
      await this.extractLastFrame(previousResult.videoPath, lastFramePath);
      
      return this.generate({
        ...request,
        referenceImagePath: lastFramePath,
      });
    }
    return this.generate(request);
  }

  async extractLastFrame(videoPath: string, outputPath: string): Promise<string> {
    const { execSync } = await import('child_process');
    const durationCmd = `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${videoPath}"`;
    const duration = parseFloat(execSync(durationCmd).toString().trim());
    const timestamp = Math.max(0, duration - 0.1);
    execSync(`ffmpeg -y -ss ${timestamp} -i "${videoPath}" -vframes 1 -q:v 2 "${outputPath}"`);
    return outputPath;
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createVideoProvider(config: VideoConfig): VideoProvider {
  switch (config.provider) {
    case 'ltx':
    case 'fal':
      return new LTXVideoProvider(config);
    case 'comfyui':
      return new ComfyUIVideoProvider(config);
    case 'replicate':
      return new ReplicateVideoProvider(config);
    default:
      throw new Error(`Unknown video provider: ${config.provider}`);
  }
}

// ============================================================================
// PRESET CONFIGURATIONS
// ============================================================================

export const VIDEO_PRESETS = {
  // 16:9 Landscape presets
  'ltx-fal': {
    provider: 'ltx' as const,
    defaultWidth: 768,
    defaultHeight: 512,
    defaultFps: 24,
  },
  'ltx-replicate': {
    provider: 'replicate' as const,
    modelId: 'lightricks/ltx-2-fast',
    defaultWidth: 768,
    defaultHeight: 512,
    defaultFps: 24,
  },
  'ltx-replicate-quality': {
    provider: 'replicate' as const,
    modelId: 'lightricks/ltx-video',
    defaultWidth: 768,
    defaultHeight: 512,
    defaultFps: 24,
  },
  
  // 9:16 Portrait presets (TikTok/Reels/Shorts)
  'ltx-replicate-9x16': {
    provider: 'replicate' as const,
    modelId: 'lightricks/ltx-2-fast',
    defaultWidth: 720,
    defaultHeight: 1280,
    defaultFps: 24,
  },
  'ltx-replicate-9x16-quality': {
    provider: 'replicate' as const,
    modelId: 'lightricks/ltx-video',
    defaultWidth: 720,
    defaultHeight: 1280,
    defaultFps: 24,
  },
  
  // 1:1 Square preset
  'ltx-replicate-1x1': {
    provider: 'replicate' as const,
    modelId: 'lightricks/ltx-2-fast',
    defaultWidth: 768,
    defaultHeight: 768,
    defaultFps: 24,
  },
  
  'comfyui-local': {
    provider: 'comfyui' as const,
    baseUrl: 'http://127.0.0.1:8188',
    defaultWidth: 768,
    defaultHeight: 512,
    defaultFps: 24,
  },
} as const;

// Aspect ratio helpers
export const ASPECT_RATIOS = {
  '16:9': { width: 768, height: 512 },
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 768, height: 768 },
  '4:3': { width: 768, height: 576 },
  '3:4': { width: 576, height: 768 },
} as const;

export function getDimensionsForAspectRatio(aspectRatio: keyof typeof ASPECT_RATIOS) {
  return ASPECT_RATIOS[aspectRatio] || ASPECT_RATIOS['16:9'];
}
