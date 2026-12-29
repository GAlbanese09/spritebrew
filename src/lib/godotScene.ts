/**
 * The Godot export's starter scene (export check G2 and G3; HQ
 * 2026-12-21-031): an AnimatedSprite2D that uses the exported SpriteFrames,
 * draws with nearest filtering so pixel art stays crisp, and stands on the
 * bottom edge of its frames, so its origin is where the feet touch the
 * ground. SpriteFrames cannot hold either setting: both belong to the node.
 * With the variants as a palette swap, the node also gets the swap's
 * ShaderMaterial. The text follows Godot 4's scene format (format=3). Pure, so it is tested
 * offline (scripts/export-engine-test.mjs and scripts/export-file-names-test.mjs).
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
  /** The variants as a palette swap (src/lib/paletteSwap.ts): the shader and
   *  both textures, beside the scene, on a ShaderMaterial at row 0. */
  swap?: {
    shaderFile: string;
    indexedFile: string;
    palettesFile: string;
    bands: number;
    /** "original", then each variant: kept on the node as metadata. */
    rowNames: readonly string[];
  };
  /** With a normal map (specs/normal-maps.md, DESIGN room 2026-12-29-014
   *  part 1): the shader's and the normal sheet's file names. The starter
   *  scene itself is then set up for light; add a PointLight2D to see it.
   *  With the palette swap too, one shader does both (HQ 2026-12-29-252):
   *  the swap's shader file is then the one that also reads the normal
   *  sheet, and `shaderFile` here is not used. */
  normal?: { shaderFile: string; sheetFile: string };
}

/**
 * The scene's text. With centered off, the frame's top left sits at the
 * offset, so an offset of minus half the width (rounded down) and minus the
 * height puts the bottom edge on the node's origin, centred, in whole pixels.
 */
export function godotStarterScene(input: StarterSceneInput): string {
  const fw = Math.max(1, Math.trunc(input.frameWidth));
  const fh = Math.max(1, Math.trunc(input.frameHeight));
  const sw = input.swap;
  const n = input.normal;
  let lines: string[];
  if (sw) {
    // The palette swap's scene; with a normal map, its one shader also reads
    // the normal sheet, handed to it as a fifth resource.
    lines = [
      `[gd_scene load_steps=${n ? 7 : 6} format=3]`,
      '',
      `[ext_resource type="SpriteFrames" path="res://${godotString(input.tresFile)}" id="1"]`,
      `[ext_resource type="Shader" path="res://${godotString(sw.shaderFile)}" id="2"]`,
      `[ext_resource type="Texture2D" path="res://${godotString(sw.indexedFile)}" id="3"]`,
      `[ext_resource type="Texture2D" path="res://${godotString(sw.palettesFile)}" id="4"]`,
    ];
    if (n) lines.push(`[ext_resource type="Texture2D" path="res://${godotString(n.sheetFile)}" id="5"]`);
    lines.push(
      '',
      '[sub_resource type="ShaderMaterial" id="palette_swap"]',
      'shader = ExtResource("2")',
      'shader_parameter/index_sheet = ExtResource("3")',
      'shader_parameter/palette = ExtResource("4")',
      'shader_parameter/palette_row = 0',
      `shader_parameter/palette_bands = ${Math.max(1, Math.trunc(sw.bands))}`,
    );
    if (n) lines.push('shader_parameter/normal_sheet = ExtResource("5")');
    lines.push(
      '',
      `[node name="${godotString(godotNodeName(input.nodeName))}" type="AnimatedSprite2D"]`,
      'material = SubResource("palette_swap")',
      `texture_filter = ${GODOT_TEXTURE_FILTER_NEAREST}`,
      'sprite_frames = ExtResource("1")',
    );
  } else {
    lines = [
      `[gd_scene load_steps=${n ? 5 : 2} format=3]`,
      '',
      `[ext_resource type="SpriteFrames" path="res://${godotString(input.tresFile)}" id="1"]`,
    ];
    if (n) {
      lines.push(
        `[ext_resource type="Shader" path="res://${godotString(n.shaderFile)}" id="2"]`,
        `[ext_resource type="Texture2D" path="res://${godotString(n.sheetFile)}" id="3"]`,
        '',
        '[sub_resource type="ShaderMaterial" id="ShaderMaterial_normal"]',
        'shader = ExtResource("2")',
        'shader_parameter/normal_sheet = ExtResource("3")',
      );
    }
    lines.push(
      '',
      `[node name="${godotString(godotNodeName(input.nodeName))}" type="AnimatedSprite2D"]`,
      `texture_filter = ${GODOT_TEXTURE_FILTER_NEAREST}`,
      'sprite_frames = ExtResource("1")',
    );
    if (n) lines.push('material = SubResource("ShaderMaterial_normal")');
  }
  if (input.animation !== null && (!input.animations || input.animations.includes(input.animation))) {
    lines.push(`animation = &"${godotString(input.animation)}"`);
    lines.push(`autoplay = "${godotString(input.animation)}"`);
  }
  lines.push('centered = false', `offset = Vector2(${-Math.floor(fw / 2)}, ${-fh})`);
  if (sw) lines.push(`metadata/palette_rows = PackedStringArray(${sw.rowNames.map((row) => `"${godotString(row)}"`).join(', ')})`);
  lines.push('');
  return lines.join('\n');
}
