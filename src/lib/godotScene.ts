/**
 * The Godot export's starter scene (export check G2 and G3; HQ
 * 2026-12-21-031): an AnimatedSprite2D that uses the exported SpriteFrames,
 * draws with nearest filtering so pixel art stays crisp, and stands on the
 * bottom edge of its frames, so its origin is where the feet touch the
 * ground. SpriteFrames cannot hold either setting: both belong to the node.
 * The text follows Godot 4's scene format (format=3). Pure, so it is tested
 * offline (scripts/export-engine-test.mjs, checks G2 to G4; AUDIT main sweep
 * L4: the file this named never existed).
 */

import { godotString } from './exportPresets';

/** CanvasItem.TEXTURE_FILTER_NEAREST in Godot 4. */
export const GODOT_TEXTURE_FILTER_NEAREST = 1;

/** A node name Godot accepts: it may not hold . : @ / " or %. */
export function godotNodeName(name: string): string {
  const cleaned = name.replace(/[.:@/"%]/g, '_').trim();
  return cleaned || 'Sprite';
}

export interface StarterSceneInput {
  /** The SpriteFrames file's name, beside the scene in the project's top folder. */
  tresFile: string;
  nodeName: string;
  /** The animation it shows and plays first, or null for none. */
  animation: string | null;
  /** The animations the SpriteFrames holds, when known: an animation that
   *  is not among them is left out, so Godot never autoplays a name it
   *  lacks (HQ 2026-12-22-077, research C1). */
  animations?: readonly string[];
  frameWidth: number;
  frameHeight: number;
}

/**
 * The scene's text. With centered off, the frame's top left sits at the
 * offset, so an offset of minus half the width (rounded down) and minus the
 * height puts the bottom edge on the node's origin, centred, in whole pixels.
 */
export function godotStarterScene(input: StarterSceneInput): string {
  const fw = Math.max(1, Math.trunc(input.frameWidth));
  const fh = Math.max(1, Math.trunc(input.frameHeight));
  const lines = [
    '[gd_scene load_steps=2 format=3]',
    '',
    `[ext_resource type="SpriteFrames" path="res://${godotString(input.tresFile)}" id="1"]`,
    '',
    `[node name="${godotString(godotNodeName(input.nodeName))}" type="AnimatedSprite2D"]`,
    `texture_filter = ${GODOT_TEXTURE_FILTER_NEAREST}`,
    'sprite_frames = ExtResource("1")',
  ];
  if (input.animation !== null && (!input.animations || input.animations.includes(input.animation))) {
    lines.push(`animation = &"${godotString(input.animation)}"`);
    lines.push(`autoplay = "${godotString(input.animation)}"`);
  }
  lines.push('centered = false', `offset = Vector2(${-Math.floor(fw / 2)}, ${-fh})`, '');
  return lines.join('\n');
}
