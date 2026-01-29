/**
 * Cinematic Script Schema
 * Based on "The Script is All You Need" paper methodology
 * 
 * Designed to be model-agnostic - works with any LLM or video generator
 */

// ============================================================================
// ENUMS - Constrained vocabularies for consistency across models
// ============================================================================

export const SHOT_TYPES = [
  'EXTREME_WIDE',      // Establishing, landscapes
  'WIDE',              // Full environment + subjects
  'FULL',              // Full body
  'MEDIUM_WIDE',       // Knees up
  'MEDIUM',            // Waist up
  'MEDIUM_CLOSE',      // Chest up
  'CLOSE_UP',          // Face/detail
  'EXTREME_CLOSE_UP',  // Eyes, specific detail
  'INSERT',            // Object detail
  'POV',               // Point of view
  'OVER_THE_SHOULDER', // OTS dialogue
  'TWO_SHOT',          // Two subjects framed together
] as const;

export const CAMERA_MOVEMENTS = [
  'STATIC',            // Locked off
  'PAN_LEFT',
  'PAN_RIGHT',
  'TILT_UP',
  'TILT_DOWN',
  'DOLLY_IN',          // Camera moves toward subject
  'DOLLY_OUT',         // Camera moves away
  'DOLLY_LEFT',
  'DOLLY_RIGHT',
  'TRUCK_LEFT',        // Lateral movement
  'TRUCK_RIGHT',
  'PEDESTAL_UP',       // Vertical movement up
  'PEDESTAL_DOWN',
  'ZOOM_IN',           // Lens zoom (different from dolly)
  'ZOOM_OUT',
  'CRANE_UP',
  'CRANE_DOWN',
  'HANDHELD',          // Organic movement
  'STEADICAM',         // Smooth floating movement
  'ORBITAL_LEFT',      // Arc around subject
  'ORBITAL_RIGHT',
  'PUSH_IN',           // Subtle forward movement
  'PULL_OUT',
] as const;

export const CAMERA_ANGLES = [
  'EYE_LEVEL',
  'LOW_ANGLE',         // Looking up at subject (power)
  'HIGH_ANGLE',        // Looking down (vulnerability)
  'BIRDS_EYE',         // Directly above
  'WORMS_EYE',         // Ground level looking up
  'DUTCH_ANGLE',       // Tilted horizon (unease)
  'OVER_THE_SHOULDER',
] as const;

export const LIGHTING_STYLES = [
  'HIGH_KEY',          // Bright, minimal shadows
  'LOW_KEY',           // Dark, dramatic shadows
  'NATURAL',           // Realistic daylight
  'GOLDEN_HOUR',       // Warm sunset/sunrise
  'BLUE_HOUR',         // Cool twilight
  'VOLUMETRIC',        // God rays, atmospheric
  'NEON',              // Cyberpunk, colorful
  'CANDLELIGHT',       // Warm, flickering
  'MOONLIGHT',         // Cool, silvery
  'SILHOUETTE',        // Subject backlit
  'CHIAROSCURO',       // Strong contrast
  'FLAT',              // Even, soft
] as const;

export const TRANSITION_TYPES = [
  'CUT',               // Instant change
  'DISSOLVE',          // Gradual blend
  'FADE_TO_BLACK',
  'FADE_FROM_BLACK',
  'FADE_TO_WHITE',
  'WIPE',
  'MATCH_CUT',         // Visual continuity
  'JUMP_CUT',          // Jarring time skip
  'SMASH_CUT',         // Abrupt tonal shift
  'L_CUT',             // Audio leads video
  'J_CUT',             // Audio precedes video
] as const;

export const PACING = [
  'SLOW',              // Contemplative, <1 beat per 2s
  'MODERATE',          // Natural rhythm
  'FAST',              // Tension, action
  'FRENETIC',          // Chaos, urgency
  'BUILDING',          // Accelerating
  'DECELERATING',      // Slowing down
] as const;

export const EMOTION_TAGS = [
  'JOY', 'SADNESS', 'FEAR', 'ANGER', 'SURPRISE', 'DISGUST',
  'ANTICIPATION', 'TRUST', 'TENSION', 'RELIEF', 'WONDER',
  'MELANCHOLY', 'HOPE', 'DESPAIR', 'LOVE', 'LONELINESS',
  'EXCITEMENT', 'CALM', 'CONFUSION', 'DETERMINATION',
] as const;

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ShotType = typeof SHOT_TYPES[number];
export type CameraMovement = typeof CAMERA_MOVEMENTS[number];
export type CameraAngle = typeof CAMERA_ANGLES[number];
export type LightingStyle = typeof LIGHTING_STYLES[number];
export type TransitionType = typeof TRANSITION_TYPES[number];
export type Pacing = typeof PACING[number];
export type EmotionTag = typeof EMOTION_TAGS[number];

// ============================================================================
// CORE SCHEMA INTERFACES
// ============================================================================

/**
 * Character definition for consistency across scenes
 */
export interface Character {
  id: string;                          // Unique identifier (e.g., "CHAR_01")
  name: string;                        // Display name
  visualDescription: string;           // Detailed appearance for video model
  voiceDescription?: string;           // For TTS if needed
  archetypeNotes?: string;             // Personality/motivation hints
}

/**
 * Location/setting definition
 */
export interface Location {
  id: string;                          // Unique identifier
  name: string;                        // Display name
  visualDescription: string;           // Detailed environment description
  timeOfDay?: 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | 'UNSPECIFIED';
  weather?: string;                    // Weather conditions
  ambience?: string;                   // Sound/atmosphere notes
}

/**
 * Individual shot within a scene
 */
export interface Shot {
  shotNumber: number;                  // Sequential within scene
  
  // Visual framing
  shotType: ShotType;
  cameraAngle: CameraAngle;
  cameraMovement: CameraMovement;
  movementSpeed?: 'SLOW' | 'MEDIUM' | 'FAST';
  
  // Content
  subjectFocus: string;                // What/who is the focus
  action: string;                      // What happens in this shot
  
  // Timing
  durationSeconds: number;             // Target duration
  
  // For video model
  visualPrompt: string;                // Fully composed prompt for video generation
  negativePrompt?: string;             // What to avoid
  
  // Technical notes
  depthOfField?: 'SHALLOW' | 'MEDIUM' | 'DEEP';
  focalLength?: string;                // e.g., "35mm", "85mm", "wide angle"
  
  // Continuity
  transitionIn?: TransitionType;       // How we enter this shot
  transitionOut?: TransitionType;      // How we exit
  
  // Reference frames (for cross-scene continuity)
  referenceFrameDescription?: string;  // Description of last frame for chaining
}

/**
 * Scene - collection of shots forming a narrative beat
 */
export interface Scene {
  sceneNumber: number;
  title: string;                       // Brief scene description
  
  // Setting
  locationId: string;                  // Reference to Location
  timeContext: string;                 // e.g., "Moments later", "The next morning"
  
  // Narrative
  narrativePurpose: string;            // What this scene accomplishes
  emotionalArc: EmotionTag[];          // Emotional journey within scene
  
  // Characters present
  characterIds: string[];              // References to Characters
  
  // Dialogue (if any)
  dialogue?: DialogueLine[];
  
  // Visual direction
  dominantLighting: LightingStyle;
  colorPalette?: string;               // e.g., "warm oranges and deep shadows"
  pacing: Pacing;
  
  // The shots
  shots: Shot[];
  
  // Audio notes
  musicCue?: string;                   // Music/score direction
  ambientSound?: string;               // Environmental audio
  
  // Scene-level continuity
  continuityNotes?: string;            // Notes for maintaining consistency
}

/**
 * Dialogue line within a scene
 */
export interface DialogueLine {
  characterId: string;
  text: string;
  delivery?: string;                   // e.g., "whispered", "shouting", "sarcastically"
  shotReference?: number;              // Which shot this occurs in
}

/**
 * Narration configuration
 */
export interface NarrationConfig {
  text: string;                        // The narration text
  voicePreset?: string;                // e.g., "narrator-female", "dramatic"
  voiceId?: string;                    // Direct voice ID override
  speed?: number;                      // TTS speed (0.5-2.0)
  pitch?: number;                      // TTS pitch (-12 to 12)
}

/**
 * Complete Cinematic Script
 */
export interface CinematicScript {
  // Metadata
  metadata: {
    title: string;
    logline: string;                   // One-sentence summary
    genre: string[];
    tone: string;                      // e.g., "dark and atmospheric"
    targetDurationSeconds: number;
    generatedAt: string;               // ISO timestamp
    modelUsed?: string;                // Which LLM generated this
    version: string;                   // Schema version
  };
  
  // Global definitions (for consistency)
  characters: Character[];
  locations: Location[];
  
  // Style guide (applies to all scenes unless overridden)
  globalStyle: {
    visualStyle: string;               // e.g., "cinematic, film grain, anamorphic"
    aspectRatio: '16:9' | '21:9' | '4:3' | '1:1' | '9:16';
    colorGrading?: string;             // Overall color treatment
    defaultLighting: LightingStyle;
    era?: string;                      // Time period if relevant
  };
  
  // Narration (optional - for voiceover videos)
  narration?: NarrationConfig;
  
  // The scenes
  scenes: Scene[];
  
  // Post-production notes
  postNotes?: {
    overallPacing: string;
    musicStyle?: string;
    soundDesignNotes?: string;
  };
}

// ============================================================================
// VALIDATION HELPERS
// ============================================================================

export function validateScript(script: CinematicScript): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  // Check character references
  const charIds = new Set(script.characters.map(c => c.id));
  const locIds = new Set(script.locations.map(l => l.id));
  
  for (const scene of script.scenes) {
    // Validate location reference
    if (!locIds.has(scene.locationId)) {
      errors.push(`Scene ${scene.sceneNumber}: Unknown location "${scene.locationId}"`);
    }
    
    // Validate character references
    for (const charId of scene.characterIds) {
      if (!charIds.has(charId)) {
        errors.push(`Scene ${scene.sceneNumber}: Unknown character "${charId}"`);
      }
    }
    
    // Validate dialogue character references
    if (scene.dialogue) {
      for (const line of scene.dialogue) {
        if (!charIds.has(line.characterId)) {
          errors.push(`Scene ${scene.sceneNumber}: Dialogue references unknown character "${line.characterId}"`);
        }
      }
    }
    
    // Validate shot count
    if (scene.shots.length === 0) {
      errors.push(`Scene ${scene.sceneNumber}: No shots defined`);
    }
  }
  
  return { valid: errors.length === 0, errors };
}

/**
 * Calculate total duration from script
 */
export function calculateDuration(script: CinematicScript): number {
  return script.scenes.reduce((total, scene) => {
    return total + scene.shots.reduce((sceneTotal, shot) => sceneTotal + shot.durationSeconds, 0);
  }, 0);
}

/**
 * Extract all visual prompts in order (for batch generation)
 */
export function extractPrompts(script: CinematicScript): Array<{
  sceneNumber: number;
  shotNumber: number;
  prompt: string;
  negativePrompt?: string;
  duration: number;
}> {
  const prompts: Array<{
    sceneNumber: number;
    shotNumber: number;
    prompt: string;
    negativePrompt?: string;
    duration: number;
  }> = [];
  
  for (const scene of script.scenes) {
    for (const shot of scene.shots) {
      prompts.push({
        sceneNumber: scene.sceneNumber,
        shotNumber: shot.shotNumber,
        prompt: shot.visualPrompt,
        negativePrompt: shot.negativePrompt,
        duration: shot.durationSeconds,
      });
    }
  }
  
  return prompts;
}
