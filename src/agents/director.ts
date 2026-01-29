/**
 * DirectorAgent
 * Orchestrates video generation from cinematic scripts
 * 
 * Shot Consistency Strategy:
 * - Scene Shot 1: Fresh FLUX generation (establishes scene look)
 * - Scene Shots 2+: Qwen Image Edit from Shot 1 (maintains consistency)
 * - Video: LTX image-to-video from each generated image
 */

import * as fs from 'fs';
import * as path from 'path';
import { fal } from '@fal-ai/client';
import { VideoProvider, VideoGenerationRequest, VideoGenerationResult } from '../models/video';
import { CinematicScript, Scene, Shot, extractPrompts } from '../schemas/script';

// Configure fal client
if (process.env.FAL_KEY) {
  fal.config({ credentials: process.env.FAL_KEY });
}

// ============================================================================
// TYPES
// ============================================================================

export interface DirectorConfig {
  outputDir: string;
  tempDir?: string;
  
  // Continuity settings
  enableContinuity: boolean;           // Use Qwen edit for shot consistency
  continuityStrength: number;          // 0-1, for video frame anchoring
  
  // Generation settings
  defaultWidth: number;
  defaultHeight: number;
  parallelGenerations: number;
  
  // Retry settings
  maxRetries: number;
  retryDelayMs: number;
  
  // Image generation
  imageModel: 'z-image' | 'flux';
  imageEditModel: 'qwen';
}

export interface GenerationProgress {
  totalShots: number;
  completedShots: number;
  currentScene: number;
  currentShot: number;
  phase: 'images' | 'videos';
  status: 'pending' | 'generating' | 'completed' | 'failed';
  errors: string[];
}

export interface GeneratedShot {
  sceneNumber: number;
  shotNumber: number;
  imagePath: string;
  imageUrl?: string;
  videoPath: string;
  videoUrl?: string;
  durationSeconds: number;
  lastFramePath?: string;
  prompt: string;
  isSceneReference: boolean;
}

export interface DirectorResult {
  success: boolean;
  shots: GeneratedShot[];
  outputDir: string;
  manifestPath: string;
  totalDurationSeconds: number;
  errors: string[];
  timeline: Array<{
    sceneNumber: number;
    shotNumber: number;
    startTime: number;
    endTime: number;
    videoPath: string;
  }>;
}

// ============================================================================
// IMAGE GENERATION HELPERS
// ============================================================================

/**
 * Generate a fresh reference image for scene shot 1 using Z-Image
 */
async function generateReferenceImage(
  prompt: string,
  options: { width?: number; height?: number; seed?: number; imageSize?: string } = {}
): Promise<{ url: string; width: number; height: number; seed: number }> {
  console.log(`📸 Generating reference image with Z-Image...`);
  
  // Map dimensions to image_size preset
  const imageSize = options.imageSize || 'portrait_16_9'; // 9:16 vertical
  
  const result = await fal.subscribe('fal-ai/z-image/turbo', {
    input: {
      prompt,
      image_size: imageSize as any,
      num_inference_steps: 8,
      num_images: 1,
      seed: options.seed,
      acceleration: 'regular',
      output_format: 'png',
      enable_safety_checker: false,
    },
  });
  
  const data = result.data as {
    images: Array<{ url: string; width: number; height: number }>;
    seed: number;
  };
  
  if (!data.images || data.images.length === 0) {
    throw new Error('No images returned from Z-Image');
  }
  
  console.log(`✅ Reference generated: ${data.images[0].url}`);
  return {
    url: data.images[0].url,
    width: data.images[0].width,
    height: data.images[0].height,
    seed: data.seed,
  };
}

/**
 * Edit a reference image to create a new shot using Qwen
 */
async function editImageForShot(
  sourceImageUrl: string,
  prompt: string,
  options: { seed?: number } = {}
): Promise<{ url: string; width: number; height: number; seed: number }> {
  console.log(`🎨 Editing image: "${prompt.substring(0, 50)}..."`);
  
  const result = await fal.subscribe('fal-ai/qwen-image-edit-2511/lora', {
    input: {
      prompt,
      negative_prompt: 'blurry, low quality, distorted, watermark, text',
      image_urls: [sourceImageUrl],
      guidance_scale: 4.5,
      num_inference_steps: 28,
      num_images: 1,
      seed: options.seed,
      acceleration: 'regular',
      output_format: 'png',
      enable_safety_checker: false,
    },
  });
  
  const data = result.data as {
    images: Array<{ url: string; width: number; height: number }>;
    seed: number;
  };
  
  if (!data.images || data.images.length === 0) {
    throw new Error('No images returned from Qwen');
  }
  
  console.log(`✅ Shot edited: ${data.images[0].url}`);
  return {
    url: data.images[0].url,
    width: data.images[0].width,
    height: data.images[0].height,
    seed: data.seed,
  };
}

/**
 * Download an image from URL to local path
 */
async function downloadImage(url: string, outputPath: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download: ${response.statusText}`);
  const buffer = await response.arrayBuffer();
  await fs.promises.writeFile(outputPath, Buffer.from(buffer));
}

// ============================================================================
// DIRECTOR AGENT
// ============================================================================

export class DirectorAgent {
  private videoProvider: VideoProvider;
  private config: DirectorConfig;
  
  constructor(videoProvider: VideoProvider, config: Partial<DirectorConfig> = {}) {
    this.videoProvider = videoProvider;
    this.config = {
      outputDir: config.outputDir || './output',
      tempDir: config.tempDir || './temp',
      enableContinuity: config.enableContinuity ?? true,
      continuityStrength: config.continuityStrength ?? 0.85,
      defaultWidth: config.defaultWidth || 1024,
      defaultHeight: config.defaultHeight || 576,
      parallelGenerations: config.parallelGenerations || 1,
      maxRetries: config.maxRetries || 2,
      retryDelayMs: config.retryDelayMs || 5000,
      imageModel: config.imageModel || 'z-image',
      imageEditModel: config.imageEditModel || 'qwen',
    };
  }
  
  /**
   * Generate all videos from a script
   * 
   * Phase 1: Generate images (FLUX for shot 1, Qwen edit for shots 2+)
   * Phase 2: Generate videos from images (LTX image-to-video)
   */
  async generateFromScript(
    script: CinematicScript,
    onProgress?: (progress: GenerationProgress) => void
  ): Promise<DirectorResult> {
    // Setup directories
    const timestamp = Date.now();
    const projectDir = path.join(
      this.config.outputDir, 
      `${script.metadata.title.replace(/[^a-z0-9]/gi, '_')}_${timestamp}`
    );
    const imagesDir = path.join(projectDir, 'images');
    const shotsDir = path.join(projectDir, 'shots');
    const framesDir = path.join(projectDir, 'frames');
    
    await fs.promises.mkdir(imagesDir, { recursive: true });
    await fs.promises.mkdir(shotsDir, { recursive: true });
    await fs.promises.mkdir(framesDir, { recursive: true });
    
    const allPrompts = extractPrompts(script);
    const totalShots = allPrompts.length;
    const generatedShots: GeneratedShot[] = [];
    const errors: string[] = [];
    
    // Track scene reference images
    const sceneReferences: Map<number, { url: string; path: string }> = new Map();
    
    // =========================================================================
    // PHASE 1: Generate Images
    // =========================================================================
    console.log('\n🎬 PHASE 1: Generating Images\n');
    let completedImages = 0;
    
    for (const scene of script.scenes) {
      for (let shotIdx = 0; shotIdx < scene.shots.length; shotIdx++) {
        const shot = scene.shots[shotIdx];
        const isFirstShot = shotIdx === 0;
        
        // Report progress
        if (onProgress) {
          onProgress({
            totalShots,
            completedShots: completedImages,
            currentScene: scene.sceneNumber,
            currentShot: shot.shotNumber,
            phase: 'images',
            status: 'generating',
            errors,
          });
        }
        
        // Build prompt with global style
        let prompt = shot.visualPrompt;
        if (script.globalStyle.visualStyle && !prompt.includes(script.globalStyle.visualStyle)) {
          prompt = `${prompt}, ${script.globalStyle.visualStyle}`;
        }
        
        const imageFilename = `scene${scene.sceneNumber.toString().padStart(2, '0')}_shot${shot.shotNumber.toString().padStart(2, '0')}.png`;
        const imagePath = path.join(imagesDir, imageFilename);
        
        try {
          let imageResult: { url: string; width: number; height: number; seed: number };
          
          if (isFirstShot || !this.config.enableContinuity) {
            // Shot 1 of scene: Generate fresh reference with FLUX
            console.log(`\n🎬 Scene ${scene.sceneNumber} Shot ${shot.shotNumber} (NEW REFERENCE)`);
            imageResult = await generateReferenceImage(prompt, {
              width: this.config.defaultWidth,
              height: this.config.defaultHeight,
            });
            
            // Save as scene reference
            sceneReferences.set(scene.sceneNumber, { url: imageResult.url, path: imagePath });
          } else {
            // Shots 2+ of scene: Edit from shot 1 reference
            const ref = sceneReferences.get(scene.sceneNumber);
            if (!ref) {
              throw new Error(`No reference found for scene ${scene.sceneNumber}`);
            }
            
            console.log(`\n🎬 Scene ${scene.sceneNumber} Shot ${shot.shotNumber} (EDIT FROM REF)`);
            imageResult = await editImageForShot(ref.url, prompt);
          }
          
          // Download image
          await downloadImage(imageResult.url, imagePath);
          console.log(`💾 Saved: ${imagePath}`);
          
          // Store for video phase
          generatedShots.push({
            sceneNumber: scene.sceneNumber,
            shotNumber: shot.shotNumber,
            imagePath,
            imageUrl: imageResult.url,
            videoPath: '', // Will be filled in phase 2
            durationSeconds: shot.durationSeconds,
            prompt,
            isSceneReference: isFirstShot,
          });
          
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          console.error(`❌ Image generation failed: ${msg}`);
          errors.push(`Scene ${scene.sceneNumber} Shot ${shot.shotNumber} (image): ${msg}`);
        }
        
        completedImages++;
      }
    }
    
    // =========================================================================
    // PHASE 2: Generate Videos from Images
    // =========================================================================
    console.log('\n🎬 PHASE 2: Generating Videos\n');
    let completedVideos = 0;
    let previousResult: VideoGenerationResult | undefined;
    
    for (const shot of generatedShots) {
      if (onProgress) {
        onProgress({
          totalShots,
          completedShots: completedVideos,
          currentScene: shot.sceneNumber,
          currentShot: shot.shotNumber,
          phase: 'videos',
          status: 'generating',
          errors,
        });
      }
      
      console.log(`\n🎥 Scene ${shot.sceneNumber} Shot ${shot.shotNumber} → Video`);
      
      const request: VideoGenerationRequest = {
        prompt: shot.prompt,
        negativePrompt: 'blurry, low quality, distorted, watermark, text, logo',
        durationSeconds: shot.durationSeconds,
        width: this.config.defaultWidth,
        height: this.config.defaultHeight,
        sceneNumber: shot.sceneNumber,
        shotNumber: shot.shotNumber,
        // Use the generated image as init frame
        referenceImagePath: shot.imagePath,
        referenceImageStrength: 0.95, // Strong adherence to generated image
      };
      
      try {
        // Generate video with continuity from previous shot
        let result: VideoGenerationResult;
        
        if (this.config.enableContinuity && previousResult?.videoPath && !shot.isSceneReference) {
          // Continue from previous shot's last frame (for temporal smoothness)
          result = await this.generateWithRetry(request, previousResult);
        } else {
          result = await this.generateWithRetry(request);
        }
        
        if (result.success && result.videoUrl) {
          const videoFilename = `scene${shot.sceneNumber.toString().padStart(2, '0')}_shot${shot.shotNumber.toString().padStart(2, '0')}.mp4`;
          const videoPath = path.join(shotsDir, videoFilename);
          
          await this.downloadVideo(result.videoUrl, videoPath);
          console.log(`✅ Video saved: ${videoPath}`);
          
          shot.videoPath = videoPath;
          shot.videoUrl = result.videoUrl;
          
          // Extract last frame for continuity
          if (this.config.enableContinuity) {
            const lastFramePath = path.join(framesDir, videoFilename.replace('.mp4', '_last.png'));
            try {
              await this.videoProvider.extractLastFrame(videoPath, lastFramePath);
              shot.lastFramePath = lastFramePath;
            } catch (e) {
              console.warn(`⚠️ Failed to extract last frame: ${e}`);
            }
          }
          
          previousResult = { ...result, videoPath, lastFramePath: shot.lastFramePath };
        } else {
          errors.push(`Scene ${shot.sceneNumber} Shot ${shot.shotNumber} (video): ${result.error}`);
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error(`❌ Video generation failed: ${msg}`);
        errors.push(`Scene ${shot.sceneNumber} Shot ${shot.shotNumber} (video): ${msg}`);
      }
      
      completedVideos++;
    }
    
    // Build timeline
    const timeline = this.buildTimeline(generatedShots.filter(s => s.videoPath));
    
    // Write manifest
    const manifest = {
      script: script.metadata,
      generatedAt: new Date().toISOString(),
      config: {
        enableContinuity: this.config.enableContinuity,
        imageModel: this.config.imageModel,
        imageEditModel: this.config.imageEditModel,
      },
      shots: generatedShots,
      timeline,
      totalDuration: timeline.length > 0 ? timeline[timeline.length - 1].endTime : 0,
      errors,
    };
    
    const manifestPath = path.join(projectDir, 'manifest.json');
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    
    // Final progress
    if (onProgress) {
      onProgress({
        totalShots,
        completedShots: totalShots,
        currentScene: script.scenes.length,
        currentShot: 0,
        phase: 'videos',
        status: errors.length > 0 && generatedShots.length === 0 ? 'failed' : 'completed',
        errors,
      });
    }
    
    console.log(`\n✅ Generation complete! Output: ${projectDir}`);
    
    return {
      success: generatedShots.filter(s => s.videoPath).length > 0,
      shots: generatedShots,
      outputDir: projectDir,
      manifestPath,
      totalDurationSeconds: manifest.totalDuration,
      errors,
      timeline,
    };
  }
  
  /**
   * Generate a single shot (useful for testing/preview)
   */
  async generateShot(
    script: CinematicScript,
    sceneNumber: number,
    shotNumber: number,
    referenceImageUrl?: string
  ): Promise<{ image: string; video?: VideoGenerationResult }> {
    const scene = script.scenes.find(s => s.sceneNumber === sceneNumber);
    if (!scene) throw new Error(`Scene ${sceneNumber} not found`);
    
    const shot = scene.shots.find(s => s.shotNumber === shotNumber);
    if (!shot) throw new Error(`Shot ${shotNumber} not found in scene ${sceneNumber}`);
    
    // Build prompt
    let prompt = shot.visualPrompt;
    if (script.globalStyle.visualStyle) {
      prompt = `${prompt}, ${script.globalStyle.visualStyle}`;
    }
    
    // Generate image
    let imageResult;
    if (shotNumber === 1 || !referenceImageUrl) {
      imageResult = await generateReferenceImage(prompt, {
        width: this.config.defaultWidth,
        height: this.config.defaultHeight,
      });
    } else {
      imageResult = await editImageForShot(referenceImageUrl, prompt);
    }
    
    return { image: imageResult.url };
  }
  
  /**
   * Regenerate a specific shot's image (e.g., if it failed or needs adjustment)
   */
  async regenerateShotImage(
    prompt: string,
    referenceImageUrl?: string,
    options: { width?: number; height?: number } = {}
  ): Promise<string> {
    if (referenceImageUrl) {
      const result = await editImageForShot(referenceImageUrl, prompt);
      return result.url;
    } else {
      const result = await generateReferenceImage(prompt, options);
      return result.url;
    }
  }
  
  /**
   * Generate with retry logic
   */
  private async generateWithRetry(
    request: VideoGenerationRequest,
    previousResult?: VideoGenerationResult
  ): Promise<VideoGenerationResult> {
    let lastResult: VideoGenerationResult = { success: false, error: 'No attempts made' };
    
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) {
        console.log(`🔄 Retry ${attempt}/${this.config.maxRetries}...`);
        await new Promise(resolve => setTimeout(resolve, this.config.retryDelayMs));
      }
      
      if (previousResult) {
        lastResult = await this.videoProvider.generateWithContinuity(request, previousResult);
      } else {
        lastResult = await this.videoProvider.generate(request);
      }
      
      if (lastResult.success) {
        return lastResult;
      }
    }
    
    return lastResult;
  }
  
  /**
   * Download video from URL to local path
   */
  private async downloadVideo(url: string, outputPath: string): Promise<void> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to download video: ${response.statusText}`);
    }
    const buffer = await response.arrayBuffer();
    await fs.promises.writeFile(outputPath, Buffer.from(buffer));
  }
  
  /**
   * Build timeline from generated shots
   */
  private buildTimeline(shots: GeneratedShot[]): DirectorResult['timeline'] {
    const timeline: DirectorResult['timeline'] = [];
    let currentTime = 0;
    
    const sorted = [...shots].sort((a, b) => {
      if (a.sceneNumber !== b.sceneNumber) {
        return a.sceneNumber - b.sceneNumber;
      }
      return a.shotNumber - b.shotNumber;
    });
    
    for (const shot of sorted) {
      if (!shot.videoPath) continue;
      
      timeline.push({
        sceneNumber: shot.sceneNumber,
        shotNumber: shot.shotNumber,
        startTime: currentTime,
        endTime: currentTime + shot.durationSeconds,
        videoPath: shot.videoPath,
      });
      currentTime += shot.durationSeconds;
    }
    
    return timeline;
  }
}

// ============================================================================
// STITCHING HELPER
// ============================================================================

export interface StitchOptions {
  outputPath: string;
  fps?: number;
  codec?: string;
  quality?: number;
}

/**
 * Stitch generated shots into final video using ffmpeg
 */
export async function stitchVideo(
  result: DirectorResult,
  options: StitchOptions
): Promise<string> {
  const { execSync } = await import('child_process');
  
  const { outputPath, fps = 24, codec = 'libx264', quality = 23 } = options;
  
  // Create concat file
  const concatPath = path.join(result.outputDir, 'concat.txt');
  const concatContent = result.timeline
    .map(t => `file '${t.videoPath.replace(/'/g, "'\\''")}'`)
    .join('\n');
  
  await fs.promises.writeFile(concatPath, concatContent);
  
  // Run ffmpeg concat
  const cmd = `ffmpeg -y -f concat -safe 0 -i "${concatPath}" -c:v ${codec} -crf ${quality} -r ${fps} -pix_fmt yuv420p "${outputPath}"`;
  
  execSync(cmd, { stdio: 'inherit' });
  
  return outputPath;
}

/**
 * Generate Remotion composition data from result
 */
export function toRemotionComposition(
  result: DirectorResult,
  fps: number = 24
): object {
  return {
    fps,
    durationInFrames: Math.ceil(result.totalDurationSeconds * fps),
    clips: result.timeline.map(t => ({
      src: t.videoPath,
      startFrame: Math.round(t.startTime * fps),
      durationInFrames: Math.round((t.endTime - t.startTime) * fps),
      scene: t.sceneNumber,
      shot: t.shotNumber,
    })),
  };
}
