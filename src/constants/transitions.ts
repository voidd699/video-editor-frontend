import { TransitionType } from '../types';

export interface TransitionPreset {
  type: TransitionType;
  label: string;
  shortLabel: string;
  category: 'core' | 'common' | 'stylized';
  description: string;
  defaultDuration: number;
  supportsDirection?: boolean;
  supportsMatte?: boolean;
}

export const TRANSITION_PRESETS: TransitionPreset[] = [
  {
    type: 'cut',
    label: 'Cut (Instant)',
    shortLabel: 'Cut',
    category: 'core',
    description: 'Instant cut with no blend — default & most used',
    defaultDuration: 0
  },
  {
    type: 'cross_dissolve',
    label: 'Cross Dissolve',
    shortLabel: 'Dissolve',
    category: 'core',
    description: 'Soft blend for time passing or mood shifts',
    defaultDuration: 0.6
  },
  {
    type: 'dip_black',
    label: 'Dip to Black',
    shortLabel: 'Dip Black',
    category: 'core',
    description: 'Fade out to black then fade into the next scene',
    defaultDuration: 0.8
  },
  {
    type: 'dip_white',
    label: 'Dip to White',
    shortLabel: 'Dip White',
    category: 'core',
    description: 'Clean white flash dip for chapter boundaries',
    defaultDuration: 0.8
  },

  {
    type: 'wipe_linear',
    label: 'Wipe (Linear)',
    shortLabel: 'Wipe',
    category: 'common',
    description: 'Directional linear wipe across the frame',
    defaultDuration: 0.6,
    supportsDirection: true
  },
  {
    type: 'wipe_radial',
    label: 'Wipe (Radial)',
    shortLabel: 'Radial',
    category: 'common',
    description: 'Circular iris/radial wipe reveal',
    defaultDuration: 0.7
  },
  {
    type: 'wipe_clock',
    label: 'Wipe (Clock)',
    shortLabel: 'Clock',
    category: 'common',
    description: 'Clock-hand sweep transition',
    defaultDuration: 0.7
  },
  {
    type: 'slide',
    label: 'Slide / Push',
    shortLabel: 'Slide',
    category: 'common',
    description: 'Incoming clip slides & pushes outgoing clip',
    defaultDuration: 0.5,
    supportsDirection: true
  },
  {
    type: 'zoom_in',
    label: 'Zoom In',
    shortLabel: 'Zoom In',
    category: 'common',
    description: 'Fast energetic scale-in transition',
    defaultDuration: 0.45
  },
  {
    type: 'zoom_out',
    label: 'Zoom Out',
    shortLabel: 'Zoom Out',
    category: 'common',
    description: 'Energetic scale-out reveal',
    defaultDuration: 0.45
  },
  {
    type: 'whip_pan',
    label: 'Whip Pan / Blur',
    shortLabel: 'Whip Pan',
    category: 'common',
    description: 'Directional motion blur masks the cut',
    defaultDuration: 0.4,
    supportsDirection: true
  },
  {
    type: 'spin',
    label: 'Spin / Rotate',
    shortLabel: 'Spin',
    category: 'common',
    description: 'Social-media style 180°/360° rotational whip',
    defaultDuration: 0.5
  },

  {
    type: 'glitch',
    label: 'Glitch / RGB Split',
    shortLabel: 'Glitch',
    category: 'stylized',
    description: 'Chromatic RGB split and digital jitter',
    defaultDuration: 0.4
  },
  {
    type: 'flash',
    label: 'Flash / Light Leak',
    shortLabel: 'Flash',
    category: 'stylized',
    description: 'Bright overexposed light-leak flash',
    defaultDuration: 0.45
  },
  {
    type: 'film_burn',
    label: 'Film Burn',
    shortLabel: 'Film Burn',
    category: 'stylized',
    description: 'Warm analog film burn glow across the cut',
    defaultDuration: 0.65
  },
  {
    type: 'morph_cut',
    label: 'Morph Cut',
    shortLabel: 'Morph',
    category: 'stylized',
    description: 'Smooths jump cuts on talking-head footage',
    defaultDuration: 0.35
  },
  {
    type: 'luma_matte',
    label: 'Luma Fade / Matte',
    shortLabel: 'Luma Matte',
    category: 'stylized',
    description: 'User-supplied grayscale image drives the reveal',
    defaultDuration: 0.8,
    supportsMatte: true
  }
];

export const getTransitionPreset = (type?: TransitionType): TransitionPreset =>
  TRANSITION_PRESETS.find((p) => p.type === type) || TRANSITION_PRESETS[0];
