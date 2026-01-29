/**
 * Image Generation Provider
 * Uses fal.ai z-image for high-quality scene images
 * These can be used as init frames for video generation
 */

import { fal } from '@fal-ai/client';

// ============================================================================
// TYPES
// ============================================================================

export type ImageSize = 
  | 'square_hd'      // 1024x1024
  | 'square'         // 512x512
  | 'portrait_4_3'   // 768x1024
  | 'portrait_16_9'  // 576x1024
  | 'landscape_4_3'  // 1024x768
  | 'landscape_16_9' // 1024x576
  | { width: number; height: number };

export interface ImageGenerationRequest {
  prompt: string;
  negativePrompt?: string;
  imageSize?: ImageSize;
  guidanceScale?: number;
  numInferenceSteps?: number;
  seed?: number;
  
  // Metadata for tracking
  sceneNumber?: number;
  shotNumber?: number;
}

export interface ImageGenerationResult {
  success: boolean;
  imageUrl?: string;
  width?: number;
  height?: number;
  seed?: number;
  error?: string;
}

export interface ZImageConfig {
  acceleration?: 'none' | 'regular' | 'high';
  outputFormat?: 'jpeg' | 'png' | 'webp';
  enableSafetyChecker?: boolean;
}

// ============================================================================
// IMAGE PROVIDER
// ============================================================================

export class ZImageProvider {
  private config: ZImageConfig;
  
  constructor(config: ZImageConfig = {}) {
    this.config = {
      acceleration: config.acceleration ?? 'regular',
      outputFormat: config.outputFormat ?? 'png',
      enableSafetyChecker: config.enableSafetyChecker ?? false,
    };
    
    // Configure fal client
    if (process.env.FAL_KEY) {
      fal.config({ credentials: process.env.FAL_KEY });
    }
  }
  
  /**
   * Generate a single image from a prompt
   */
  async generate(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    try {
      const result = await fal.subscribe('fal-ai/z-image/turbo', {
        input: {
          prompt: request.prompt,
          image_size: request.imageSize || 'portrait_16_9', // 9:16 vertical
          num_inference_steps: request.numInferenceSteps ?? 8,
          seed: request.seed,
          num_images: 1,
          acceleration: this.config.acceleration,
          output_format: this.config.outputFormat,
          enable_safety_checker: this.config.enableSafetyChecker,
        },
      });
      
      const data = result.data as {
        images: Array<{ url: string; width: number; height: number }>;
        seed: number;
      };
      
      if (data.images && data.images.length > 0) {
        return {
          success: true,
          imageUrl: data.images[0].url,
          width: data.images[0].width,
          height: data.images[0].height,
          seed: data.seed,
        };
      }
      
      return { success: false, error: 'No images returned' };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  
  /**
   * Generate multiple images (e.g., for all shots in a script)
   */
  async generateBatch(
    requests: ImageGenerationRequest[],
    onProgress?: (completed: number, total: number) => void
  ): Promise<ImageGenerationResult[]> {
    const results: ImageGenerationResult[] = [];
    
    for (let i = 0; i < requests.length; i++) {
      const result = await this.generate(requests[i]);
      results.push(result);
      
      if (onProgress) {
        onProgress(i + 1, requests.length);
      }
    }
    
    return results;
  }
}

// ============================================================================
// HELPER: Convert script shots to image requests
// ============================================================================

export function shotsToImageRequests(
  shots: Array<{
    sceneNumber: number;
    shotNumber: number;
    visualPrompt: string;
    negativePrompt?: string;
  }>,
  globalStyle?: string,
  aspectRatio?: '16:9' | '9:16' | '4:3' | '1:1'
): ImageGenerationRequest[] {
  // Map aspect ratio to image size
  const sizeMap: Record<string, ImageSize> = {
    '16:9': 'landscape_16_9',
    '9:16': 'portrait_16_9',
    '4:3': 'landscape_4_3',
    '1:1': 'square_hd',
  };
  
  const imageSize = sizeMap[aspectRatio || '9:16'] || 'portrait_16_9';
  
  return shots.map(shot => ({
    prompt: globalStyle 
      ? `${shot.visualPrompt}, ${globalStyle}`
      : shot.visualPrompt,
    negativePrompt: shot.negativePrompt,
    imageSize,
    sceneNumber: shot.sceneNumber,
    shotNumber: shot.shotNumber,
  }));
}
